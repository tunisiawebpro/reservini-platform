import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';

const rand = crypto.randomBytes(4).toString('hex');
const slug = { a: `ord-a-${rand}`, b: `ord-b-${rand}`, c: `ord-c-${rand}` };
const rid = {};
const ids = {};
const table = {};
let server;
let base;

const hex = () => crypto.randomBytes(6).toString('hex');
const tok = () => crypto.randomBytes(32).toString('base64url');
const key = () => `k-${crypto.randomBytes(8).toString('hex')}`;
const rows = async (sql, params) => (await pool.query(sql, params)).rows;
const count = async (restaurantId) =>
  (await rows('select count(*)::int as n from orders where restaurant_id = $1', [restaurantId]))[0]
    .n;

async function mkRestaurant(label, status = 'active') {
  const [r] = await rows(
    `insert into restaurants (slug, name, status) values ($1, $2, $3) returning id`,
    [slug[label], `Restaurant ${label}`, status]
  );
  rid[label] = r.id;
}

const mkCategory = async (restaurantId) =>
  (
    await rows(
      `insert into categories (restaurant_id, slug, name) values ($1, 'menu', 'Menu') returning id`,
      [restaurantId]
    )
  )[0].id;

async function mkProduct(
  restaurantId,
  categoryId,
  name,
  price,
  { available = true, archived = false } = {}
) {
  const [p] = await rows(
    `insert into products (restaurant_id, category_id, slug, name, price, available, archived_at)
     values ($1, $2, $3, $4, $5, $6, ${archived ? 'now()' : 'null'}) returning id`,
    [restaurantId, categoryId, `${name.toLowerCase()}-${hex()}`, name, price, available]
  );
  return p.id;
}

const mkGroup = async (restaurantId, productId, name, min, max) =>
  (
    await rows(
      `insert into product_option_groups (restaurant_id, product_id, name, min_select, max_select)
     values ($1, $2, $3, $4, $5) returning id`,
      [restaurantId, productId, name, min, max]
    )
  )[0].id;

const mkOption = async (restaurantId, groupId, name, delta, available = true) =>
  (
    await rows(
      `insert into product_options (restaurant_id, group_id, name, price_delta, available)
     values ($1, $2, $3, $4, $5) returning id`,
      [restaurantId, groupId, name, delta, available]
    )
  )[0].id;

async function mkTable(restaurantId, label, archived = false) {
  const token = tok();
  await pool.query(
    `insert into tables (restaurant_id, label, token, archived_at)
     values ($1, $2, $3, ${archived ? 'now()' : 'null'})`,
    [restaurantId, label, token]
  );
  return token;
}

before(async () => {
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;

  await mkRestaurant('a');
  await mkRestaurant('b');
  await mkRestaurant('c', 'onboarding');
  await pool.query(
    `update restaurant_settings set service_charge_rate = 0.1, tax_rate = 0.07 where restaurant_id = $1`,
    [rid.a]
  );

  const catA = await mkCategory(rid.a);
  const catB = await mkCategory(rid.b);

  ids.coffee = await mkProduct(rid.a, catA, 'Coffee', '3.500');
  const size = await mkGroup(rid.a, ids.coffee, 'Size', 1, 1);
  ids.small = await mkOption(rid.a, size, 'Small', '0');
  ids.large = await mkOption(rid.a, size, 'Large', '1.250');
  ids.huge = await mkOption(rid.a, size, 'Huge', '2.000', false);
  const extras = await mkGroup(rid.a, ids.coffee, 'Extras', 0, 2);
  ids.sugar = await mkOption(rid.a, extras, 'Sugar', '0.200');
  ids.milk = await mkOption(rid.a, extras, 'Milk', '0.300');
  ids.syrup = await mkOption(rid.a, extras, 'Syrup', '0.500');

  ids.tea = await mkProduct(rid.a, catA, 'Tea', '2.000');
  ids.cake = await mkProduct(rid.a, catA, 'Cake', '5.000');
  ids.juice = await mkProduct(rid.a, catA, 'Juice', '4.000');
  ids.ice = await mkOption(rid.a, await mkGroup(rid.a, ids.juice, 'Ice', 0, 1), 'Ice', '0');
  ids.soldout = await mkProduct(rid.a, catA, 'Soldout', '1.000', { available: false });
  ids.gone = await mkProduct(rid.a, catA, 'Gone', '1.000', { archived: true });
  ids.pizza = await mkProduct(rid.b, catB, 'Pizza', '10.000');

  table.a = await mkTable(rid.a, 'T1');
  table.archived = await mkTable(rid.a, 'T9', true);
  table.b = await mkTable(rid.b, 'T1');
});

after(async () => {
  server.close();
  await pool.end();
});

const post = (s, body, { idem = key(), headers = {} } = {}) =>
  fetch(`${base}/api/v1/public/restaurants/${s}/orders`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(idem ? { 'idempotency-key': idem } : {}),
      ...headers,
    },
    body: JSON.stringify(body),
  });
const dineIn = (items, extra = {}) => ({
  orderType: 'dine_in',
  tableToken: table.a,
  customerName: 'Sami',
  items,
  ...extra,
});
const line = (productId, quantity = 1, optionIds = []) => ({ productId, quantity, optionIds });
const track = (token) => fetch(`${base}/api/v1/public/orders/${token}`);

async function expectError(res, status, code) {
  assert.equal(res.status, status);
  assert.equal((await res.json()).error.code, code);
}

test('totals are computed on the server from database prices and snapshotted', async () => {
  const res = await post(slug.a, {
    ...dineIn([
      { ...line(ids.coffee, 2, [ids.large, ids.milk]), unitPrice: '0.001' },
      line(ids.tea),
    ]),
    total: '0.001',
    subtotal: '0.001',
    price: '0.001',
  });
  assert.equal(res.status, 201);
  const { order, replayed } = await res.json();
  assert.equal(replayed, false);
  assert.equal(order.currency, 'TND');
  assert.equal(order.status, 'pending');
  assert.equal(order.paymentStatus, 'unpaid');
  assert.equal(order.subtotal, '12.100');
  assert.equal(order.serviceCharge, '1.210');
  assert.equal(order.taxTotal, '0.932');
  assert.equal(order.total, '14.242');
  assert.equal(order.items.length, 2);
  assert.equal(order.items[0].name, 'Coffee');
  assert.equal(order.items[0].unitPrice, '3.500');
  assert.equal(order.items[0].optionsUnitTotal, '1.550');
  assert.equal(order.items[0].lineTotal, '10.100');
  assert.deepEqual(order.items[0].options.map((o) => o.name).sort(), ['Large', 'Milk']);

  const snap = await rows(
    `select i.product_name, o.option_name, o.price_delta::text as price_delta
       from order_items i
       join orders ord on ord.id = i.order_id
       left join order_item_options o on o.order_item_id = i.id
      where ord.public_token = $1 order by i.position, o.option_name`,
    [order.publicToken]
  );
  assert.equal(snap.length, 3);
  assert.deepEqual(
    snap.filter((r) => r.product_name === 'Coffee').map((r) => r.option_name),
    ['Large', 'Milk']
  );
});

test('dine-in order binds to the scanned table and logs a created event', async () => {
  const res = await post(slug.a, {
    orderType: 'dine_in',
    tableToken: table.a,
    items: [line(ids.tea)],
  });
  assert.equal(res.status, 201);
  const text = await res.text();
  const { order } = JSON.parse(text);
  assert.equal(order.orderType, 'dine_in');
  assert.equal(order.tableLabel, 'T1');
  assert.equal(text.includes(table.a), false);
  const events = await rows(
    `select e.event_type, e.from_status, e.to_status from order_events e
       join orders o on o.id = e.order_id where o.public_token = $1`,
    [order.publicToken]
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].event_type, 'created');
  assert.equal(events[0].from_status, null);
  assert.equal(events[0].to_status, 'pending');
  const paid = await rows(
    'select payment_status, paid_by_user_id from orders where public_token = $1',
    [order.publicToken]
  );
  assert.equal(paid[0].payment_status, 'unpaid');
  assert.equal(paid[0].paid_by_user_id, null);
});

test('public order requests require dine-in and reject takeaway', async () => {
  await expectError(
    await post(slug.a, {
      orderType: 'takeaway',
      customerName: 'Sami',
      items: [line(ids.tea)],
    }),
    400,
    'validation_error'
  );
  const res = await post(slug.a, dineIn([line(ids.tea)], { tableToken: table.a }));
  assert.equal(res.status, 201);
  const { order } = await res.json();
  assert.equal(order.orderType, 'dine_in');
  assert.equal(order.tableLabel, 'T1');
});

test('dine-in rejects missing, unknown, foreign and archived table tokens', async () => {
  const items = [line(ids.tea)];
  await expectError(await post(slug.a, { orderType: 'dine_in', items }), 400, 'validation_error');
  await expectError(
    await post(slug.a, { orderType: 'dine_in', tableToken: tok(), items }),
    422,
    'invalid_table'
  );
  await expectError(
    await post(slug.a, { orderType: 'dine_in', tableToken: table.b, items }),
    422,
    'invalid_table'
  );
  await expectError(
    await post(slug.a, { orderType: 'dine_in', tableToken: table.archived, items }),
    422,
    'invalid_table'
  );
});

test('malformed requests are rejected with 400 and create nothing', async () => {
  const start = await count(rid.a);
  const tea = [line(ids.tea)];
  const overrides = [
    { orderType: 'delivery' },
    { items: [] },
    { items: undefined },
    { items: [null] },
    { items: Array.from({ length: 51 }, () => line(ids.tea)) },
    { items: [line(ids.tea, 0)] },
    { items: [line(ids.tea, 100)] },
    { items: [line(ids.tea, 1.5)] },
    { items: [{ productId: ids.tea, quantity: '2' }] },
    { items: [line('nope')] },
    { items: [{ productId: ids.tea, quantity: 1, optionIds: 'x' }] },
    { items: [line(ids.coffee, 1, [ids.large, ids.large])] },
    { notes: 'x'.repeat(501) },
    { items: [{ ...line(ids.tea), notes: 'x'.repeat(201) }] },
    { customerPhone: 'abc' },
    { customerName: 123 },
  ];
  for (const override of overrides) {
    const res = await post(slug.a, { ...dineIn(tea), ...override });
    assert.equal(res.status, 400, JSON.stringify(override).slice(0, 80));
  }
  assert.equal((await post(slug.a, [])).status, 400);
  assert.equal((await post(slug.a, dineIn(tea), { idem: null })).status, 400);
  assert.equal((await post(slug.a, dineIn(tea), { idem: 'abc' })).status, 400);
  assert.equal((await post(slug.a, dineIn(tea), { idem: 'bad key with spaces!' })).status, 400);
  assert.equal(await count(rid.a), start);
});

test('unavailable, archived, unknown and foreign products are rejected', async () => {
  const start = await count(rid.a);
  for (const productId of [ids.soldout, ids.gone, ids.pizza, crypto.randomUUID()]) {
    await expectError(await post(slug.a, dineIn([line(productId)])), 422, 'product_unavailable');
  }
  await expectError(
    await post(slug.a, dineIn([line(ids.tea), line(ids.soldout)])),
    422,
    'product_unavailable'
  );
  assert.equal(await count(rid.a), start);
});

test('option rules are enforced on the server', async () => {
  const start = await count(rid.a);
  const cases = [
    [[ids.milk], 'invalid_option_selection'],
    [[ids.small, ids.large], 'invalid_option_selection'],
    [[ids.large, ids.sugar, ids.milk, ids.syrup], 'invalid_option_selection'],
    [[ids.large, ids.ice], 'invalid_option'],
    [[crypto.randomUUID()], 'invalid_option'],
    [[ids.huge], 'option_unavailable'],
  ];
  for (const [optionIds, code] of cases) {
    await expectError(await post(slug.a, dineIn([line(ids.coffee, 1, optionIds)])), 422, code);
  }
  assert.equal(await count(rid.a), start);
  const ok = await post(slug.a, dineIn([line(ids.coffee, 1, [ids.small])]));
  assert.equal(ok.status, 201);
});

test('restaurant settings control which orders are accepted', async () => {
  const set = (column, value) =>
    pool.query(`update restaurant_settings set ${column} = $1 where restaurant_id = $2`, [
      value,
      rid.a,
    ]);
  const dineInRequest = {
    orderType: 'dine_in',
    tableToken: table.a,
    items: [line(ids.tea)],
  };
  try {
    await set('accepting_orders', false);
    await expectError(await post(slug.a, dineIn([line(ids.tea)])), 422, 'ordering_closed');
    await set('accepting_orders', true);

    await set('dine_in_enabled', false);
    await expectError(await post(slug.a, dineInRequest), 422, 'order_type_disabled');
    await set('dine_in_enabled', true);
    assert.equal((await post(slug.a, dineIn([line(ids.tea)]))).status, 201);

    await set('takeaway_enabled', true);
    await expectError(
      await post(slug.a, {
        orderType: 'takeaway',
        customerName: 'Sami',
        items: [line(ids.tea)],
      }),
      400,
      'validation_error'
    );
    assert.equal((await post(slug.a, dineInRequest)).status, 201);
  } finally {
    await pool.query(
      `update restaurant_settings
          set accepting_orders = true, dine_in_enabled = true, takeaway_enabled = true
        where restaurant_id = $1`,
      [rid.a]
    );
  }
});

test('unknown and not-yet-active restaurants give identical 404 responses', async () => {
  const unknown = await post(`nope-${rand}`, dineIn([line(ids.tea)]));
  const onboarding = await post(slug.c, dineIn([line(ids.tea)]));
  assert.equal(unknown.status, 404);
  assert.equal(onboarding.status, 404);
  assert.deepEqual(await onboarding.json(), await unknown.json());
});

test('a retried submission returns the same order instead of creating a duplicate', async () => {
  const k = key();
  const start = await count(rid.a);
  const first = await post(
    slug.a,
    dineIn([line(ids.coffee, 1, [ids.large, ids.milk, ids.sugar])]),
    { idem: k }
  );
  const second = await post(
    slug.a,
    dineIn([line(ids.coffee, 1, [ids.sugar, ids.milk, ids.large])]),
    { idem: k }
  );
  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  const a = await first.json();
  const b = await second.json();
  assert.equal(b.replayed, true);
  assert.equal(b.order.publicToken, a.order.publicToken);
  assert.equal(b.order.orderNumber, a.order.orderNumber);
  assert.equal(await count(rid.a), start + 1);
});

test('simultaneous submissions with one key create exactly one order', async () => {
  const k = key();
  const start = await count(rid.a);
  const body = dineIn([line(ids.tea, 2)]);
  const results = await Promise.all(
    Array.from({ length: 8 }, () => post(slug.a, body, { idem: k }))
  );
  const statuses = results.map((r) => r.status);
  const bodies = await Promise.all(results.map((r) => r.json()));
  assert.equal(statuses.filter((s) => s === 201).length, 1);
  assert.equal(statuses.filter((s) => s === 200).length, 7);
  assert.equal(new Set(bodies.map((b) => b.order.publicToken)).size, 1);
  assert.equal(await count(rid.a), start + 1);
});

test('reusing a key with a different payload is rejected', async () => {
  const k = key();
  assert.equal((await post(slug.a, dineIn([line(ids.tea, 1)]), { idem: k })).status, 201);
  const start = await count(rid.a);
  await expectError(
    await post(slug.a, dineIn([line(ids.tea, 2)]), { idem: k }),
    422,
    'idempotency_key_reused'
  );
  assert.equal(await count(rid.a), start);
});

test('idempotency keys are scoped to a restaurant', async () => {
  const k = key();
  const a = await post(slug.a, dineIn([line(ids.tea)]), { idem: k });
  const b = await post(slug.b, dineIn([line(ids.pizza)], { tableToken: table.b }), { idem: k });
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  assert.notEqual((await a.json()).order.publicToken, (await b.json()).order.publicToken);
});

test('order numbers are sequential and unique per restaurant', async () => {
  const numbers = [];
  for (let i = 0; i < 3; i++) {
    const res = await post(slug.b, dineIn([line(ids.pizza)], { tableToken: table.b }));
    assert.equal(res.status, 201);
    numbers.push((await res.json()).order.orderNumber);
  }
  assert.equal(numbers[1], numbers[0] + 1);
  assert.equal(numbers[2], numbers[0] + 2);

  const parallel = await Promise.all(
    Array.from({ length: 6 }, () =>
      post(slug.b, dineIn([line(ids.pizza)], { tableToken: table.b }))
    )
  );
  const more = [];
  for (const res of parallel) {
    assert.equal(res.status, 201);
    more.push((await res.json()).order.orderNumber);
  }
  assert.equal(new Set([...numbers, ...more]).size, 9);
});

test('tracking by public token returns restaurant branding and leaks no internal or personal data', async () => {
  await pool.query(
    `update restaurant_settings set theme = 'berry', logo_url = $2 where restaurant_id = $1`,
    [rid.a, `/uploads/${'a'.repeat(32)}.webp`]
  );
  const res = await post(
    slug.a,
    dineIn([line(ids.tea)], { customerPhone: '+216 20 123 456', notes: 'no sugar' })
  );
  const { order } = await res.json();
  const tracked = await track(order.publicToken);
  assert.equal(tracked.status, 200);
  assert.equal(tracked.headers.get('cache-control'), 'no-store');
  const text = await tracked.text();
  const body = JSON.parse(text);
  assert.equal(body.order.status, 'pending');
  assert.equal(body.order.restaurant.name, 'Restaurant a');
  assert.equal(body.order.restaurant.theme, 'berry');
  assert.equal(body.order.restaurant.logoUrl, `/uploads/${'a'.repeat(32)}.webp`);
  for (const secret of ['Sami', '+216 20 123 456', 'no sugar', rid.a, ids.tea, 'restaurant_id']) {
    assert.equal(text.includes(secret), false, secret);
  }
  assert.equal((await track(tok())).status, 404);
  assert.equal((await track('short')).status, 404);
});

test('an order keeps its names and prices after the menu changes', async () => {
  const res = await post(slug.a, dineIn([line(ids.cake, 2)]));
  const { order } = await res.json();
  await pool.query(`update products set price = '9.999', name = 'Renamed' where id = $1`, [
    ids.cake,
  ]);
  const tracked = await (await track(order.publicToken)).json();
  assert.equal(tracked.order.items[0].name, 'Cake');
  assert.equal(tracked.order.items[0].unitPrice, '5.000');
  assert.equal(tracked.order.items[0].lineTotal, '10.000');
});

test('order creation is rate limited per client', async () => {
  const limited = createApp({ orderRateLimit: 3 }).listen(0);
  try {
    const url = `http://localhost:${limited.address().port}/api/v1/public/restaurants/${slug.a}/orders`;
    const send = () =>
      fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': key() },
        body: '{}',
      });
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await send()).status);
    assert.deepEqual(statuses, [400, 400, 400, 429]);
  } finally {
    limited.close();
  }
});

test('new restaurants get default settings and invalid settings are rejected', async () => {
  const [s] = await rows(
    `select currency, timezone, locale, dine_in_enabled, takeaway_enabled, accepting_orders,
            service_charge_rate::text as service_rate, tax_rate::text as tax_rate
       from restaurant_settings where restaurant_id = $1`,
    [rid.b]
  );
  assert.equal(s.currency, 'TND');
  assert.equal(s.timezone, 'Africa/Tunis');
  assert.equal(s.locale, 'fr');
  assert.equal(s.dine_in_enabled && s.takeaway_enabled && s.accepting_orders, true);
  assert.equal(s.service_rate, '0.0000');
  assert.equal(s.tax_rate, '0.0000');
  await assert.rejects(
    pool.query('update restaurant_settings set tax_rate = 1.5 where restaurant_id = $1', [rid.b]),
    (e) => e.code === '23514'
  );
  await assert.rejects(
    pool.query(`update restaurant_settings set currency = 'tnd' where restaurant_id = $1`, [rid.b]),
    (e) => e.code === '23514'
  );
});
