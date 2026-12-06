import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { hashPassword } from '../src/utils/password.js';

const rand = crypto.randomBytes(4).toString('hex');
const password = 'settings-test-password';
const created = { users: [], restaurants: [] };
const slug = {};
const cookie = {};
let server;
let base;
let passwordHash;

async function addUser(label) {
  const r = await pool.query(
    `insert into users (email, password_hash, full_name) values ($1, $2, $3) returning id, email`,
    [`${label}-${rand}@example.com`, passwordHash, `User ${label}`]
  );
  created.users.push(r.rows[0].id);
  return r.rows[0];
}

async function addRestaurant(label) {
  const s = `settings-${label}-${rand}`;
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

before(async () => {
  passwordHash = await hashPassword(password);
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;

  const a = await addRestaurant('a');
  const b = await addRestaurant('b');
  const ownerA = await addUser('owner-a');
  const staffA = await addUser('staff-a');
  const ownerB = await addUser('owner-b');

  await addMember(a, ownerA.id, 'owner');
  await addMember(a, staffA.id, 'staff');
  await addMember(b, ownerB.id, 'owner');

  cookie.ownerA = await login(ownerA);
  cookie.staffA = await login(staffA);
  cookie.ownerB = await login(ownerB);
});

after(async () => {
  const ids = created.restaurants;
  // Child rows first: the foreign keys restrict the deletes.
  // order_events is append-only, so its trigger must be off for the cleanup.
  await pool.query('alter table order_events disable trigger order_events_append_only');
  await pool.query('delete from team_invitations where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from order_events where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('alter table order_events enable trigger order_events_append_only');
  await pool.query('delete from order_item_options where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from order_items where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from idempotency_keys where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from orders where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from restaurant_counters where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from product_options where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from product_option_groups where restaurant_id = any($1::uuid[])', [
    ids,
  ]);
  await pool.query('delete from products where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from categories where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from tables where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from restaurant_members where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from restaurant_settings where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from restaurants where id = any($1::uuid[])', [ids]);
  await pool.query('delete from users where id = any($1::uuid[])', [created.users]);
  server.close();
  await pool.end();
});

test('a new restaurant starts with the default settings', async () => {
  const res = await api('GET', `/restaurants/${slug.a}/settings`, cookie.ownerA);
  assert.equal(res.status, 200);
  const { restaurant, settings } = await res.json();
  assert.equal(restaurant.name, 'Restaurant a');
  assert.equal(settings.currency, 'TND');
  assert.equal(settings.timezone, 'Africa/Tunis');
  assert.equal(settings.locale, 'fr');
  assert.equal(settings.theme, 'classic');
  assert.equal(settings.dineInEnabled, true);
  assert.equal(settings.takeawayEnabled, true);
  assert.equal(settings.acceptingOrders, true);
  assert.equal(settings.serviceChargeRate, '0.0000');
  assert.equal(settings.taxRate, '0.0000');
});

test('every team member can read the settings', async () => {
  const res = await api('GET', `/restaurants/${slug.a}/settings`, cookie.staffA);
  assert.equal(res.status, 200);
});

test('an owner can update the settings', async () => {
  const res = await api('PATCH', `/restaurants/${slug.a}/settings`, cookie.ownerA, {
    currency: 'EUR',
    timezone: 'Europe/Paris',
    locale: 'en',
    theme: 'sage',
    acceptingOrders: false,
    serviceChargeRate: '0.1000',
    taxRate: '0.07',
  });
  assert.equal(res.status, 200);
  const { settings } = await res.json();
  assert.equal(settings.currency, 'EUR');
  assert.equal(settings.timezone, 'Europe/Paris');
  assert.equal(settings.locale, 'en');
  assert.equal(settings.theme, 'sage');
  assert.equal(settings.acceptingOrders, false);
  assert.equal(settings.serviceChargeRate, '0.1000');
  assert.equal(settings.taxRate, '0.0700');

  const { restaurants } = await (await api('GET', '/restaurants', cookie.ownerA)).json();
  assert.equal(restaurants.find((restaurant) => restaurant.slug === slug.a).theme, 'sage');
});

test('a partial update leaves the other fields alone', async () => {
  const res = await api('PATCH', `/restaurants/${slug.a}/settings`, cookie.ownerA, {
    takeawayEnabled: false,
  });
  assert.equal(res.status, 200);
  const { settings } = await res.json();
  assert.equal(settings.takeawayEnabled, false);
  assert.equal(settings.currency, 'EUR');
  assert.equal(settings.taxRate, '0.0700');
});

test('a staff member cannot change the settings', async () => {
  await expectError(
    await api('PATCH', `/restaurants/${slug.a}/settings`, cookie.staffA, { currency: 'USD' }),
    403,
    'forbidden'
  );
  const row = await pool.query(
    `select currency from restaurant_settings
      where restaurant_id = (select id from restaurants where slug = $1)`,
    [slug.a]
  );
  assert.equal(row.rows[0].currency, 'EUR');
});

test('another tenant gets 404 on the settings', async () => {
  const res = await api('GET', `/restaurants/${slug.a}/settings`, cookie.ownerB);
  assert.equal(res.status, 404);
  const patch = await api('PATCH', `/restaurants/${slug.a}/settings`, cookie.ownerB, {
    currency: 'USD',
  });
  assert.equal(patch.status, 404);
});

test('invalid settings are rejected with 400', async () => {
  const cases = [
    { currency: 'tnd' },
    { currency: 'EURO' },
    { locale: 'de' },
    { theme: 'neon' },
    { timezone: 'Not A Timezone' },
    { taxRate: '1.5' },
    { serviceChargeRate: 'abc' },
    { acceptingOrders: 'yes' },
  ];
  for (const body of cases) {
    const res = await api('PATCH', `/restaurants/${slug.a}/settings`, cookie.ownerA, body);
    assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(body)}`);
    assert.equal((await res.json()).error.code, 'validation_error');
  }
});

test('an empty patch is rejected', async () => {
  await expectError(
    await api('PATCH', `/restaurants/${slug.a}/settings`, cookie.ownerA, {}),
    400,
    'validation_error'
  );
});

test('the settings really drive the public order behaviour', async () => {
  // acceptingOrders was set to false above, so a new order must be refused.
  const cat = await pool.query(
    `insert into categories (restaurant_id, slug, name)
     values ((select id from restaurants where slug = $1), $2, 'C') returning id`,
    [slug.a, `c-${crypto.randomBytes(4).toString('hex')}`]
  );
  const prod = await pool.query(
    `insert into products (restaurant_id, category_id, slug, name, price)
     values ((select id from restaurants where slug = $1), $2, $3, 'Tea', '3.000') returning id`,
    [slug.a, cat.rows[0].id, `p-${crypto.randomBytes(4).toString('hex')}`]
  );
  const tableToken = crypto.randomBytes(32).toString('base64url');

  const res = await fetch(`${base}/api/v1/public/restaurants/${slug.a}/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': `k-${rand}` },
    body: JSON.stringify({
      orderType: 'dine_in',
      tableToken,
      customerName: 'Ali',
      items: [{ productId: prod.rows[0].id, quantity: 1, optionIds: [] }],
    }),
  });
  assert.equal(res.status, 422);
  assert.equal((await res.json()).error.code, 'ordering_closed');
});
