// Джерело даних для /api: Supabase (service_role). Невеликі кеші процесу - як CacheService в Apps Script.
const { rowToStore } = require('./db');
const { DIRECTIONS } = require('./directions');
const R = require('./rules');

function memo(fn, ttlMs, now) {
  let v, at = -Infinity, inflight = null;
  return async () => {
    if (now() - at < ttlMs) return v;
    if (!inflight) {
      inflight = fn().then((r) => { v = r; at = now(); return r; }).finally(() => { inflight = null; });
    }
    return inflight;
  };
}

function createData(sb, { now = Date.now } = {}) {
  const must = (label, { data, error }) => {
    if (error) throw new Error(`${label}: ${error.message}`);
    return data;
  };

  const stores = memo(async () => {
    const rows = must('stores', await sb.from('stores').select('*').eq('active', true).order('sort'));
    return rows.map(rowToStore);
  }, 30000, now);

  const settings = memo(async () => {
    const rows = must('settings', await sb.from('settings').select('key,value'));
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }, 10000, now);

  const directionsBase = memo(async () => {
    const rows = must('directions', await sb.from('directions').select('dir,cfg'));
    const byDir = Object.fromEntries(rows.map((r) => [r.dir, r.cfg]));
    const out = {};
    Object.keys(DIRECTIONS).concat(Object.keys(byDir)).forEach((k) => { if (byDir[k]) out[k] = byDir[k]; });   // порядок: bread, nbhz, bakery, veg
    return out;
  }, 30000, now);

  // База кешується на 30 с, а тимчасовий дедлайн (settings.deadline_override) накладається при кожному виклику:
  // перехід через північ і кінець діапазону не чекають кешу.
  const directions = async () => {
    const [base, s] = await Promise.all([directionsBase(), settings()]);
    const at = new Date(now());
    return R.withMinOrderOverrides(R.withLeadOverrides(R.withDeadlineOverrides(base, s.deadline_override, at), s.lead_override, at), s.min_order_override, at);
  };

  const productsMemo = {};
  const products = (dir) => {
    if (!productsMemo[dir]) {
      productsMemo[dir] = memo(async () => must('products', await sb.from('products').select('*').eq('dir', dir)), 30000, now);
    }
    return productsMemo[dir]();
  };

  // активні замовлення за день -> { dir: Set(store_id) }
  async function orderedToday(day) {
    const rows = must('orders', await sb.from('orders').select('dir,store_id').eq('order_date', day).eq('status', 'active'));
    const out = {};
    rows.forEach((r) => { (out[r.dir] = out[r.dir] || new Set()).add(r.store_id); });
    return out;
  }

  // запити дозволу по парі; req_date >= вчора - дозвіл може перейти через північ
  async function lateRows(dir, storeId) {
    const d = new Date(now() - 86400000);
    const since = R.kyivNow(d).day;
    return must('late_requests', await sb.from('late_requests').select('dir,store_id,requested_at,approved_at')
      .eq('dir', dir).eq('store_id', storeId).gte('req_date', since));
  }

  // вдало прочитані ціни овочей -> products.price (лише name+price: інші колонки не чіпаємо)
  async function saveVegPrices(changes) {
    must('products.price', await sb.from('products').upsert(
      changes.map((c) => ({ dir: 'veg', id: c.id, name: c.name, price: c.price })), { onConflict: 'dir,id' }));
  }

  // збережена відповідь на order_id (повтор після обриву зв'язку)
  async function orderResult(orderId) {
    const rows = must('orders', await sb.from('orders').select('result').eq('order_id', orderId).limit(1));
    return rows.length ? rows[0].result : null;
  }

  // чи є активне замовлення точки по напрямку за день (основне або добавка)
  async function hasOrderToday(dir, storeId, day) {
    const { count, error } = await sb.from('orders').select('id', { count: 'exact', head: true })
      .eq('dir', dir).eq('store_id', storeId).eq('order_date', day).eq('status', 'active');
    if (error) throw new Error('orders: ' + error.message);
    return count > 0;
  }

  // Усі активні рядки точки за день (основне замовлення + добавки, якщо вони лишились зі старих часів), зведені за товаром:
  // [{ product_id, name, price (ціна постачальника), qty }] у порядку першої появи
  async function activeOrderLines(dir, storeId, day) {
    const rows = must('orders', await sb.from('orders').select('is_addon,order_lines(line_no,product_id,name,price,qty)')
      .eq('dir', dir).eq('store_id', storeId).eq('order_date', day).eq('status', 'active')
      .order('created_at'));
    const byId = new Map();
    rows.forEach((o) => (o.order_lines || []).slice().sort((a, b) => a.line_no - b.line_no).forEach((l) => {
      const id = String(l.product_id), qty = Number(l.qty), cur = byId.get(id);
      if (cur) cur.qty = Math.round((cur.qty + qty) * 1000) / 1000;
      else byId.set(id, { product_id: id, name: l.name, price: Number(l.price), qty });
    }));
    return [...byId.values()];
  }

  // атомарний запис замовлення - supabase/migrations/…_orders_tx.sql
  async function submitOrderTx(p) {
    return must('submit_order_tx', await sb.rpc('submit_order_tx', { p }));
  }

  // запит дозволу: pending; approved_at не чіпаємо (upsert оновлює лише передані колонки)
  async function requestLate(dir, storeId, day, at) {
    must('late_requests', await sb.from('late_requests').upsert(
      { dir, store_id: storeId, req_date: day, status: 'pending', requested_at: at.toISOString() }, { onConflict: 'dir,store_id,req_date' }));
  }

  // дозвіл закупниці: approved_at = зараз (requested_at лишається, або ставиться за замовчуванням, якщо запиту не було)
  async function approveLate(dir, storeId, day, at) {
    must('late_requests', await sb.from('late_requests').upsert(
      { dir, store_id: storeId, req_date: day, status: 'approved', approved_at: at.toISOString() }, { onConflict: 'dir,store_id,req_date' }));
  }

  // лист про дозвіл надіслано (ставиться лише після успіху SMTP)
  async function markLateMailed(dir, storeId, day, at) {
    must('late_requests', await sb.from('late_requests').update({ mailed_at: at.toISOString() })
      .eq('dir', dir).eq('store_id', storeId).eq('req_date', day));
  }

  // pending-запити дозволу за день без листа, подані раніше за olderThan (щоб не наздоганяти фонову відправку)
  async function unmailedLate(day, olderThan, notBefore) {
    return must('late_requests', await sb.from('late_requests').select('dir,store_id,req_date,requested_at')
      .eq('req_date', day).eq('status', 'pending').is('mailed_at', null)
      .lt('requested_at', olderThan.toISOString()).gt('requested_at', notBefore.toISOString()));
  }

  // --- «побачили / підтвердили» сервісне повідомлення (service_notice_ack, міграція 20261103000001) ---
  // seen_at ставиться один раз: повторний upsert (ignoreDuplicates) перший час не перезаписує
  async function noticeSeen(storeId, ids) {
    if (!ids.length) return;
    must('service_notice_ack', await sb.from('service_notice_ack').upsert(
      ids.map((id) => ({ notice_id: id, store_id: storeId })), { onConflict: 'notice_id,store_id', ignoreDuplicates: true }));
  }
  // ack_at = зараз; з переданих колонок оновлюється лише вона (seen_at лишається, а для нового рядка бере default now())
  async function noticeAcked(storeId, ids) {
    if (!ids.length) return;
    const ts = new Date(now()).toISOString();
    must('service_notice_ack', await sb.from('service_notice_ack').upsert(
      ids.map((id) => ({ notice_id: id, store_id: storeId, ack_at: ts })), { onConflict: 'notice_id,store_id' }));
  }

  // --- вигрузка в сирі листи (export/raw.js) ---
  const isDirty = (o) => !o.exported_at || Date.parse(o.exported_at) < Date.parse(o.changed_at);

  // Замовлення напрямку, що чекають вигрузки, разом з УСІМА замовленнями їхніх груп (точка, день) і рядками;
  // stores - усі точки (також вимкнені: замовлення від них уже є в базі).
  // exported_at < changed_at у PostgREST не порівняти, тому беремо невигружені + останні 3 дні і рахуємо тут.
  async function exportSnapshot(dir) {
    const since = R.kyivNow(new Date(now() - 3 * 86400000)).day;
    const sel = 'id,order_id,dir,store_id,order_date,status,is_addon,created_at,changed_at,exported_at,order_lines(line_no,barcode,name,price,qty)';
    const [recent, allStores] = await Promise.all([
      sb.from('orders').select(sel).eq('dir', dir).or(`exported_at.is.null,order_date.gte.${since}`),
      sb.from('stores').select('*'),
    ]).then(([a, b]) => [must('orders', a), must('stores', b)]);
    const dirty = recent.filter(isDirty);
    let orders = [];
    if (dirty.length) {
      const pairs = new Set(dirty.map((o) => o.store_id + '|' + o.order_date));
      const storeIds = [...new Set(dirty.map((o) => o.store_id))];
      const days = [...new Set(dirty.map((o) => o.order_date))];
      const all = must('orders', await sb.from('orders').select(sel).eq('dir', dir).in('store_id', storeIds).in('order_date', days));
      orders = all.filter((o) => pairs.has(o.store_id + '|' + o.order_date))
        .map(({ order_lines, ...o }) => ({ ...o, lines: order_lines || [] }));
    }
    return { orders, stores: orders.length ? allStores.map(rowToStore) : [] };
  }

  // exported_at = changed_at вигруженої версії: зміна після читання лишає замовлення невигруженим
  async function markExported(items) {
    await Promise.all(items.map(async (it) => {
      must('orders.exported_at', await sb.from('orders').update({ exported_at: it.exported_at }).eq('id', it.id));
    }));
  }

  // --- звіти (reports/*.js): активні замовлення напрямку за день з рядками, точки і асортимент напрямку ---
  // stores - активні (як loadStores_ у Apps Script); orderStores - усі: замовлення від уже вимкненої точки теж у звіті.
  async function reportSnapshot(dir, day) {
    const sel = 'id,order_id,store_id,order_date,created_at,order_lines(line_no,barcode,name,price,qty)';
    const [orders, stRows, prods] = await Promise.all([
      sb.from('orders').select(sel).eq('dir', dir).eq('order_date', day).eq('status', 'active'),
      sb.from('stores').select('*').order('sort'),
      sb.from('products').select('barcode,name,category,status').eq('dir', dir).order('sort'),
    ]).then(([a, b, c]) => [must('orders', a), must('stores', b), must('products', c)]);
    return {
      orders: orders.map(({ order_lines, ...o }) => ({ ...o, lines: order_lines || [] })),
      stores: stRows.filter((r) => r.active).map(rowToStore),
      orderStores: stRows.map(rowToStore),
      products: prods,
    };
  }

  // --- списання (api/writeoff.js, міграція 000005). Видалене (deleted_at) не існує для продавця. ---
  const WO_SEL = 'id,doc_id,store_id,store_label,store_code,edrpou,wo_date,seller,total,submitted_at,' +
    'writeoff_lines(line_no,product_id,barcode,category,name,qty,price,amount,amount_plus)';
  const woRow = ({ writeoff_lines, ...w }) => ({ ...w, lines: writeoff_lines || [] });

  // збережена відповідь на docId (як oid_wo_<docId>; видалення його знімає)
  async function woResult(docId) {
    const rows = must('writeoffs', await sb.from('writeoffs').select('result').eq('doc_id', docId).is('deleted_at', null).limit(1));
    return rows.length ? rows[0].result : null;
  }
  async function submitWriteoffTx(p) {
    return must('submit_writeoff_tx', await sb.rpc('submit_writeoff_tx', { p }));
  }
  // «Мої списання»: лист «Списания» тримає wo_date >= сьогодні-31 (woArchive_: d < cut -> архів)
  async function woDocsOfStore(storeId, sinceDay) {
    return must('writeoffs', await sb.from('writeoffs').select(WO_SEL)
      .eq('store_id', storeId).is('deleted_at', null).gte('wo_date', sinceDay)).map(woRow);
  }
  // списання за період [from, to] (дати YYYY-MM-DD) - екрани «Списання» пульта
  async function woRange(from, to) {
    const out = [];
    for (let at = 0; ; at += 1000) {                    // PostgREST віддає не більше 1000 рядків за запит
      const page = must('writeoffs', await sb.from('writeoffs').select(WO_SEL).is('deleted_at', null)
        .gte('wo_date', from).lte('wo_date', to).order('submitted_at').range(at, at + 999));
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out.map(woRow);
  }
  async function woFind(docId) {
    const rows = must('writeoffs', await sb.from('writeoffs').select(WO_SEL).eq('doc_id', docId).is('deleted_at', null).limit(1));
    return rows.length ? woRow(rows[0]) : null;
  }
  // true - видалили ми; false - уже видалене паралельно (UPDATE не зачепив рядок)
  async function woMarkDeleted(id) {
    const ts = new Date(now()).toISOString();
    const rows = must('writeoffs', await sb.from('writeoffs').update({ deleted_at: ts, changed_at: ts })
      .eq('id', id).is('deleted_at', null).select('id'));
    return rows.length > 0;
  }
  // «Журнал дій» (adminLog_)
  async function adminLog(action, details) {
    must('admin_log', await sb.from('admin_log').insert({ action, details }));
  }
  // --- вигрузка списань у лист «Списания» (export/writeoff.js). Невигружене = вью writeoffs_export_pending
  // (exported_at is distinct from changed_at); видалене теж потрапляє - його рядки треба стерти з листа.
  async function woExportSnapshot() {
    const ids = must('writeoffs_export_pending', await sb.from('writeoffs_export_pending').select('id')).map((r) => r.id);
    if (!ids.length) return [];
    const rows = must('writeoffs', await sb.from('writeoffs').select(WO_SEL + ',deleted_at,changed_at')
      .in('id', ids).order('submitted_at'));
    return rows.map(woRow).map((w) => ({ ...w, lines: w.lines.slice().sort((a, b) => a.line_no - b.line_no) }));
  }
  // exported_at = changed_at лише для прочитаної версії: змінене після читання лишається невигруженим
  async function woMarkExported(list) {
    for (const w of list) {
      must('writeoffs', await sb.from('writeoffs').update({ exported_at: w.changed_at })
        .eq('id', w.id).eq('changed_at', w.changed_at));
    }
  }
  return { stores, settings, directions, products, orderedToday, lateRows, saveVegPrices,
    orderResult, hasOrderToday, activeOrderLines, submitOrderTx, requestLate, approveLate, markLateMailed, unmailedLate,
    exportSnapshot, markExported, reportSnapshot, noticeSeen, noticeAcked,
    woResult, submitWriteoffTx, woDocsOfStore, woRange, woFind, woMarkDeleted, adminLog, woExportSnapshot, woMarkExported };
}

module.exports = { createData };
