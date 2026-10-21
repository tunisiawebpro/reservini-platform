import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { hashPassword } from '../src/utils/password.js';

const rand = crypto.randomBytes(4).toString('hex');
const password = 'tenant-test-password';
const created = { users: [], restaurants: [] };
const slug = {};
const cookie = {};
let server;
let base;
let passwordHash;

async function addUser(label, { admin = false } = {}) {
  const r = await pool.query(
    `insert into users (email, password_hash, full_name, is_platform_admin)
     values ($1, $2, $3, $4) returning id, email`,
    [`${label}-${rand}@example.com`, passwordHash, `User ${label}`, admin]
  );
  created.users.push(r.rows[0].id);
  return r.rows[0];
}

async function addRestaurant(label) {
  const s = `${label}-${rand}`;
  const r = await pool.query(
    `insert into restaurants (slug, name, status) values ($1, $2, 'active') returning id`,
    [s, `Restaurant ${label}`]
  );
  created.restaurants.push(r.rows[0].id);
  slug[label] = s;
  return r.rows[0].id;
}

const addMember = (rid, uid, role, active = true) =>
  pool.query(
    `insert into restaurant_members (restaurant_id, user_id, role, active) values ($1, $2, $3, $4)`,
    [rid, uid, role, active]
  );

async function login(user) {
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: user.email, password }),
  });
  assert.equal(res.status, 200);
  return res.headers.getSetCookie()[0].split(';')[0];
}

const get = (path, c) => fetch(`${base}/api/v1${path}`, { headers: c ? { cookie: c } : {} });

before(async () => {
  passwordHash = await hashPassword(password);
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;

  const a = await addRestaurant('tenant-a');
  const b = await addRestaurant('tenant-b');
  const ownerA = await addUser('owner-a');
  const staffA = await addUser('staff-a');
  const inactiveA = await addUser('inactive-a');
  const ownerB = await addUser('owner-b');
  const admin = await addUser('admin', { admin: true });

  await addMember(a, ownerA.id, 'owner');
  await addMember(a, staffA.id, 'staff');
  await addMember(a, inactiveA.id, 'manager', false);
  await addMember(b, ownerB.id, 'owner');

  cookie.ownerA = await login(ownerA);
  cookie.staffA = await login(staffA);
  cookie.inactiveA = await login(inactiveA);
  cookie.ownerB = await login(ownerB);
  cookie.admin = await login(admin);
});

after(async () => {
  await pool.query('delete from restaurant_members where restaurant_id = any($1::uuid[])', [
    created.restaurants,
  ]);
  await pool.query('delete from restaurants where id = any($1::uuid[])', [created.restaurants]);
  await pool.query('delete from users where id = any($1::uuid[])', [created.users]);
  server.close();
  await pool.end();
});

test('unauthenticated requests get 401', async () => {
  assert.equal((await get('/restaurants')).status, 401);
  assert.equal((await get(`/restaurants/${slug['tenant-a']}/team`)).status, 401);
});

test('a user only lists their own restaurants', async () => {
  const res = await get('/restaurants', cookie.ownerA);
  assert.equal(res.status, 200);
  const { restaurants } = await res.json();
  assert.deepEqual(
    restaurants.map((r) => [r.slug, r.role]),
    [[slug['tenant-a'], 'owner']]
  );
});

test('owner reads own team and no password data leaks', async () => {
  const res = await get(`/restaurants/${slug['tenant-a']}/team`, cookie.ownerA);
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.equal(text.includes('password'), false);
  assert.equal(JSON.parse(text).members.length, 3);
});

test('staff role cannot read the team (403)', async () => {
  const res = await get(`/restaurants/${slug['tenant-a']}/team`, cookie.staffA);
  assert.equal(res.status, 403);
});

test('cross-tenant read is 404 and identical to a nonexistent restaurant', async () => {
  const foreign = await get(`/restaurants/${slug['tenant-b']}/team`, cookie.ownerA);
  const missing = await get(`/restaurants/does-not-exist-${rand}/team`, cookie.ownerA);
  assert.equal(foreign.status, 404);
  assert.equal(missing.status, 404);
  assert.deepEqual(await foreign.json(), await missing.json());
});

test('the other tenant owner cannot read restaurant A either', async () => {
  const res = await get(`/restaurants/${slug['tenant-a']}/team`, cookie.ownerB);
  assert.equal(res.status, 404);
});

test('deactivated membership loses access', async () => {
  const res = await get(`/restaurants/${slug['tenant-a']}/team`, cookie.inactiveA);
  assert.equal(res.status, 404);
});

test('suspended restaurant is not reachable', async () => {
  await pool.query(`update restaurants set status = 'suspended' where slug = $1`, [
    slug['tenant-b'],
  ]);
  try {
    const res = await get(`/restaurants/${slug['tenant-b']}/team`, cookie.ownerB);
    assert.equal(res.status, 404);
  } finally {
    await pool.query(`update restaurants set status = 'active' where slug = $1`, [
      slug['tenant-b'],
    ]);
  }
});

test('platform admin has no automatic access to tenant data', async () => {
  const res = await get(`/restaurants/${slug['tenant-a']}/team`, cookie.admin);
  assert.equal(res.status, 404);
});
