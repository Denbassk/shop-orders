// Перехідний день Роми 14.12.2026: 16.12 не приймаємо від точок, що вже замовили 15.12 (обидва замовлення -> доставка 17.12).
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../src/rules');
const { apiSubmitOrder } = require('../src/api/submit');
const { apiBootstrap, apiProducts } = require('../src/api/read');
const { DIRECTIONS } = require('../src/directions');

const AT16 = new Date('2026-12-16T10:00:00+02:00');
const AT17 = new Date('2026-12-17T10:00:00+02:00');
const BRIDGE = { bread: { day: '2026-12-16', prev: '2026-12-15' } };
const prod = (id, name, price) => ({ dir: 'bread', id, barcode: id, name, price, category: null, availability: null, box: null, status: 'active', sort: 0 });

function env({ at = AT16, prev = ['s1'], today = [] } = {}) {
  const has = (dir, id, day) => dir === 'bread' && (day === '2026-12-15' ? prev : day === '2026-12-16' ? today : []).includes(id);
  const sets = (day) => ({ bread: new Set(day === '2026-12-15' ? prev : day === '2026-12-16' ? today : []) });
  return {
    at, veg: { resolve: async (r) => r }, queueExport: () => {},
    data: {
      stores: async () => ['s1', 's2'].map((id) => ({ id, label: id, code: '', edrpou: '', days: {}, directions: ['bread'] })),
      settings: async () => ({ app_version: 'v', dirs_off: [], late_all: {}, order_bridge: BRIDGE }),
      directions: async () => DIRECTIONS,
      orderedToday: async (day) => sets(day),
      products: async () => [prod('111', 'Батон', 100)],
      lateRows: async () => [],
      hasOrderToday: async (dir, id, day) => has(dir, id, day),
      orderResult: async () => null,
      submitOrderTx: async (p) => ({ ok: true, duplicate: false, order_pk: 'x', is_addon: false, removed: 0, result: { ...p.result, removed: 0 } }),
    },
  };
}
const order = (storeId) => ({ dir: 'bread', storeId, orderId: 'o-' + storeId, items: [{ id: '111', qty: 5 }] });
const MSG = 'Ви вже замовили 15.12 на цю доставку. Повторно сьогодні не потрібно.';

test('bridgeOf: лише у свій день і для свого напрямку', () => {
  assert.equal(R.bridgeOf({ order_bridge: BRIDGE }, 'bread', '2026-12-16').prev, '2026-12-15');
  assert.equal(R.bridgeOf({ order_bridge: BRIDGE }, 'bread', '2026-12-17'), null);
  assert.equal(R.bridgeOf({ order_bridge: BRIDGE }, 'nbhz', '2026-12-16'), null);
  assert.equal(R.bridgeOf({}, 'bread', '2026-12-16'), null);
});

test('16.12: хто замовив 15.12 - відмова і на товарах, і на відправці; хто ні - замовляє', async () => {
  await assert.rejects(apiSubmitOrder(order('s1'), env()), { message: MSG });
  await assert.rejects(apiProducts({ dir: 'bread', storeId: 's1' }, env()), { message: MSG });
  const r = await apiSubmitOrder(order('s2'), env());
  assert.ok(r);
});

test('16.12: плитка продавця - «не ваш день» з поясненням лише для того, хто замовив 15.12', async () => {
  const b = await apiBootstrap(env());
  const s1 = b.stores.find((s) => s.id === 's1'), s2 = b.stores.find((s) => s.id === 's2');
  assert.equal(s1.dayOk.bread, false);
  assert.equal(s1.dayOff.bread, MSG);
  assert.equal(s2.dayOk.bread, true);
});

test('16.12: якщо сьогоднішнє замовлення вже є - зміна дозволена', async () => {
  const r = await apiSubmitOrder({ ...order('s1'), mode: 'replace' }, env({ today: ['s1'] }));
  assert.ok(r);
});

test('17.12: правило вже не діє', async () => {
  const r = await apiSubmitOrder(order('s1'), env({ at: AT17 }));
  assert.ok(r);
});
