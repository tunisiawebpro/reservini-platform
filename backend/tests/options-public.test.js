import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { hashPassword } from '../src/utils/password.js';

const rand = crypto.randomBytes(4).toString('hex');
const password = 'options-test-password';
const created = { users: [], restaurants: [] };
const slug = {};
const rid = {};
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

async function addRestaurant(label, status = 'active') {
  const s = `opt-${label}-${rand}`;
  const r = await pool.query(
    `insert into restaurants (slug, name, status) values ($1, $2, $3) returning id`,
    [s, `Restaurant ${label}`, status]
  );
  created.restaurants.push(r.rows[0].id);
  slug[label] = s;
  rid[label] = r.rows[0].id;
  return r.rows[0].id;
}

const addMember = (restaurantId, userId, role) =>
  pool.query(`insert into restaurant_members (restaurant_id, user_id, role) values ($1, $2, $3)`, [
    restaurantId,
    userId,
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

const pub = (path) => fetch(`${base}/api/v1/public${path}`);

async function mkCategory(c, s) {
  const res = await api('POST', `/restaurants/${s}/categories`, c, { name: uniq('Drinks') });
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

async function mkGroup(c, s, productId, extra = {}) {
  const res = await api('POST', `/restaurants/${s}/products/${productId}/option-groups`, c, {
    name: uniq('Size'),
    ...extra,
  });
  assert.equal(res.status, 201);
  return (await res.json()).group;
}

async function mkOption(c, s, groupId, extra = {}) {
  const res = await api('POST', `/restaurants/${s}/option-groups/${groupId}/options`, c, {
    name: uniq('Large'),
    ...extra,
  });
  assert.equal(res.status, 201);
  return (await res.json()).option;
}

async function mkTable(c, s) {
  const res = await api('POST', `/restaurants/${s}/tables`, c, { label: uniq('T') });
  assert.equal(res.status, 201);
  return (await res.json()).table;
}

before(async () => {
  passwordHash = await hashPassword(password);
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;

  const a = await addRestaurant('a');
  const b = await addRestaurant('b');
  await addRestaurant('c', 'onboarding');
  await addRestaurant('d', 'suspended');

  const ownerA = await addUser('opt-owner-a');
  const staffA = await addUser('opt-staff-a');
  const ownerB = await addUser('opt-owner-b');
  await addMember(a, ownerA.id, 'owner');
  await addMember(a, staffA.id, 'staff');
  await addMember(b, ownerB.id, 'owner');

  cookie.ownerA = await login(ownerA);
  cookie.staffA = await login(staffA);
  cookie.ownerB = await login(ownerB);
});

after(async () => {
  const ids = created.restaurants;
  for (const table of [
    'product_options',
    'product_option_groups',
    'tables',
    'products',
    'categories',
    'restaurant_members',
  ]) {
    await pool.query(`delete from ${table} where restaurant_id = any($1::uuid[])`, [ids]);
  }
  await pool.query('delete from restaurants where id = any($1::uuid[])', [ids]);
  await pool.query('delete from users where id = any($1::uuid[])', [created.users]);
  server.close();
  await pool.end();
});

test('staff can read option groups but cannot create groups or options', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  const group = await mkGroup(cookie.ownerA, slug.a, product.id);
  const read = await api(
    'GET',
    `/restaurants/${slug.a}/products/${product.id}/option-groups`,
    cookie.staffA
  );
  assert.equal(read.status, 200);
  const denyGroup = await api(
    'POST',
    `/restaurants/${slug.a}/products/${product.id}/option-groups`,
    cookie.staffA,
    { name: 'X' }
  );
  assert.equal(denyGroup.status, 403);
  const denyOption = await api(
    'POST',
    `/restaurants/${slug.a}/option-groups/${group.id}/options`,
    cookie.staffA,
    { name: 'X' }
  );
  assert.equal(denyOption.status, 403);
});

test('owner builds a group with options and prices stay exact strings', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  const group = await mkGroup(cookie.ownerA, slug.a, product.id, {
    name: 'Size',
    minSelect: 1,
    maxSelect: 1,
  });
  const o1 = await mkOption(cookie.ownerA, slug.a, group.id, { priceDelta: '1.250' });
  const o2 = await mkOption(cookie.ownerA, slug.a, group.id, { priceDelta: 2 });
  const o3 = await mkOption(cookie.ownerA, slug.a, group.id);
  assert.equal(o1.priceDelta, '1.250');
  assert.equal(o2.priceDelta, '2.000');
  assert.equal(o3.priceDelta, '0.000');
  const res = await api(
    'GET',
    `/restaurants/${slug.a}/products/${product.id}/option-groups`,
    cookie.ownerA
  );
  const { groups } = await res.json();
  assert.equal(groups.length, 1);
  assert.equal(groups[0].options.length, 3);
});

test('invalid group and option input is rejected with 400', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  const group = await mkGroup(cookie.ownerA, slug.a, product.id);
  const badGroups = [
    { minSelect: 3, maxSelect: 2 },
    { minSelect: -1 },
    { maxSelect: 0 },
    { name: '' },
    { minSelect: 1.5 },
  ];
  for (const override of badGroups) {
    const res = await api(
      'POST',
      `/restaurants/${slug.a}/products/${product.id}/option-groups`,
      cookie.ownerA,
      {
        name: uniq('G'),
        ...override,
      }
    );
    assert.equal(res.status, 400, JSON.stringify(override));
  }
  const badOptions = [
    { priceDelta: '-1' },
    { priceDelta: '1.2345' },
    { priceDelta: 'abc' },
    { name: '' },
  ];
  for (const override of badOptions) {
    const res = await api(
      'POST',
      `/restaurants/${slug.a}/option-groups/${group.id}/options`,
      cookie.ownerA,
      {
        name: uniq('O'),
        ...override,
      }
    );
    assert.equal(res.status, 400, JSON.stringify(override));
  }
  const tooHigh = await api(
    'PATCH',
    `/restaurants/${slug.a}/option-groups/${group.id}`,
    cookie.ownerA,
    { minSelect: 5 }
  );
  assert.equal(tooHigh.status, 400);
});

test('another restaurant owner gets 404 everywhere and nothing changes', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  const group = await mkGroup(cookie.ownerA, slug.a, product.id);
  const option = await mkOption(cookie.ownerA, slug.a, group.id, { priceDelta: '1.000' });

  const attempts = [
    ['GET', `/restaurants/${slug.b}/products/${product.id}/option-groups`, undefined],
    ['GET', `/restaurants/${slug.a}/products/${product.id}/option-groups`, undefined],
    ['POST', `/restaurants/${slug.b}/products/${product.id}/option-groups`, { name: 'Hack' }],
    ['POST', `/restaurants/${slug.b}/option-groups/${group.id}/options`, { name: 'Hack' }],
    ['PATCH', `/restaurants/${slug.b}/option-groups/${group.id}`, { name: 'Hacked' }],
    ['PATCH', `/restaurants/${slug.b}/options/${option.id}`, { priceDelta: '0.001' }],
    ['DELETE', `/restaurants/${slug.b}/option-groups/${group.id}`, undefined],
    ['DELETE', `/restaurants/${slug.b}/options/${option.id}`, undefined],
  ];
  for (const [method, path, body] of attempts) {
    const res = await api(method, path, cookie.ownerB, body);
    assert.equal(res.status, 404, `${method} ${path}`);
  }
  const g = await pool.query('select name from product_option_groups where id = $1', [group.id]);
  assert.equal(g.rows[0].name, group.name);
  const o = await pool.query('select price_delta::text as p from product_options where id = $1', [
    option.id,
  ]);
  assert.equal(o.rows[0].p, '1.000');
});

test('a group cannot be added to an archived product', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/products/${product.id}`, cookie.ownerA)).status,
    204
  );
  const res = await api(
    'POST',
    `/restaurants/${slug.a}/products/${product.id}/option-groups`,
    cookie.ownerA,
    { name: 'Late' }
  );
  assert.equal(res.status, 404);
});

test('deleting a group removes its options in one transaction', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  const group = await mkGroup(cookie.ownerA, slug.a, product.id);
  await mkOption(cookie.ownerA, slug.a, group.id);
  await mkOption(cookie.ownerA, slug.a, group.id);
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/option-groups/${group.id}`, cookie.ownerA)).status,
    204
  );
  const left = await pool.query('select 1 from product_options where group_id = $1', [group.id]);
  assert.equal(left.rowCount, 0);
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/option-groups/${group.id}`, cookie.ownerA)).status,
    404
  );
});

test('deleting one option keeps the group', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  const group = await mkGroup(cookie.ownerA, slug.a, product.id);
  const option = await mkOption(cookie.ownerA, slug.a, group.id);
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/options/${option.id}`, cookie.ownerA)).status,
    204
  );
  const g = await pool.query('select 1 from product_option_groups where id = $1', [group.id]);
  assert.equal(g.rowCount, 1);
});

test('public menu needs no login and shows the full structure', async () => {
  const cat = await mkCategory(cookie.ownerA, slug.a);
  const product = await mkProduct(cookie.ownerA, slug.a, cat.id);
  const hidden = await mkProduct(cookie.ownerA, slug.a, cat.id);
  const group = await mkGroup(cookie.ownerA, slug.a, product.id, { name: 'Size' });
  await mkOption(cookie.ownerA, slug.a, group.id, { name: 'Large', priceDelta: '1.250' });
  const off = await api('PATCH', `/restaurants/${slug.a}/products/${hidden.id}`, cookie.ownerA, {
    available: false,
  });
  assert.equal(off.status, 200);

  const res = await pub(`/restaurants/${slug.a}/menu`);
  assert.equal(res.status, 200);
  const { restaurant, categories } = await res.json();
  assert.equal(restaurant.slug, slug.a);
  const c = categories.find((x) => x.id === cat.id);
  const p = c.products.find((x) => x.id === product.id);
  assert.equal(p.price, '3.500');
  assert.equal(p.optionGroups[0].name, 'Size');
  assert.equal(p.optionGroups[0].options[0].priceDelta, '1.250');
  assert.equal(c.products.find((x) => x.id === hidden.id).available, false);
});

test('public menu hides archived items, other restaurants and internal ids', async () => {
  const emptyCat = await mkCategory(cookie.ownerA, slug.a);
  const archived = await mkProduct(cookie.ownerA, slug.a, emptyCat.id);
  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/products/${archived.id}`, cookie.ownerA)).status,
    204
  );
  const catB = await mkCategory(cookie.ownerB, slug.b);
  const productB = await mkProduct(cookie.ownerB, slug.b, catB.id);

  const res = await pub(`/restaurants/${slug.a}/menu`);
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.equal(text.includes(archived.name), false);
  assert.equal(text.includes(emptyCat.name), false);
  assert.equal(text.includes(productB.name), false);
  assert.equal(text.includes(rid.a), false);
  assert.equal(text.includes('restaurant_id'), false);
});

test('public menu is 404 for unknown, onboarding and suspended restaurants with identical bodies', async () => {
  const unknown = await pub(`/restaurants/does-not-exist-${rand}/menu`);
  const onboarding = await pub(`/restaurants/${slug.c}/menu`);
  const suspended = await pub(`/restaurants/${slug.d}/menu`);
  assert.equal(unknown.status, 404);
  assert.equal(onboarding.status, 404);
  assert.equal(suspended.status, 404);
  const body = await unknown.json();
  assert.deepEqual(await onboarding.json(), body);
  assert.deepEqual(await suspended.json(), body);
});

test('public table lookup validates the token and leaks nothing else', async () => {
  const tableA = await mkTable(cookie.ownerA, slug.a);
  const tableB = await mkTable(cookie.ownerB, slug.b);

  const ok = await pub(`/restaurants/${slug.a}/tables/${tableA.token}`);
  assert.equal(ok.status, 200);
  const text = await ok.text();
  assert.equal(JSON.parse(text).table.label, tableA.label);
  assert.equal(text.includes(tableA.token), false);
  assert.equal(text.includes(tableA.id), false);

  const wrong = crypto.randomBytes(32).toString('base64url');
  assert.equal((await pub(`/restaurants/${slug.a}/tables/${wrong}`)).status, 404);
  assert.equal((await pub(`/restaurants/${slug.a}/tables/${tableB.token}`)).status, 404);
  assert.equal((await pub(`/restaurants/${slug.a}/tables/abc`)).status, 404);

  const rot = await api(
    'POST',
    `/restaurants/${slug.a}/tables/${tableA.id}/rotate-token`,
    cookie.ownerA
  );
  const rotated = (await rot.json()).table;
  assert.equal((await pub(`/restaurants/${slug.a}/tables/${tableA.token}`)).status, 404);
  assert.equal((await pub(`/restaurants/${slug.a}/tables/${rotated.token}`)).status, 200);

  assert.equal(
    (await api('DELETE', `/restaurants/${slug.a}/tables/${tableA.id}`, cookie.ownerA)).status,
    204
  );
  assert.equal((await pub(`/restaurants/${slug.a}/tables/${rotated.token}`)).status, 404);
});
