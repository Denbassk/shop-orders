// Тимчасова мінімалка з пульту (30.11.2026, у Роми менший асортимент): settings.min_order_override = { dir: { value, from, to, at } }.
// value - у цінах постачальника; продавець бачить value × markup. directions.cfg (minOrder/minOrderChanges) не змінюється.
const test = require('node:test');
const assert = require('node:assert/strict');
const { DIRECTIONS } = require('../src/directions');
const R = require('../src/rules');
const W = require('../src/admin/write');
const { apiBootstrap, apiProducts } = require('../src/api/read');
const { admToday } = require('../src/admin/read');

const AT = new Date('2026-11-30T10:00:00+02:00');
const DAY = '2026-11-30';
const ov = (o = {}) => ({ value: 250, from: DAY, to: '', at: '2026-11-30T07:00:00.000Z', ...o });
const eff = (o, at = AT) => R.withMinOrderOverrides(DIRECTIONS, o, at);

test('min: стан запису і пошкоджені значення', () => {
  assert.equal(R.minOrderOverrideState(ov(), DAY), 'active');
  assert.equal(R.minOrderOverrideState(ov({ value: 0 }), DAY), 'active');
  assert.equal(R.minOrderOverrideState(ov({ from: '2026-12-01' }), DAY), 'scheduled');
  assert.equal(R.minOrderOverrideState(ov({ from: '2026-11-01', to: '2026-11-29' }), DAY), 'expired');
  for (const bad of [null, ov({ value: -1 }), ov({ value: '250' }), ov({ value: NaN }), ov({ value: 100001 }), ov({ from: '' }), ov({ to: 'x' })])
    assert.equal(R.minOrderOverrideState(bad, DAY), 'bad', JSON.stringify(bad));
});

test('min: активний запис замінює мінімалку з довідника (і minOrderChanges); 0 = без мінімалки; база окремо', () => {
  assert.equal(R.minOrderOf(DIRECTIONS.bread, AT), 400);                      // 350 + зміна з 01.10 -> 400
  const b = eff({ bread: ov() }).bread;
  assert.equal(R.minOrderOf(b, AT), 250);
  assert.equal(R.baseMinOrderOf(b, AT), 400);
  assert.equal(R.minOrderOf(eff({ bread: ov({ value: 0 }) }).bread, AT), 0);
  assert.equal(R.minOrderOf(eff({ bread: ov({ from: '2026-12-01' }) }).bread, AT), 400, 'запланована ще не діє');
  assert.equal(DIRECTIONS.bread.minOrderTemp, undefined, 'вхідний об\'єкт не мутується');
  assert.equal(eff(undefined), DIRECTIONS);
});

function mkEnv(set = {}) {
  const st = { log: [], set };
  const env = { at: AT, data: { directions: async () => DIRECTIONS }, adm: {
    adminLog: async (a, d) => { st.log.push([a, d]); },
    getSetting: async (k) => (k in st.set ? st.set[k] : null),
    setSetting: async (k, v) => { st.set[k] = v; } } };
  return { env, st };
}

test('setMinOrder: запис, журнал з базою; «з» у минулому = сьогодні; копійки округлюються', async () => {
  const { env, st } = mkEnv({ min_order_override: { veg: ov({ from: '2026-10-01', to: '2026-10-02' }) } });
  const r = await W.admSetMinOrder({ dir: 'bread', value: '250.004', from: '2026-11-01' }, env);
  assert.deepEqual(r, { ok: true, dir: 'bread', title: DIRECTIONS.bread.title, value: 250, base: 400, from: DAY, to: '', active: true, markup: 1 });
  assert.deepEqual(st.set.min_order_override, { bread: { value: 250, from: DAY, to: '', at: AT.toISOString() } });
  assert.deepEqual(st.log, [['Тимчасово змінено мінімалку', DIRECTIONS.bread.title + ': 250 грн замість 400, з 30.11 без кінця']]);
});

test('setMinOrder: некоректне -> помилка до запису', async () => {
  for (const [p, re] of [
    [{ dir: 'bread' }, /від 0 до/], [{ dir: 'bread', value: '' }, /від 0 до/], [{ dir: 'bread', value: -5 }, /від 0 до/], [{ dir: 'bread', value: 'abc' }, /від 0 до/],
    [{ dir: 'bread', value: 200, from: 'x' }, /Невірна дата/], [{ dir: 'bread', value: 200, from: '2026-12-05', to: '2026-12-01' }, /раніше/],
    [{ dir: 'bread', value: 200, from: '2026-11-01', to: '2026-11-02' }, /минув/], [{ dir: 'xx', value: 200 }, /Невідомий напрямок/],
  ]) {
    const { env, st } = mkEnv();
    await assert.rejects(W.admSetMinOrder(p, env), re, JSON.stringify(p));
    assert.equal(st.set.min_order_override, undefined); assert.equal(st.log.length, 0);
  }
});

test('revertMinOrder: прибирає свій напрямок, повертає базу; повторно - без журналу', async () => {
  const { env, st } = mkEnv({ min_order_override: { bread: ov(), veg: ov({ value: 300 }) } });
  assert.deepEqual(await W.admRevertMinOrder({ dir: 'bread' }, env), { ok: true, reverted: true, dir: 'bread', title: DIRECTIONS.bread.title, base: 400 });
  assert.deepEqual(Object.keys(st.set.min_order_override), ['veg']);
  assert.equal((await W.admRevertMinOrder({ dir: 'bread' }, env)).reverted, false);
  assert.equal(st.log.length, 1);
});

const sellerEnv = (directions) => ({ at: AT, veg: { resolve: async (r) => r }, data: {
  stores: async () => [{ id: 's1', label: 'Т1', code: '1', edrpou: '', days: {}, directions: ['bread', 'veg'] }],
  settings: async () => ({ app_version: 'v' }), directions: async () => directions, orderedToday: async () => ({}),
  lateRows: async () => [], products: async () => [{ id: '1', name: 'Хліб', price: 10, status: 'active', sort: 1 }] } });

test('продавець бачить тимчасову мінімалку × націнка (овочі 300 -> 450)', async () => {
  const d = eff({ bread: ov(), veg: ov({ value: 300 }) });
  const b = await apiBootstrap(sellerEnv(d));
  assert.equal(b.directions.bread.minOrder, 250);
  assert.equal(b.directions.veg.minOrder, 450);
  assert.equal((await apiProducts({ dir: 'bread', storeId: 's1' }, sellerEnv(d))).minOrder, 250);
  assert.equal((await apiBootstrap(sellerEnv(DIRECTIONS))).directions.bread.minOrder, 400);
});

test('пульт «Сегодня»: мінімалка зараз, з довідника, націнка і запис тимчасової', async () => {
  const env = (directions) => ({ at: AT, data: { stores: async () => [], settings: async () => ({}), directions: async () => directions, orderedToday: async () => ({}) } });
  const bread = (await admToday(env(eff({ bread: ov() })))).dirs.find((x) => x.key === 'bread');
  assert.deepEqual([bread.minOrder, bread.minOrderBase, bread.markup, bread.minOrderOverride.value], [250, 400, 1, 250]);
  const veg = (await admToday(env(DIRECTIONS))).dirs.find((x) => x.key === 'veg');
  assert.deepEqual([veg.minOrder, veg.minOrderBase, veg.markup, veg.minOrderOverride], [500, 500, 1.5, undefined]);
});
