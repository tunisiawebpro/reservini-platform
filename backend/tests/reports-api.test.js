import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { hashPassword } from '../src/utils/password.js';

const rand = crypto.randomBytes(4).toString('hex');
const password = 'reports-test-password';
const slug = { a: `rep-a-${rand}`, b: `rep-b-${rand}` };
const rid = {};
const cookie = {};
let server;
let base;
let staffId;
let tableId;
const tok = () => crypto.randomBytes(32).toString('base64url');

async function addUser(label) {
  const r = await pool.query(
    `insert into users (email, password_hash, full_name) values ($1, $2, $3) returning id, email`,
    [`${label}-${rand}@example.com`, await hashPassword(password), `User ${label}`]
  );
  return r.rows[0];
}

async function login(user) {
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: user.email, password }),
  });
  assert.equal(res.status, 200);
  return res.headers.getSetCookie()[0].split(';')[0];
}

const report = (s, c, query = '') =>
  fetch(`${base}/api/v1/restaurants/${s}/reports/summary${query}`, {
    headers: c ? { cookie: c } : {},
  });

let orderNo = 0;
async function order(over) {
  const o = {
    type: 'takeaway',
    status: 'completed',
    paid: false,
    total: '10.000',
    at: '2026-03-10 12:30:00+01',
    ...over,
  };
  orderNo += 1;
  const r = await pool.query(
    `insert into orders (restaurant_id, order_number, public_token, order_type, table_id, table_label,
        status, payment_status, paid_at, paid_by_user_id, customer_name, customer_phone,
        subtotal, total, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Secret Customer', '+216 99 888 777', $11, $11, $12)
     returning id`,
    [
      rid.a,
      orderNo,
      tok(),
      o.type,
      o.type === 'dine_in' ? tableId : null,
      o.type === 'dine_in' ? 'T1' : null,
      o.status,
      o.paid ? 'paid' : 'unpaid',
      o.paid ? o.at : null,
      o.paid ? staffId : null,
      o.total,
      o.at,
    ]
  );
  return r.rows[0].id;
}

async function item(orderId, productId, name, unit, qty) {
  const line = (Number(unit) * qty).toFixed(3);
  await pool.query(
    `insert into order_items (restaurant_id, order_id, product_id, product_name, unit_price, quantity, line_total)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [rid.a, orderId, productId, name, unit, qty, line]
  );
}

const event = (orderId, type, at) =>
  pool.query(
    `insert into order_events (restaurant_id, order_id, event_type, created_at) values ($1, $2, $3, $4)`,
    [rid.a, orderId, type, at]
  );

before(async () => {
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;
  for (const k of ['a', 'b']) {
    rid[k] = (
      await pool.query(
        `insert into restaurants (slug, name, status) values ($1, $2, 'active') returning id`,
        [slug[k], `Venue ${k}`]
      )
    ).rows[0].id;
  }
  const owner = await addUser('owner-a');
  const staff = await addUser('staff-a');
  const ownerB = await addUser('owner-b');
  staffId = staff.id;
  for (const [k, u, role] of [
    ['a', owner, 'owner'],
    ['a', staff, 'staff'],
    ['b', ownerB, 'owner'],
  ]) {
    await pool.query(
      `insert into restaurant_members (restaurant_id, user_id, role) values ($1, $2, $3)`,
      [rid[k], u.id, role]
    );
  }
  cookie.owner = await login(owner);
  cookie.staff = await login(staff);
  cookie.ownerB = await login(ownerB);

  tableId = (
    await pool.query(
      `insert into tables (restaurant_id, label, token) values ($1, 'T1', $2) returning id`,
      [rid.a, tok()]
    )
  ).rows[0].id;
  const cat = (
    await pool.query(
      `insert into categories (restaurant_id, slug, name) values ($1, 'c', 'C') returning id`,
      [rid.a]
    )
  ).rows[0].id;
  const prod = {};
  for (const [n, price] of [
    ['Coffee', '5.000'],
    ['Cake', '5.000'],
    ['Tea', '3.000'],
  ]) {
    prod[n] = (
      await pool.query(
        `insert into products (restaurant_id, category_id, slug, name, price) values ($1, $2, $3, $4, $5) returning id`,
        [rid.a, cat, n.toLowerCase(), n, price]
      )
    ).rows[0].id;
  }

  const o1 = await order({ total: '10.000', paid: true, at: '2026-03-10 12:30:00+01' });
  await item(o1, prod.Coffee, 'Coffee', '5.000', 2);
  await event(o1, 'accepted', '2026-03-10 12:31:00+01');
  await event(o1, 'ready', '2026-03-10 12:41:00+01');

  const o2 = await order({
    type: 'dine_in',
    status: 'rejected',
    total: '4.000',
    at: '2026-03-11 09:00:00+01',
  });
  await item(o2, prod.Coffee, 'Coffee', '4.000', 1);

  const o3 = await order({ status: 'cancelled', total: '25.000', at: '2026-03-11 19:10:00+01' });
  await item(o3, prod.Cake, 'Cake', '5.000', 5);
  await event(o3, 'accepted', '2026-03-11 19:11:00+01');

  const o4 = await order({ total: '20.000', paid: true, at: '2026-03-11 12:05:00+01' });
  await item(o4, prod.Coffee, 'Coffee', '5.000', 3);
  await item(o4, prod.Cake, 'Cake', '5.000', 1);
  await event(o4, 'accepted', '2026-03-11 12:06:00+01');
  await event(o4, 'ready', '2026-03-11 12:10:00+01');

  const o5 = await order({ status: 'pending', total: '3.000', at: '2026-03-12 00:30:00+01' });
  await item(o5, prod.Tea, 'Tea', '3.000', 1);

  await order({ total: '99.000', paid: true, at: '2026-03-20 12:00:00+01' });
});

after(async () => {
  server.close();
  await pool.end();
});

test('summary computes exact figures from real orders', async () => {
  const res = await report(slug.a, cookie.owner, '?from=2026-03-10&to=2026-03-12');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const { summary: s } = await res.json();
  assert.deepEqual(s.range, { from: '2026-03-10', to: '2026-03-12', timezone: 'Africa/Tunis' });
  assert.deepEqual(s.orders, {
    total: 5,
    completed: 2,
    rejected: 1,
    cancelled: 1,
    open: 1,
    dineIn: 1,
    takeaway: 4,
  });
  assert.deepEqual(s.rates, { rejection: 0.2, cancellation: 0.2, completion: 0.4 });
  assert.deepEqual(s.money, {
    paidRevenue: '30.000',
    completedSales: '30.000',
    averageOrderValue: '15.000',
  });
  assert.deepEqual(s.byDay, [
    { day: '2026-03-10', orders: 1, completedSales: '10.000' },
    { day: '2026-03-11', orders: 3, completedSales: '20.000' },
    { day: '2026-03-12', orders: 1, completedSales: '0.000' },
  ]);
  assert.deepEqual(s.byHour, [
    { hour: 0, orders: 1 },
    { hour: 9, orders: 1 },
    { hour: 12, orders: 2 },
    { hour: 19, orders: 1 },
  ]);
  assert.deepEqual(
    s.topProducts.map((p) => [p.name, p.quantity, p.sales]),
    [
      ['Coffee', 5, '25.000'],
      ['Cake', 1, '5.000'],
      ['Tea', 1, '3.000'],
    ]
  );
  assert.deepEqual(s.preparationTime, { samples: 2, averageSeconds: 420 });
});

test('a narrower range only counts its own days, using the venue timezone', async () => {
  const res = await report(slug.a, cookie.owner, '?from=2026-03-12&to=2026-03-12');
  const { summary: s } = await res.json();
  assert.equal(s.orders.total, 1);
  assert.equal(s.orders.open, 1);
  assert.equal(s.money.completedSales, '0.000');
  assert.equal(s.money.averageOrderValue, '0.000');
});

test('an empty venue returns zeros and null rates, never invented numbers', async () => {
  const res = await report(slug.b, cookie.ownerB, '?from=2026-03-10&to=2026-03-12');
  const { summary: s } = await res.json();
  assert.equal(s.orders.total, 0);
  assert.deepEqual(s.rates, { rejection: null, cancellation: null, completion: null });
  assert.equal(s.money.paidRevenue, '0.000');
  assert.deepEqual(s.topProducts, []);
  assert.deepEqual(s.preparationTime, { samples: 0, averageSeconds: null });
});

test('the default range works without parameters', async () => {
  const res = await report(slug.a, cookie.owner);
  assert.equal(res.status, 200);
  const { summary: s } = await res.json();
  assert.match(s.range.from, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((Date.parse(s.range.to) - Date.parse(s.range.from)) / 86400000, 29);
});

test('invalid ranges are rejected with 400', async () => {
  for (const q of [
    '?from=yesterday',
    '?to=2026-13-01',
    '?from=2026-02-30&to=2026-03-01',
    '?from=2026-03-12&to=2026-03-10',
    '?from=2024-01-01&to=2026-01-01',
    '?from=2026-03-1&to=2026-03-2',
  ]) {
    assert.equal((await report(slug.a, cookie.owner, q)).status, 400, q);
  }
});

test('only owners and managers of the venue can read reports', async () => {
  assert.equal((await report(slug.a, null)).status, 401);
  assert.equal((await report(slug.a, cookie.staff)).status, 403);
  assert.equal((await report(slug.a, cookie.ownerB)).status, 404);
  assert.equal((await report(`nope-${rand}`, cookie.owner)).status, 404);
});

test('reports contain no customer data or internal venue ids', async () => {
  const text = await (await report(slug.a, cookie.owner, '?from=2026-03-10&to=2026-03-12')).text();
  for (const secret of ['Secret Customer', '+216 99 888 777', rid.a, 'public_token']) {
    assert.equal(text.includes(secret), false, secret);
  }
});
