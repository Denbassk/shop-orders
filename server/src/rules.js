// Правила календаря, дедлайнів, дозволів, адрес. Перенос з app/Deadline.gs, VegDays.gs, LateRequest.gs,
// Config.gs (minOrderOf_), Address.gs, Registry.gs (canonKey_, statusKey_).
//
// Усі функції чисті: час і налаштування приходять у ctx, до бази й мережі вони не ходять.
//   ctx = { at: Date, settings: { dirs_off, late_all, ... }, lateRows: [late_requests], directions?: { [dir]: cfg } }
//   lateRows - рядки таблиці late_requests ({dir, store_id, requested_at, approved_at}), ISO-рядки або Date.
//   store - об'єкт у формі loadStores_() (id, label, address, addrBread..., days, directions).

const { DIRECTIONS } = require('./directions');

// Чи знімає дозвіл закупниці обмеження по дню тижня (див. dayAllowed). false - день це логістика маршруту.
const LATE_OVERRIDES_DAY = false;
const LATE_TTL_MIN = 30;      // скільки хвилин діє дозвіл після натискання
const LATE_Q_TTL_MIN = 120;   // скільки висить сам запит, якщо на нього не відповіли

// ============================================================
// ЧАС (Europe/Kyiv)
// ============================================================
const KYIV_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Kyiv', hourCycle: 'h23', weekday: 'short',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// { day: 'yyyy-MM-dd', dmy: 'ДД.ММ.РРРР', time: 'HH:mm:ss', hh, mm, ss, dow: 0 нд ... 6 сб }
function kyivNow(at) {
  const p = {};
  KYIV_FMT.formatToParts(at || new Date()).forEach((x) => { p[x.type] = x.value; });
  return {
    day: `${p.year}-${p.month}-${p.day}`,
    dmy: `${p.day}.${p.month}.${p.year}`,
    time: `${p.hour}:${p.minute}:${p.second}`,
    hh: +p.hour, mm: +p.minute, ss: +p.second,
    dow: WEEKDAY[p.weekday],
  };
}

const atOf = (ctx) => (ctx && ctx.at) || new Date();
const settingsOf = (ctx) => (ctx && ctx.settings) || {};
const msOf = (v) => (v == null ? NaN : (v instanceof Date ? v.getTime() : Date.parse(v)));

// ============================================================
// НАПРЯМКИ І НАЛАШТУВАННЯ
// ============================================================
function dirCfg(key, ctx) {
  const all = (ctx && ctx.directions) || DIRECTIONS;
  const c = all[key];
  if (!c) throw new Error('Невідомий напрямок: "' + key + '". Доступні: ' + Object.keys(all).join(', ') + '.');
  return c;
}

// { [dir]: true } з settings.dirs_off
function disabledDirections(settings) {
  const map = {};
  ((settings && settings.dirs_off) || []).forEach((k) => { map[k] = true; });
  return map;
}

function dirEnabled(key, settings) {
  return !disabledDirections(settings)[key];
}

// ============================================================
// ДЕДЛАЙНИ ТА ДОЗВОЛИ
// ============================================================
// Ручне відкриття прийому для ВСІХ точок на сьогодні: settings.late_all = { <dir>: 'yyyy-MM-dd' }
function lateAllowed(dirKey, ctx) {
  const v = (settingsOf(ctx).late_all || {})[dirKey];
  return !!v && v === kyivNow(atOf(ctx)).day;
}

function lateLeftMs(rows, field, ttlMin, at) {
  let ts = NaN;
  rows.forEach((r) => { const t = msOf(r[field]); if (!(t <= ts)) ts = t; });     // найновіша; NaN програє
  if (isNaN(ts)) return 0;
  const left = ttlMin * 60000 - (at.getTime() - ts);
  return left > 0 ? left : 0;
}

function lateRowsOf(dirKey, storeId, ctx) {
  return ((ctx && ctx.lateRows) || []).filter((r) => r.dir === dirKey && String(r.store_id) === String(storeId));
}

// 'none' | 'pending' | 'approved'
function lateStatus(dirKey, storeId, ctx) {
  if (!dirKey || !storeId) return 'none';
  const rows = lateRowsOf(dirKey, storeId, ctx), at = atOf(ctx);
  if (lateLeftMs(rows, 'approved_at', LATE_TTL_MIN, at) > 0) return 'approved';
  if (lateLeftMs(rows, 'requested_at', LATE_Q_TTL_MIN, at) > 0) return 'pending';
  return 'none';
}

// Скільки хвилин ще діє дозвіл (0 - не діє)
function lateLeftMin(dirKey, storeId, ctx) {
  const ms = lateLeftMs(lateRowsOf(dirKey, storeId, ctx), 'approved_at', LATE_TTL_MIN, atOf(ctx));
  return ms > 0 ? Math.ceil(ms / 60000) : 0;
}

// --- Тимчасова зміна дедлайну (пульт) ---
// settings.deadline_override = { <dir>: { deadline: 'HH:MM', from: 'yyyy-MM-dd', to: 'yyyy-MM-dd', at: ISO } }.
// Базове cfg.deadline (БД, directions.cfg) не чіпаємо. Діє, поки сьогодні (Київ) у [from, to]; після to запис ігнорується,
// тож автоповернення не потребує ні cron, ні прибирання. Відкат = видалення запису (admin/write.js).
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const isHM = (s) => HM_RE.test(String(s || ''));
const isDay = (s) => DAY_RE.test(String(s || '')) && !isNaN(new Date(s + 'T00:00:00Z').getTime());
// різниця в днях між двома датами 'yyyy-MM-dd' (b - a)
const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

// 'active' (сьогодні в діапазоні) | 'scheduled' (діапазон попереду) | 'expired' (минув) | 'bad' (запис пошкоджений)
function deadlineOverrideState(ov, today) {
  if (!ov || !isHM(ov.deadline) || !isDay(ov.from) || !isDay(ov.to) || ov.to < ov.from) return 'bad';
  if (today > ov.to) return 'expired';
  return today >= ov.from ? 'active' : 'scheduled';
}

// ЄДИНЕ місце, де дедлайн напрямку стає ефективним: { dir: cfg } -> { dir: cfg' }, де cfg'.deadline - те, що діє зараз.
// baseDeadline - прописаний у БД; deadlineOverride - { deadline, from, to, active, at } (активний або запланований).
// Усі читачі cfg.deadline (продавець, закупниця, пульт, листи, здоров'я) беруть напрямки через data.directions(), що викликає це.
function withDeadlineOverrides(directions, overrides, at) {
  if (!overrides || typeof overrides !== 'object') return directions;
  const today = kyivNow(at).day;
  let out = directions;
  Object.keys(overrides).forEach((k) => {
    const cfg = directions[k], ov = overrides[k], st = deadlineOverrideState(ov, today);
    if (!cfg || st === 'bad' || st === 'expired') return;
    if (out === directions) out = { ...directions };
    out[k] = { ...cfg, deadline: st === 'active' ? ov.deadline : cfg.deadline, baseDeadline: cfg.deadline,
      deadlineOverride: { deadline: ov.deadline, from: ov.from, to: ov.to, active: st === 'active', at: ov.at || '' } };
  });
  return out;
}

const baseDeadlineOf = (cfg) => (cfg.baseDeadline !== undefined ? cfg.baseDeadline : cfg.deadline) || '';

// --- Тимчасовий строк доставки (пульт, 20.11.2026: Рома після обстрілу возить на післязавтра) ---
// settings.lead_override = { <dir>: { days: 1..7, from: 'yyyy-MM-dd', to: 'yyyy-MM-dd' | '' (без кінця), at: ISO } }.
// Дата замовлення (order_date) лишається днем подачі - змінюється лише те, що бачить продавець: «Доставка: вт 24.11».
// Без запису напрямок дату доставки не показує (як і раніше). Після `to` запис ігнорується сам.
const LEAD_MAX = 7;
const isLead = (n) => Number.isInteger(n) && n >= 1 && n <= LEAD_MAX;

// 'active' | 'scheduled' | 'expired' | 'bad'
function leadOverrideState(ov, today) {
  if (!ov || !isLead(ov.days) || !isDay(ov.from) || (ov.to && (!isDay(ov.to) || ov.to < ov.from))) return 'bad';
  if (ov.to && today > ov.to) return 'expired';
  return today >= ov.from ? 'active' : 'scheduled';
}

// { dir: cfg } -> cfg'.leadDays (діє зараз, лише коли запис активний) і cfg'.leadOverride (активний або запланований)
function withLeadOverrides(directions, overrides, at) {
  if (!overrides || typeof overrides !== 'object') return directions;
  const today = kyivNow(at).day;
  let out = directions;
  Object.keys(overrides).forEach((k) => {
    const cfg = directions[k], ov = overrides[k], st = leadOverrideState(ov, today);
    if (!cfg || st === 'bad' || st === 'expired') return;
    if (out === directions) out = { ...directions };
    out[k] = { ...cfg, leadOverride: { days: ov.days, from: ov.from, to: ov.to || '', active: st === 'active', at: ov.at || '' } };
    if (st === 'active') out[k].leadDays = ov.days;
  });
  return out;
}

// --- Тимчасова мінімалка (пульт, 30.11.2026: у Роми менший асортимент після обстрілу) ---
// settings.min_order_override = { <dir>: { value: грн у цінах постачальника (0 = без мінімалки), from, to ('' = без кінця), at } }.
// Продавець бачить value × markup. directions.cfg не змінюється; після `to` запис ігнорується сам.
const MIN_ORDER_MAX = 100000;
const isMinValue = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= MIN_ORDER_MAX;

function minOrderOverrideState(ov, today) {
  if (!ov || !isMinValue(ov.value) || !isDay(ov.from) || (ov.to && (!isDay(ov.to) || ov.to < ov.from))) return 'bad';
  if (ov.to && today > ov.to) return 'expired';
  return today >= ov.from ? 'active' : 'scheduled';
}

function withMinOrderOverrides(directions, overrides, at) {
  if (!overrides || typeof overrides !== 'object') return directions;
  const today = kyivNow(at).day;
  let out = directions;
  Object.keys(overrides).forEach((k) => {
    const cfg = directions[k], ov = overrides[k], st = minOrderOverrideState(ov, today);
    if (!cfg || st === 'bad' || st === 'expired') return;
    if (out === directions) out = { ...directions };
    out[k] = { ...cfg, minOrderOverride: { value: ov.value, from: ov.from, to: ov.to || '', active: st === 'active', at: ov.at || '' } };
    if (st === 'active') out[k].minOrderTemp = ov.value;
  });
  return out;
}

const DOW_SHORT = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const DOW_FULL = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'пʼятниця', 'субота'];

// Дата доставки замовлення, поданого сьогодні: null, якщо строк для напрямку не задано.
// { day: 'yyyy-MM-dd', short: 'вт 24.11', full: 'вівторок, 24.11', days }
function deliveryOf(cfg, at) {
  const n = cfg && cfg.leadDays;
  if (!isLead(n)) return null;
  const d = new Date(kyivNow(at).day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  const day = d.toISOString().slice(0, 10), dm = day.slice(8, 10) + '.' + day.slice(5, 7), w = d.getUTCDay();
  return { day, short: DOW_SHORT[w] + ' ' + dm, full: DOW_FULL[w] + ', ' + dm, days: n };
}

function deadlinePassed(dirKey, storeId, ctx) {
  const cfg = dirCfg(dirKey, ctx);
  if (!cfg.deadline) return false;
  if (lateAllowed(dirKey, ctx)) return false;
  if (storeId && cfg.lateRequest && lateStatus(dirKey, storeId, ctx) === 'approved') return false;
  const n = kyivNow(atOf(ctx));
  const p = String(cfg.deadline).split(':');
  return (n.hh * 60 + n.mm) >= (+p[0] * 60 + +p[1]);
}

// Прийом напрямку відкритий для всіх точок: дедлайн ще не настав або закупниця відкрила прийом усім (late_all).
// Поки відкритий - продавець міняє своє замовлення сам, без запиту дозволу (див. apiSubmitOrder, mode 'replace').
function windowOpen(dirKey, ctx) {
  return !deadlinePassed(dirKey, undefined, ctx);
}

// ============================================================
// ГРАФІК ПО ДНЯХ ТИЖНЯ
// ============================================================
const DAY_KEYS = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];   // індекс = getDay()

// "Пн, Ср" -> [1, 3]
function parseDays(s) {
  const t = String(s || '').toLowerCase();
  const out = [];
  for (let i = 0; i < 7; i++) if (t.indexOf(DAY_KEYS[i]) >= 0) out.push(i);
  return out;
}

// День тижня за Києвом: 0 нд ... 6 сб
function todayDow(at) {
  return kyivNow(at).dow;
}

// Дні прийому цієї точки по цьому напрямку
function storeDays(dirKey, store) {
  return ((store.days || {})[dirKey]) || [];
}

// Чи можна цій точці замовляти цей напрямок сьогодні
function dayAllowed(dirKey, store, ctx) {
  const cfg = dirCfg(dirKey, ctx);
  if (!cfg.orderDays) return true;
  const days = storeDays(dirKey, store);
  if (!days.length) return true;                      // день не заданий - не обмежуємо
  if (LATE_OVERRIDES_DAY && cfg.lateRequest && lateStatus(dirKey, store.id, ctx) === 'approved') return true;
  return days.indexOf(todayDow(atOf(ctx))) >= 0;
}

const DAY_FULL = { 0: 'неділя', 1: 'понеділок', 2: 'вівторок', 3: 'середа',
                   4: 'четвер', 5: 'пʼятниця', 6: 'субота' };   // апостроф U+02BC, як у VegDays.gs

function dayNamesOf(dirKey, store) {
  return storeDays(dirKey, store).map((d) => DAY_FULL[d]).join(', ');
}

// Текст, який бачить продавець у чужий день
function dayOffText(dirKey, store, ctx) {
  const cfg = dirCfg(dirKey, ctx);
  const base = cfg.dayOffText || 'Сьогодні цей напрямок не приймає замовлень.';
  const days = dayNamesOf(dirKey, store);
  return days ? base + ' Ваші дні: ' + days + '.' : base;
}

// ============================================================
// МІНІМАЛЬНЕ ЗАМОВЛЕННЯ
// ============================================================
// 'ДД.ММ.РРРР' (або з / і -) -> 'yyyy-MM-dd' для порівняння дат; null, якщо не дата
function dmyToDay(s) {
  const m = String(s || '').trim().match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})/);
  if (!m) return null;
  const day = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(day + 'T00:00:00Z');
  return isNaN(d.getTime()) ? null : day;
}

// Мінімальне замовлення з урахуванням запланованої зміни: minOrderChanges [{from:'ДД.ММ.РРРР', value}].
// Діє з 00:00 цієї дати за Києвом; береться найновіша зі змін, що вже настали.
function minOrderOf(cfg, at) {
  if (cfg.minOrderTemp != null) return cfg.minOrderTemp;          // тимчасова мінімалка з пульту (settings.min_order_override)
  return baseMinOrderOf(cfg, at);
}

// Мінімалка як прописано в directions.cfg (minOrder + minOrderChanges), без тимчасової з пульту
function baseMinOrderOf(cfg, at) {
  let v = cfg.minOrder;
  if (cfg.minOrderChanges && cfg.minOrderChanges.length) {
    const today = kyivNow(at).day;
    let best = null;
    cfg.minOrderChanges.forEach((ch) => {
      const d = dmyToDay(ch.from);
      if (d && today >= d && (!best || d > best.d)) best = { d, value: ch.value };
    });
    if (best) v = best.value;
  }
  return v;
}

// ============================================================
// АДРЕСИ
// ============================================================
const ADDR_STOP = {
  'м': 1, 'мiсто': 1, 'місто': 1, 'г': 0, 'харків': 1, 'харьков': 1, 'харкiв': 1,
  'вул': 1, 'вулиця': 1, 'ул': 1, 'улица': 1, 'пр': 1, 'прт': 1, 'проспект': 1, 'просп': 1,
  'пров': 1, 'провулок': 1, 'пер': 1, 'переулок': 1, 'пл': 1, 'площа': 1, 'площадь': 1, 'шосе': 1, 'шоссе': 1,
};

// Хлібний скрипт зберігає адресу скорочено:
// "м. Харків вул. Астрономічна, 44 Г" -> "Астрономічна, 44 г"
function shortenAddress(address) {
  let s = String(address || '').trim();
  s = s.replace(/^м\.\s*Харків\s*/i, '');
  s = s.replace(/^(вул\.|вулиця|пр-т|проспект|просп\.|пров\.|провулок|пл\.|площа|шосе)\s*/i, '');
  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

// Ключ порівняння адрес. Повна і скорочена адреса дають ОДНАКОВИЙ ключ.
// Службові слова ріжемо тільки на початку рядка, щоб не втратити літеру корпусу ("44 г") наприкінці.
function addrKey(address) {
  const s = String(address || '').toLowerCase()
    .replace(/[’''`"]/g, '')
    .replace(/пр[\-\s]*т(?=[\s.,]|$)/g, 'прт')
    .replace(/[^a-zа-яіїєґё0-9\/]+/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const t = s.split(' ');
  const out = [];
  for (let i = 0; i < t.length; i++) {
    if (i < 4 && ADDR_STOP[t[i]] === 1) continue;
    out.push(t[i]);
  }
  return out.join(' ');
}

// store_id = canonKey(адреса з Довідника)
function canonKey(s) {
  return String(s || '').toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^a-zа-яіїєґ0-9]+/gi, ' ')
    .replace(/\s+/g, ' ').trim();
}

// Ключ точки в сирому листі напрямку (колонка C)
function statusKey(dirKey, store, ctx) {
  const cfg = dirCfg(dirKey, ctx);
  const a = store[cfg.addressAlias];
  return addrKey(cfg.shortAddr ? shortenAddress(a) : a);
}

// Асортимент по точках (products.access_mode / access_stores, міграція 20261120000001): чи може точка бачити й замовляти позицію.
// 'all' (або порожньо - стара база без колонок) - усі; 'only' - лише перелічені; 'except' - усі, крім перелічених.
function productAllowed(p, storeId) {
  const mode = (p && p.access_mode) || 'all';
  if (mode === 'all') return true;
  const listed = Array.isArray(p.access_stores) && p.access_stores.indexOf(String(storeId)) >= 0;
  return mode === 'only' ? listed : mode === 'except' ? !listed : true;
}

// Перехідний день (settings.order_bridge = { dir: { day, prev, text } }): у день `day` точка, що вже має активне
// замовлення за `prev` (на ту саму доставку), не замовляє вдруге. 14.12.2026: Рома 15.12 -> 17.12 і 16.12 -> 17.12.
function bridgeOf(settings, dirKey, day) {
  const b = settings && settings.order_bridge && settings.order_bridge[dirKey];
  if (!b || b.day !== day || !isDay(b.prev)) return null;
  const prev = b.prev.slice(8, 10) + '.' + b.prev.slice(5, 7);
  return { prev: b.prev, text: String(b.text || ('Ви вже замовили ' + prev + ' на цю доставку. Повторно сьогодні не потрібно.')) };
}

module.exports = {
  bridgeOf,
  productAllowed,
  LATE_OVERRIDES_DAY, LATE_TTL_MIN, LATE_Q_TTL_MIN, DAY_KEYS, DAY_FULL,
  kyivNow, dirCfg, disabledDirections, dirEnabled,
  lateAllowed, lateStatus, lateLeftMin, deadlinePassed, windowOpen,
  isHM, isDay, dayDiff, deadlineOverrideState, withDeadlineOverrides, baseDeadlineOf,
  LEAD_MAX, isLead, leadOverrideState, withLeadOverrides, deliveryOf,
  MIN_ORDER_MAX, isMinValue, minOrderOverrideState, withMinOrderOverrides, baseMinOrderOf,
  parseDays, todayDow, storeDays, dayAllowed, dayNamesOf, dayOffText,
  dmyToDay, minOrderOf,
  shortenAddress, addrKey, canonKey, statusKey,
};
