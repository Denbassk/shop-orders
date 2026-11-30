// Бойове оточення пульта: секрети з env, лічильник спроб у базі. Окремо від runtime.js (менше конфліктів з Task 8).
const { loadEnv } = require('../env');
const { supabase } = require('../db');
const { createData } = require('../data');
const { DIRECTIONS } = require('../directions');
const googleApi = require('../google');
const { resolveTarget, exportTargetMode } = require('../export/target');
const { rebuildReports } = require('../reports/rebuild');
const { createAuth, hashEnvName } = require('./auth');
const { createSbFails } = require('./fails');
const { createAdminApi } = require('./index');
const { createAdminData } = require('./data');
const { createLinks } = require('./links');
const read = require('./read');
const write = require('./write');
const tools = require('./tools');
const wo = require('./writeoffs');
const stores = require('./stores');
const assort = require('./assortment');
const vegNew = require('./vegNew');
const { readVegPriceRows } = require('../import/parse');
const notices = require('./notices');
const incoming = require('./incoming');
const incomingData = require('../incoming');
const { defaultBq } = require('../bigquery');

function createAdminRuntime(opts = {}) {
  loadEnv();
  const sb = supabase();
  const data = createData(sb);
  const adm = createAdminData(sb);
  adm.dayLate = require('../buyer/data').dayLateOf(sb);   // запити дозволу за день - сторінка закупниці
  // пульт читає налаштування без 10-секундного кешу: після перемикання екран одразу показує новий стан
  const dataFresh = { ...data, settings: () => createData(sb).settings(), stores: () => createData(sb).stores(),
    directions: () => createData(sb).directions() };
  const roles = ['admin', ...Object.keys(DIRECTIONS).map((d) => 'buyer:' + d)];
  const hashes = Object.fromEntries(roles.map((r) => [r, process.env[hashEnvName(r)] || '']).filter(([, h]) => h));
  const auth = createAuth({ secret: process.env.ADMIN_JWT_SECRET || '', hashes, fails: createSbFails(sb) });

  // звіти і посилання - у ту саму ціль, що вигрузка (EXPORT_TARGET; до Task 11 - тестова таблиця)
  const target = resolveTarget(exportTargetMode());
  const links = createLinks({ target, sheetIdOf: googleApi.sheetIdOf });
  const reportEnv = () => ({ data, google: googleApi, target, at: new Date(), archive: { spreadsheetId: process.env.NBHZ_ARCHIVE_SPREADSHEET_ID || '' } });
  const rebuild = (dir, o) => rebuildReports(dir, reportEnv(), o);
  // «Сегодня»/«Хто замовив» до переключення: замовлення пише Apps Script, тож хто замовив - за БОЙОВИМИ сирими листами (лише читання).
  // PULT_GOOGLE_ORDERS=off вимикає; за замовчуванням увімкнено, поки EXPORT_TARGET не live (після переключення замовлення в базі).
  const gMode = process.env.PULT_GOOGLE_ORDERS || (exportTargetMode() === 'live' ? 'off' : 'live');
  const gOrders = gMode === 'off' ? null
    : require('./googleOrders').createGoogleOrders({ directions: DIRECTIONS, getValues: googleApi.getValues, a1q: googleApi.a1q });

  const env = () => {
    const at = new Date();
    let ats = null;                                   // час збирання звітів - один запит на виклик
    return { at, data: dataFresh, adm, links, storeEdit: process.env.PULT_STORE_EDIT === 'on',
      incoming: { fetch: (dir, products) => incomingData.fetchIncoming(defaultBq(), incomingData.INCOMING[dir], products) },
      vegPriceRows: async () => {
        const priceId = DIRECTIONS.veg.priceSpreadsheetId;
        const title = await googleApi.firstSheetTitle(priceId);
        return readVegPriceRows(await googleApi.getValues(priceId, googleApi.a1q(title, 'A1:Z')));
      },
      queueWoExport: opts.queueWoExport, rebuild, gOrders: gOrders ? (day, stores) => gOrders.byDir(day, stores) : undefined, queueExport: opts.queueExport || (() => {}),
      reportAt: async (k) => { ats = ats || adm.reportAts(); return read.reportAtOf((await ats)[k], at); } };
  };
  const api = createAdminApi({
    today: () => read.admToday(env()),
    schedule: (p) => read.admSchedule(p, env()),
    stores: (p) => read.admStores(p, env()),
    storesTable: () => read.admStoresTable(env()),
    storeCard: (p) => read.admStoreCard(p, env()),
    dirStores: (p) => read.admDirStores(p, env()),
    store: (p) => read.admStore(p, env()),
    log: () => read.admLogRead(env()),
    report: (p) => read.admReport(p, env()),
    cancelOrder: (p) => write.admCancelOrder(p, env()),
    openStore: (p) => write.admOpenStore(p, env()),
    openAll: (p) => write.admOpenAll(p, env()),
    closeAll: (p) => write.admCloseAll(p, env()),
    setDeadline: (p) => write.admSetDeadline(p, env()),
    revertDeadline: (p) => write.admRevertDeadline(p, env()),
    setLead: (p) => write.admSetLead(p, env()),
    revertLead: (p) => write.admRevertLead(p, env()),
    setMinOrder: (p) => write.admSetMinOrder(p, env()),
    revertMinOrder: (p) => write.admRevertMinOrder(p, env()),
    noticeList: (p) => notices.admNoticeList(p, env()),
    noticeWho: (p) => notices.admNoticeWho(p, env()),
    noticeAdd: (p) => notices.admNoticeAdd(p, env()),
    noticeOff: (p) => notices.admNoticeOff(p, env()),
    assortment: (p) => assort.admAssortment(p, env()),
    assortAdd: (p) => assort.admAssortAdd(p, env()),
    assortEdit: (p) => assort.admAssortEdit(p, env()),
    priceBulkPreview: (p) => assort.admPricePreview(p, env()),
    priceBulkApply: (p) => assort.admPriceApply(p, env()),
    assortStop: (p) => assort.admAssortStop(p, env()),
    assortAccess: (p) => assort.admAssortAccess(p, env()),
    vegNewPreview: (p) => vegNew.admVegNewPreview(p, env()),
    vegNewApply: (p) => vegNew.admVegNewApply(p, env()),
    incomingPreview: (p) => incoming.admIncomingPreview(p, env()),
    incomingApply: (p) => incoming.admIncomingApply(p, env()),
    setDirEnabled: (p) => write.admSetDirEnabled(p, env()),
    editOrder: (p) => write.admEditOrder(p, env()),
    batch: (p) => write.admBatch(p, (a, q) => api(a, q)),
    health: () => tools.admHealth(env()),
    healthClear: () => tools.admHealthClear(env()),
    card: (p) => tools.admCard(p, env()),
    cardSave: (p) => stores.admCardSave(p, env()),
    cardAdd: (p) => stores.admCardAdd(p, env()),
    woBrief: () => wo.admWoBrief(env()),
    woStats: (p) => wo.admWoStats(p, env()),
    woStore: (p) => wo.admWoStore(p, env()),
    woDelete: (p) => wo.admWoDelete(p, env()),
    woOpen: (p) => wo.admWoOpen(p, env()),
    woArchive: () => wo.admWoArchive(),
    woSetup: (p) => wo.admWoSetup(p, env()),
  });
  // помилки дій пульта -> «Здоров'я» (healthNoteError_('пульт: ' + action)), AUTH - ні; у фоні, відповідь не чекає
  const apiNoted = async (a, p) => {
    const r = await api(a, p);
    if (!r.ok && r.error !== 'AUTH') tools.noteError(adm, 'пульт: ' + a, r.error, new Date());
    return r;
  };
  // сторінка закупниці: напрямок - лише з підпису cookie (app.js), не з запиту
  // листи Google для сторінки закупниці: бойові таблиці (за замовчуванням) або ціль вигрузки (BUYER_SHEETS=target)
  const sheetsMode = process.env.BUYER_SHEETS === 'target' ? 'target' : 'live';
  const buyerSheets = require('../buyer/sheets').createBuyerSheets({ google: googleApi, mode: sheetsMode,
    sourceId: (d) => (sheetsMode === 'target' ? target.spreadsheetId(d) : DIRECTIONS[d].spreadsheetId) });
  const buyer = require('../buyer/api');
  const buyerApis = {};
  const buyerApi = (dir) => buyerApis[dir] || (buyerApis[dir] = createAdminApi({
    today: () => buyer.buyerToday(dir, env()),
    remove: (p) => buyer.buyerDelete(dir, p, env()),
    editOrder: (p) => write.admEditOrder({ ...(p || {}), dir }, env()),
    products: () => buyer.buyerProducts(dir, env()),
    setProduct: (p) => buyer.buyerSetProduct(dir, p, env()),
    addProduct: (p) => buyer.buyerAddProduct(dir, p, env()),
    info: () => buyer.buyerInfo(dir, env()),
    late: () => buyer.buyerLate(dir, env()),
    approve: (p) => write.admOpenStore({ ...(p || {}), dir }, env()),
    openAll: () => write.admOpenAll({ dir }, env()),
    closeAll: () => write.admCloseAll({ dir }, env()),
    report: () => read.admReport({ dir }, env()),
    sheets: (p) => buyerSheets.list(dir, { fresh: !!(p && p.fresh) }),
    sheet: (p) => buyerSheets.read(dir, (p || {}).key, { fresh: !!(p && p.fresh) }),
    summary: (p) => buyerSheets.summary(dir, { fresh: !!(p && p.fresh) }),
    // плитки точок: хто замовив / чекаємо / не їхній день (admDirStores пульта), без посилань на Google
    writeoffs: (p) => require('../buyer/writeoffs').stats(dir, p || {}),
    board: () => read.admDirStores({ dir }, { ...env(), links: {} }),
  }));
  // Excel листа звіту для закупниці - через сервісний акаунт (src/buyer/xlsx.js); токен створюється при першому скачуванні
  const xlsxMod = require('../buyer/xlsx');
  let tokenFn = null;
  const token = () => { tokenFn = tokenFn || xlsxMod.googleToken(require('googleapis').google, googleApi.loadCredentials()); return tokenFn(); };
  const buyerXlsx = (dir, key) => xlsxMod.createXlsx({ fetchFn: process.env.BUYER_XLSX === 'google' ? undefined : require('../buyer/xlsxLocal').fetchFor(buyerSheets, dir, key),  sheets: buyerSheets, token })(dir, key);
  return { auth, api: apiNoted, buyerApi, buyerXlsx };
}

module.exports = { createAdminRuntime };