import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { hashPassword } from '../src/utils/password.js';

const rand = crypto.randomBytes(4).toString('hex');
const password = 'menu-test-password';
const created = { users: [], restaurants: [] };
const slug = {};
const cookie = {};
let server;
let base;
let passwordHash;

const uniq = (prefix) => `${prefix} ${crypto.randomBytes(3).toString('hex')}`;

async function addUser(label) {
  const r = await pool.query(
    `insert into users (email, password_hash, full_name) values ($1, $2, $3) returning id, email`,
    [`${label}-${rand}@example.com`, passwordHash, `User ${label}`]
  );
  created.users.push(r.rows[0].id);
  return r.rows[0];
}

async function addRestaurant(label) {
  const s = `menu-${label}-${rand}`;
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

async function mkCategory(c, s, extra = {}) {
  const res = await api('POST', `/restaurants/${s}/categories`, c, {
    name: uniq('Drinks'),
    ...extra,
  });
  assert.equal(res.status, 201);
  return (await res.json()).category;
}

async function mkProduct(c, s, categoryId, extra = {}) {
  const res = await api('POST', `/restaurants/${s}/products`, c, {
    name: uniq('Coffee'),
    price: '3.500',
    categoryId,
    ...extra,
  });
  assert.equal(res.status, 201);
  return (await res.json()).product;
}

async function mkTable(c, s, label = uniq('T')) {
  const res = await api('POST', `/restaurants/${s}/tables`, c, { label });
  assert.equal(res.status, 201);
  return (await res.json()).table;
}

before(async () => {
  passwordHash = await hashPassword(password);
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;

  const a = await addRestaurant('a');
  const b = await addRestaurant('b');
  const ownerA = await addUser('menu-owner-a');
  const staffA = await addUser('menu-staff-a');
  const ownerB = await addUser('menu-owner-b');
  await addMember(a, ownerA.id, 'owner');
  await addMember(a, staffA.id, 'staff');
  await addMember(b, ownerB.id, 'owner');

  cookie.ownerA = await login(ownerA);
  cookie.staffA = await login(staffA);
  cookie.ownerB = await login(ownerB);
});

after(async () => {
  const ids = created.restaurants;
  await pool.query('delete from tables where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from products where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from categories where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from restaurant_members where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from restaurants where id = any($1::uuid[])', [ids]);
  await pool.query('delete from users where id = any($1::uuid[])', [created.users]);
  server.close();
  await pool.end();
});

test('unauthenticated requests get 401', async () => {
  for (const p of ['categories', 'products', 'tables']) {
    assert.equal((await api('GET', `/restaurants/${slug.a}/${p}`)).status, 401, p);
  }
});

test('staff can read the menu but cannot change it or see tables', async () => {
  assert.equal((await api('GET', `/restaurants/${slug.a}/categories`, cookie.staffA)).status, 200);
  assert.equal((await api('GET', `/restaurants/${slug.a}/products`, cookie.staffA)).status, 200);
  assert.equal(
    (await api('POST', `/restaurants/${slug.a}/categories`, cookie.staffA, { name: uniq('X') }))
      .status,
    403
  );
  assert.equal((await api('GET', `/restaurants/${slug.a}/tables`, cookie.staffA)).status, 403);
});

test('owner creates a category and products; price stays an exact string', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const exact = await mkProduct(cookie.ownerA, slug.a, cat.id, { price: '12.345' });
  assert.equal(exact.price, '12.345');
  const fromNumber = await mkProduct(cookie.ownerA, slug.a, cat.id, { price: 5 });
  assert.equal(fromNumber.price, '5.000');
  const res = await api(
    'GET',
    `/restaurants/${slug.a}/products?categoryId=${cat.id}`,
    cookie.ownerA
  );
  const { products } = await res.json();
  assert.deepEqual(products.map((p) => p.id).sort(), [exact.id, fromNumber.id].sort());
});

test('invalid product input is rejected with 400', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const bad = [
    { price: '12.3456' },
    { price: '-1' },
    { price: 'abc' },
    { price: 0.1 + 0.2 },
    { name: '' },
    { name: 'x'.repeat(121) },
    { categoryId: 'not-a-uuid' },
    { slug: 'Bad Slug!' },
  ];
  for (const override of bad) {
    const res = await api('POST', `/restaurants/${slug.a}/products`, cookie.ownerA, {
      name: uniq('P'),
      price: '1.000',
      categoryId: cat.id,
      ...override,
    });
    assert.equal(res.status, 400, JSON.stringify(override));
  }
  assert.equal((await api('POST', `/restaurants/${slug.a}/products`, cookie.ownerA)).status, 400);
});

test('a restaurant id in the body is ignored; the tenant comes from the URL', async () => {
  const b = await pool.query('select id from restaurants where slug = $1', [slug.b]);
  const res = await api('POST', `/restaurants/${slug.a}/categories`, cookie.ownerA, {
    name: uniq('Inject'),
    restaurantId: b.rows[0].id,
    restaurant_id: b.rows[0].id,
  });
  assert.equal(res.status, 201);
  const { category } = await res.json();
  const row = await pool.query(
    'select r.slug from categories c join restaurants r on r.id = c.restaurant_id where c.id = $1',
    [category.id]
  );
  assert.equal(row.rows[0].slug, slug.a);
});

test('another restaurant owner gets 404 on every menu and table route of restaurant A', async () => {
  for (const p of ['categories', 'products', 'tables']) {
    assert.equal((await api('GET', `/restaurants/${slug.a}/${p}`, cookie.ownerB)).status, 404, p);
  }
  assert.equal(
    (await api('POST', `/restaurants/${slug.a}/categories`, cookie.ownerB, { name: uniq('Hack') }))
      .status,
    404
  );
  assert.equal(
    (await api('POST', `/restaurants/${slug.a}/tables`, cookie.ownerB, { label: 'H1' })).status,
    404
  );
});

test('a product id from restaurant A cannot be edited or archived through restaurant B', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  const patch = await api('PATCH', `/restaurants/${slug.b}/products/${product.id}`, cookie.ownerB, {
    price: '0.001',
  });
  assert.equal(patch.status, 404);
  const del = await api('DELETE', `/restaurants/${slug.b}/products/${product.id}`, cookie.ownerB);
  assert.equal(del.status, 404);
  const row = await pool.query(
    'select price::text as price, archived_at from products where id = $1',
    [product.id]
  );
  assert.equal(row.rows[0].price, product.price);
  assert.equal(row.rows[0].archived_at, null);
});

test('a product cannot use a category of another restaurant', async () => {
  const foreign = await mkCategory(cookie.ownerB, slug.b);
  const created = await api('POST', `/restaurants/${slug.a}/products`, cookie.ownerA, {
    name: uniq('P'),
    price: '1',
    categoryId: foreign.id,
  });
  assert.equal(created.status, 400);
  const own = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, own.id);
  const moved = await api('PATCH', `/restaurants/${slug.a}/products/${product.id}`, cookie.ownerA, {
    categoryId: foreign.id,
  });
  assert.equal(moved.status, 400);
});

test('duplicate product slug in one restaurant returns 409', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const name = uniq('Dup');
  await mkProduct(cookie.ownerA, slug.a, cat.id, { name });
  const again = await api('POST', `/restaurants/${slug.a}/products`, cookie.ownerA, {
    name,
    price: '1',
    categoryId: cat.id,
  });
  assert.equal(again.status, 409);
});

test('a category with active products cannot be archived until they are archived', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/categories/${cat.id}`, cookie.ownerA)).status,
    409
  );
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/products/${product.id}`, cookie.ownerA)).status,
    204
  );
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/categories/${cat.id}`, cookie.ownerA)).status,
    204
  );
  const list = await (await api('GET', `/restaurants/${slug.a}/categories`, cookie.ownerA)).json();
  assert.equal(
    list.categories.some((c) => c.id === cat.id),
    false
  );
});

test('owner can archive then permanently delete a product', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/products/${product.id}`, cookie.ownerA)).status,
    204
  );
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/products/${product.id}/permanent`, cookie.ownerA))
      .status,
    204
  );
  const row = await pool.query('select 1 from products where id = $1', [product.id]);
  assert.equal(row.rowCount, 0);
});

test('permanent delete is refused for a product that is not archived', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/products/${product.id}/permanent`, cookie.ownerA))
      .status,
    404
  );
  const row = await pool.query('select archived_at from products where id = $1', [product.id]);
  assert.equal(row.rows[0].archived_at, null);
});

test('staff cannot permanently delete a product', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  await api('DELETE', `/restaurants/${slug.a}/products/${product.id}`, cookie.ownerA);
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/products/${product.id}/permanent`, cookie.staffA))
      .status,
    403
  );
});

test('owner can permanently delete an empty archived category', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/categories/${cat.id}`, cookie.ownerA)).status,
    204
  );
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/categories/${cat.id}/permanent`, cookie.ownerA))
      .status,
    204
  );
  const row = await pool.query('select 1 from categories where id = $1', [cat.id]);
  assert.equal(row.rowCount, 0);
});

test('archived category that still holds products cannot be permanently deleted', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  await api('DELETE', `/restaurants/${slug.a}/products/${product.id}`, cookie.ownerA);
  await api('DELETE', `/restaurants/${slug.a}/categories/${cat.id}`, cookie.ownerA);
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/categories/${cat.id}/permanent`, cookie.ownerA))
      .status,
    409
  );
});

test('owner creates a table with a long random token and a QR link, and can rotate it', async () => {
  const table = await mkTable(cookie.ownerA, slug.a);
  assert.ok(table.token.length >= 32);
  assert.ok(table.link.includes(`/r/${slug.a}?table=${table.token}`));
  const rot = await api(
    'POST',
    `/restaurants/${slug.a}/tables/${table.id}/rotate-token`,
    cookie.ownerA
  );
  assert.equal(rot.status, 200);
  const rotated = (await rot.json()).table;
  assert.notEqual(rotated.token, table.token);
  assert.ok(rotated.tokenRotatedAt);
  const old = await pool.query('select 1 from tables where token = $1', [table.token]);
  assert.equal(old.rowCount, 0);
});

test('active table labels are unique; an archived label can be reused', async () => {
  const label = uniq('T');
  const first = await mkTable(cookie.ownerA, slug.a, label);
  assert.equal(
    (await api('POST', `/restaurants/${slug.a}/tables`, cookie.ownerA, { label })).status,
    409
  );
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/tables/${first.id}`, cookie.ownerA)).status,
    204
  );
  assert.equal(
    (await api('POST', `/restaurants/${slug.a}/tables`, cookie.ownerA, { label })).status,
    201
  );
});

test('a table of restaurant A cannot be rotated or archived through restaurant B', async () => {
  const table = await mkTable(cookie.ownerA, slug.a);
  const rot = await api(
    'POST',
    `/restaurants/${slug.b}/tables/${table.id}/rotate-token`,
    cookie.ownerB
  );
  assert.equal(rot.status, 404);
  const del = await api('DELETE', `/restaurants/${slug.b}/tables/${table.id}`, cookie.ownerB);
  assert.equal(del.status, 404);
  const row = await pool.query('select token, archived_at from tables where id = $1', [table.id]);
  assert.equal(row.rows[0].token, table.token);
  assert.equal(row.rows[0].archived_at, null);
});
