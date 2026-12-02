import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { hashPassword } from '../src/utils/password.js';

const rand = crypto.randomBytes(4).toString('hex');
const password = 'stream-test-password';
const slug = { a: `str-a-${rand}`, b: `str-b-${rand}` };
const cookie = {};
let server;
let base;
let productId;
let tableToken;

async function addUser(label, rid, role) {
  const u = (
    await pool.query(
      `insert into users (email, password_hash, full_name) values ($1, $2, $3) returning email, id`,
      [`${label}-${rand}@example.com`, await hashPassword(password), label]
    )
  ).rows[0];
  await pool.query(
    `insert into restaurant_members (restaurant_id, user_id, role) values ($1, $2, $3)`,
    [rid, u.id, role]
  );
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: u.email, password }),
  });
  assert.equal(res.status, 200);
  return res.headers.getSetCookie()[0].split(';')[0];
}

before(async () => {
  server = createApp({ streamHeartbeatMs: 50 }).listen(0);
  base = `http://localhost:${server.address().port}`;
  const rid = {};
  for (const k of ['a', 'b']) {
    rid[k] = (
      await pool.query(
        `insert into restaurants (slug, name, status) values ($1, $2, 'active') returning id`,
        [slug[k], k]
      )
    ).rows[0].id;
  }
  const cat = (
    await pool.query(
      `insert into categories (restaurant_id, slug, name) values ($1, 'c', 'C') returning id`,
      [rid.a]
    )
  ).rows[0].id;
  tableToken = crypto.randomBytes(32).toString('base64url');
  await pool.query(`insert into tables (restaurant_id, label, token) values ($1, 'T1', $2)`, [
    rid.a,
    tableToken,
  ]);
  productId = (
    await pool.query(
      `insert into products (restaurant_id, category_id, slug, name, price) values ($1, $2, 'p', 'P', '2.000') returning id`,
      [rid.a, cat]
    )
  ).rows[0].id;
  cookie.kitchenA = await addUser('kitchen-a', rid.a, 'kitchen');
  cookie.ownerB = await addUser('owner-b', rid.b, 'owner');
});

after(async () => {
  server.closeAllConnections();
  server.close();
  await pool.end();
});

const open = (s, c) => {
  const ctl = new AbortController();
  return fetch(`${base}/api/v1/restaurants/${s}/orders/stream`, {
    headers: c ? { cookie: c } : {},
    signal: ctl.signal,
  }).then((res) => ({ res, ctl }));
};
const placeOrder = (key = crypto.randomUUID()) =>
  fetch(`${base}/api/v1/public/restaurants/${slug.a}/orders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': key },
    body: JSON.stringify({
      orderType: 'dine_in',
      tableToken,
      customerName: 'Sami',
      items: [{ productId, quantity: 1 }],
    }),
  });
const nextEvent = async (reader) => {
  let text = '';
  while (!text.includes('data: ')) {
    const { value, done } = await reader.read();
    if (done) return 'closed';
    text += new TextDecoder().decode(value);
  }
  return 'event';
};

test('the stream needs a login and belongs to the venue team only', async () => {
  assert.equal((await open(slug.a)).res.status, 401);
  assert.equal((await open(slug.a, cookie.ownerB)).res.status, 404);
});

test('a team member receives new orders live, and the stream is not shadowed by /orders/:id', async () => {
  const { res, ctl } = await open(slug.a, cookie.kitchenA);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let text = '';
  const read = async (needle) => {
    while (!text.includes(needle)) {
      const { value, done } = await Promise.race([
        reader.read(),
        new Promise((_, rej) =>
          setTimeout(() => rej(new Error(`timeout waiting for ${needle}`)), 5000)
        ),
      ]);
      if (done) break;
      text += dec.decode(value);
    }
  };
  await read(': connected');
  await read(': keep-alive');
  assert.equal((await placeOrder()).status, 201);
  await read('order_created');
  ctl.abort();
  const payload = JSON.parse(text.split('data: ')[1].split('\n')[0]);
  assert.equal(payload.type, 'order_created');
  assert.equal(payload.order.status, 'pending');
  assert.equal(JSON.stringify(payload).includes('restaurant_id'), false);
});

test('a team of another venue never receives these events', async () => {
  const { res, ctl } = await open(slug.b, cookie.ownerB);
  assert.equal(res.status, 200);
  const reader = res.body.getReader();
  await reader.read();
  await placeOrder();
  const got = await Promise.race([
    nextEvent(reader),
    new Promise((r) => setTimeout(() => r('quiet'), 700)),
  ]);
  ctl.abort();
  assert.equal(got, 'quiet');
});

test('a retried submission does not notify the staff a second time', async () => {
  const { res, ctl } = await open(slug.a, cookie.kitchenA);
  const reader = res.body.getReader();
  await reader.read();
  const key = crypto.randomUUID();
  assert.equal((await placeOrder(key)).status, 201);
  await reader.read();
  assert.equal((await placeOrder(key)).status, 200);
  const got = await Promise.race([
    nextEvent(reader),
    new Promise((r) => setTimeout(() => r('quiet'), 700)),
  ]);
  ctl.abort();
  assert.equal(got, 'quiet');
});
