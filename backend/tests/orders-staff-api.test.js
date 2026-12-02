import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { hashPassword } from '../src/utils/password.js';

const rand = crypto.randomBytes(4).toString('hex');
const password = 'staff-orders-password';
const created = { users: [], restaurants: [] };
const slug = {};
const cookie = {};
let server;
let base;
let passwordHash;

const idem = () => `k-${crypto.randomBytes(8).toString('hex')}`;

async function addUser(label) {
  const r = await pool.query(
    `insert into users (email, password_hash, full_name) values ($1, $2, $3) returning id, email`,
    [`${label}-${rand}@example.com`, passwordHash, `User ${label}`]
  );
  created.users.push(r.rows[0].id);
  return r.rows[0];
}

async function addRestaurant(label) {
  const s = `stafford-${label}-${rand}`;
  const r = await pool.query(
    `insert into restaurants (slug, name, status) values ($1, $2, 'active') returning id`,
    [s, `Restaurant ${label}`]
  );
  created.restaurants.push(r.rows[0].id);
  slug[label] = s;
  return r.rows[0].id;
}

const addMember = (rid, uid, role) =>
  pool.query(`insert into restaurant_members (restaurant_id, user_id, role) values ($1, $2, $3)`, [
    rid,
    uid,
    role,
  ]);

async function login(user) {
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: user.email, password }),
  });
  assert.equal(res.status, 200);
  return res.headers.getSetCookie()[0].split(';')[0];
}

const api = (method, path, c, body) =>
  fetch(`${base}/api/v1${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function expectError(res, status, code) {
  assert.equal(res.status, status, `expected ${status} got ${res.status}`);
  assert.equal((await res.json()).error.code, code);
}

let productA = null;
let productB = null;
let tableTokenA = null;
let tableTokenB = null;
let ridA = null;
let ridB = null;

async function makeProduct(rid) {
  const cat = await pool.query(
    `insert into categories (restaurant_id, slug, name) values ($1, $2, 'C') returning id`,
    [rid, `c-${crypto.randomBytes(4).toString('hex')}`]
  );
  const p = await pool.query(
    `insert into products (restaurant_id, category_id, slug, name, price)
     values ($1, $2, $3, 'Coffee', '4.000') returning id`,
    [rid, cat.rows[0].id, `p-${crypto.randomBytes(4).toString('hex')}`]
  );
  return p.rows[0].id;
}

async function makeTable(rid, label) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query(`insert into tables (restaurant_id, label, token) values ($1, $2, $3)`, [
    rid,
    label,
    token,
  ]);
  return token;
}

// Creates a real order through the public API so pricing and events are real.
async function createOrder(s, productId) {
  const res = await fetch(`${base}/api/v1/public/restaurants/${s}/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': idem() },
    body: JSON.stringify({
      orderType: 'dine_in',
      tableToken: s === slug.a ? tableTokenA : tableTokenB,
      customerName: 'Sami',
      items: [{ productId, quantity: 1, optionIds: [] }],
    }),
  });
  assert.equal(res.status, 201);
  const { order } = await res.json();
  const row = await pool.query('select id from orders where public_token = $1', [
    order.publicToken,
  ]);
  return { id: row.rows[0].id, token: order.publicToken, total: order.total };
}

before(async () => {
  passwordHash = await hashPassword(password);
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;

  ridA = await addRestaurant('a');
  ridB = await addRestaurant('b');
  const ownerA = await addUser('so-owner-a');
  const staffA = await addUser('so-staff-a');
  const kitchenA = await addUser('so-kitchen-a');
  const ownerB = await addUser('so-owner-b');
  await addMember(ridA, ownerA.id, 'owner');
  await addMember(ridA, staffA.id, 'staff');
  await addMember(ridA, kitchenA.id, 'kitchen');
  await addMember(ridB, ownerB.id, 'owner');

  cookie.ownerA = await login(ownerA);
  cookie.staffA = await login(staffA);
  cookie.kitchenA = await login(kitchenA);
  cookie.ownerB = await login(ownerB);

  productA = await makeProduct(ridA);
  productB = await makeProduct(ridB);
  tableTokenA = await makeTable(ridA, 'T1');
  tableTokenB = await makeTable(ridB, 'T1');
});

after(async () => {
  const ids = created.restaurants;
  // order_events is append-only, so the trigger must be off for the cleanup.
  await pool.query('alter table order_events disable trigger order_events_append_only');
  await pool.query(`delete from order_events where restaurant_id = any($1::uuid[])`, [ids]);
  await pool.query('alter table order_events enable trigger order_events_append_only');
  await pool.query(`delete from idempotency_keys where restaurant_id = any($1::uuid[])`, [ids]);
  await pool.query(`delete from order_item_options where restaurant_id = any($1::uuid[])`, [ids]);
  await pool.query(`delete from order_items where restaurant_id = any($1::uuid[])`, [ids]);
  await pool.query(`delete from orders where restaurant_id = any($1::uuid[])`, [ids]);
  await pool.query(`delete from restaurant_counters where restaurant_id = any($1::uuid[])`, [ids]);
  await pool.query(`delete from products where restaurant_id = any($1::uuid[])`, [ids]);
  await pool.query(`delete from categories where restaurant_id = any($1::uuid[])`, [ids]);
  await pool.query(`delete from tables where restaurant_id = any($1::uuid[])`, [ids]);
  await pool.query(`delete from restaurant_members where restaurant_id = any($1::uuid[])`, [ids]);
  await pool.query(`delete from restaurant_settings where restaurant_id = any($1::uuid[])`, [ids]);
  await pool.query(`delete from restaurants where id = any($1::uuid[])`, [ids]);
  await pool.query(`delete from users where id = any($1::uuid[])`, [created.users]);
  server.close();
  await pool.end();
});

test('an unauthenticated request to the staff order list is 401', async () => {
  assert.equal((await api('GET', `/restaurants/${slug.a}/orders`)).status, 401);
});

test('a member sees only the orders of their own restaurant', async () => {
  const mine = await createOrder(slug.a, productA);
  const other = await createOrder(slug.b, productB);

  const res = await api('GET', `/restaurants/${slug.a}/orders`, cookie.ownerA);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.orders.length, 1);
  assert.equal(body.orders[0].id, mine.id);
  assert.equal(body.orders[0].status, 'pending');
  assert.equal(body.orders[0].customerName, 'Sami');
  assert.equal(body.orders[0].total, mine.total);
  assert.equal(
    body.orders.some((o) => o.id === other.id),
    false
  );
  assert.equal(body.counts.byStatus.pending, 1);
  assert.equal(body.counts.total, 1);
});

test('the list can be filtered by status and paginated', async () => {
  const a = await createOrder(slug.a, productA);
  const b = await createOrder(slug.a, productA);
  await api('POST', `/restaurants/${slug.a}/orders/${a.id}/accept`, cookie.ownerA);

  const pending = await (
    await api('GET', `/restaurants/${slug.a}/orders?status=pending`, cookie.ownerA)
  ).json();
  assert.equal(
    pending.orders.some((o) => o.id === b.id),
    true
  );
  assert.equal(
    pending.orders.some((o) => o.id === a.id),
    false
  );
  assert.equal(pending.counts.byStatus.accepted >= 1, true);

  const both = await (
    await api('GET', `/restaurants/${slug.a}/orders?status=pending,accepted`, cookie.ownerA)
  ).json();
  assert.equal(
    both.orders.some((o) => o.id === b.id),
    true
  );
  assert.equal(
    both.orders.some((o) => o.id === a.id),
    true
  );

  const limited = await (
    await api('GET', `/restaurants/${slug.a}/orders?limit=1&offset=0`, cookie.ownerA)
  ).json();
  assert.equal(limited.orders.length, 1);
  assert.equal(limited.limit, 1);

  await expectError(
    await api('GET', `/restaurants/${slug.a}/orders?status=bogus`, cookie.ownerA),
    400,
    'validation_error'
  );
  await expectError(
    await api('GET', `/restaurants/${slug.a}/orders?limit=0`, cookie.ownerA),
    400,
    'validation_error'
  );
});

test('a single order can be read with its items and events', async () => {
  const order = await createOrder(slug.a, productA);
  const res = await api('GET', `/restaurants/${slug.a}/orders/${order.id}`, cookie.staffA);
  assert.equal(res.status, 200);
  const { order: body } = await res.json();
  assert.equal(body.id, order.id);
  assert.equal(body.items.length, 1);
  assert.equal(body.items[0].name, 'Coffee');
  assert.equal(body.events.length, 1);
  assert.equal(body.events[0].type, 'created');
  assert.equal(body.events[0].toStatus, 'pending');
});

test('an order of another restaurant is 404 for every staff route', async () => {
  const foreign = await createOrder(slug.b, productB);
  assert.equal(
    (await api('GET', `/restaurants/${slug.a}/orders/${foreign.id}`, cookie.ownerA)).status,
    404
  );
  assert.equal(
    (await api('POST', `/restaurants/${slug.a}/orders/${foreign.id}/accept`, cookie.ownerA)).status,
    404
  );
  assert.equal(
    (
      await api('POST', `/restaurants/${slug.a}/orders/${foreign.id}/payment`, cookie.ownerA, {
        method: 'cash',
      })
    ).status,
    404
  );
  const row = await pool.query('select status from orders where id = $1', [foreign.id]);
  assert.equal(row.rows[0].status, 'pending');
});

test('the full happy path walks pending -> accepted -> preparing -> ready -> completed', async () => {
  const order = await createOrder(slug.a, productA);
  const steps = [
    ['accept', 'accepted'],
    ['prepare', 'preparing'],
    ['ready', 'ready'],
    ['complete', 'completed'],
  ];
  let previous = 'pending';
  for (const [action, expected] of steps) {
    const res = await api(
      'POST',
      `/restaurants/${slug.a}/orders/${order.id}/${action}`,
      cookie.staffA
    );
    assert.equal(res.status, 200, `${action} failed`);
    const body = await res.json();
    assert.equal(body.from, previous);
    assert.equal(body.to, expected);
    assert.equal(body.order.status, expected);
    previous = expected;
  }
  const events = await pool.query(
    `select event_type, from_status, to_status from order_events
      where order_id = $1 order by id`,
    [order.id]
  );
  assert.deepEqual(
    events.rows.map((e) => e.event_type),
    ['created', 'accepted', 'preparing', 'ready', 'completed']
  );
  assert.equal(events.rows[2].from_status, 'accepted');
  assert.equal(events.rows[2].to_status, 'preparing');
});

test('an invalid transition is 409 and leaves the order untouched', async () => {
  const order = await createOrder(slug.a, productA);
  await expectError(
    await api('POST', `/restaurants/${slug.a}/orders/${order.id}/complete`, cookie.ownerA),
    409,
    'invalid_transition'
  );
  await expectError(
    await api('POST', `/restaurants/${slug.a}/orders/${order.id}/prepare`, cookie.ownerA),
    409,
    'invalid_transition'
  );
  const row = await pool.query('select status from orders where id = $1', [order.id]);
  assert.equal(row.rows[0].status, 'pending');
  const events = await pool.query(
    'select count(*)::int as n from order_events where order_id = $1',
    [order.id]
  );
  assert.equal(events.rows[0].n, 1);
});

test('a terminal order cannot be moved any further', async () => {
  const order = await createOrder(slug.a, productA);
  await api('POST', `/restaurants/${slug.a}/orders/${order.id}/reject`, cookie.ownerA);
  for (const action of ['accept', 'prepare', 'ready', 'complete', 'cancel']) {
    await expectError(
      await api('POST', `/restaurants/${slug.a}/orders/${order.id}/${action}`, cookie.ownerA),
      409,
      'invalid_transition'
    );
  }
  const row = await pool.query('select status from orders where id = $1', [order.id]);
  assert.equal(row.rows[0].status, 'rejected');
});

test('an unknown action is 400', async () => {
  const order = await createOrder(slug.a, productA);
  await expectError(
    await api('POST', `/restaurants/${slug.a}/orders/${order.id}/teleport`, cookie.ownerA),
    400,
    'validation_error'
  );
});

test('kitchen can move an order forward but cannot reject or cancel it', async () => {
  const order = await createOrder(slug.a, productA);
  const accept = await api(
    'POST',
    `/restaurants/${slug.a}/orders/${order.id}/accept`,
    cookie.kitchenA
  );
  assert.equal(accept.status, 200);
  const prepare = await api(
    'POST',
    `/restaurants/${slug.a}/orders/${order.id}/prepare`,
    cookie.kitchenA
  );
  assert.equal(prepare.status, 200);
  await expectError(
    await api('POST', `/restaurants/${slug.a}/orders/${order.id}/cancel`, cookie.kitchenA),
    403,
    'forbidden'
  );
  await expectError(
    await api('POST', `/restaurants/${slug.a}/orders/${order.id}/reject`, cookie.kitchenA),
    403,
    'forbidden'
  );
});

test('only owner and manager may cancel an order', async () => {
  const order = await createOrder(slug.a, productA);
  await expectError(
    await api('POST', `/restaurants/${slug.a}/orders/${order.id}/cancel`, cookie.staffA),
    403,
    'forbidden'
  );
  const res = await api('POST', `/restaurants/${slug.a}/orders/${order.id}/cancel`, cookie.ownerA);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).order.status, 'cancelled');
});

test('a payment is recorded with the method, the actor and a paid event', async () => {
  const order = await createOrder(slug.a, productA);
  const res = await api(
    'POST',
    `/restaurants/${slug.a}/orders/${order.id}/payment`,
    cookie.staffA,
    {
      method: 'cash',
      amount: order.total,
    }
  );
  assert.equal(res.status, 200);
  const { order: body } = await res.json();
  assert.equal(body.paymentStatus, 'paid');
  assert.equal(body.paymentMethod, 'cash');
  assert.ok(body.paidAt);

  const row = await pool.query(
    'select payment_status, payment_method, paid_by_user_id from orders where id = $1',
    [order.id]
  );
  assert.equal(row.rows[0].payment_status, 'paid');
  assert.equal(row.rows[0].payment_method, 'cash');
  assert.ok(row.rows[0].paid_by_user_id);

  const events = await pool.query(
    `select event_type from order_events where order_id = $1 order by id`,
    [order.id]
  );
  assert.deepEqual(
    events.rows.map((e) => e.event_type),
    ['created', 'payment_recorded']
  );
});

test('a payment with a wrong amount is 422 and a wrong method is 400', async () => {
  const order = await createOrder(slug.a, productA);
  await expectError(
    await api('POST', `/restaurants/${slug.a}/orders/${order.id}/payment`, cookie.staffA, {
      method: 'cash',
      amount: '0.001',
    }),
    422,
    'payment_amount_mismatch'
  );
  await expectError(
    await api('POST', `/restaurants/${slug.a}/orders/${order.id}/payment`, cookie.staffA, {
      method: 'bitcoin',
    }),
    400,
    'validation_error'
  );
  const row = await pool.query('select payment_status from orders where id = $1', [order.id]);
  assert.equal(row.rows[0].payment_status, 'unpaid');
});

test('an order cannot be paid twice', async () => {
  const order = await createOrder(slug.a, productA);
  const first = await api(
    'POST',
    `/restaurants/${slug.a}/orders/${order.id}/payment`,
    cookie.staffA,
    {
      method: 'card',
    }
  );
  assert.equal(first.status, 200);
  await expectError(
    await api('POST', `/restaurants/${slug.a}/orders/${order.id}/payment`, cookie.staffA, {
      method: 'card',
    }),
    409,
    'payment_already_recorded'
  );
});

test('a cancelled order cannot be paid', async () => {
  const order = await createOrder(slug.a, productA);
  await api('POST', `/restaurants/${slug.a}/orders/${order.id}/cancel`, cookie.ownerA);
  await expectError(
    await api('POST', `/restaurants/${slug.a}/orders/${order.id}/payment`, cookie.staffA, {
      method: 'cash',
    }),
    409,
    'order_not_payable'
  );
});

test('an owner can void a payment and only an owner or manager can', async () => {
  const order = await createOrder(slug.a, productA);
  await api('POST', `/restaurants/${slug.a}/orders/${order.id}/payment`, cookie.staffA, {
    method: 'cash',
  });
  await expectError(
    await api('POST', `/restaurants/${slug.a}/orders/${order.id}/payment/void`, cookie.staffA),
    403,
    'forbidden'
  );
  const res = await api(
    'POST',
    `/restaurants/${slug.a}/orders/${order.id}/payment/void`,
    cookie.ownerA
  );
  assert.equal(res.status, 200);
  assert.equal((await res.json()).order.paymentStatus, 'voided');
});

test('a non-member of the restaurant gets 404 on every staff order route', async () => {
  const order = await createOrder(slug.a, productA);
  assert.equal((await api('GET', `/restaurants/${slug.a}/orders`, cookie.ownerB)).status, 404);
  assert.equal(
    (await api('GET', `/restaurants/${slug.a}/orders/${order.id}`, cookie.ownerB)).status,
    404
  );
  assert.equal(
    (await api('POST', `/restaurants/${slug.a}/orders/${order.id}/accept`, cookie.ownerB)).status,
    404
  );
});
