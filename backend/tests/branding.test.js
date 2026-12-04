import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { deleteImage, saveImage, uploadDir } from '../src/storage/imageStorage.js';
import { hashPassword } from '../src/utils/password.js';

const rand = crypto.randomBytes(4).toString('hex');
const password = 'branding-test-password';
const created = { users: [], restaurants: [], images: [] };
const slug = {};
const cookie = {};
const users = {};
let server;
let base;

async function addUser(label, admin = false) {
  const r = await pool.query(
    `insert into users (email, password_hash, full_name, is_platform_admin)
     values ($1, $2, $3, $4) returning id, email`,
    [`${label}-${rand}@example.com`, await hashPassword(password), `User ${label}`, admin]
  );
  created.users.push(r.rows[0].id);
  return r.rows[0];
}

async function addRestaurant(label, status = 'active', type = 'cafe') {
  const s = `brand-${label}-${rand}`;
  const r = await pool.query(
    `insert into restaurants (slug, name, status, business_type) values ($1, $2, $3, $4) returning id`,
    [s, `Venue ${label}`, status, type]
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

before(async () => {
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;
  const a = await addRestaurant('a');
  const b = await addRestaurant('b', 'active', 'restaurant');
  const owner = await addUser('owner-a');
  const secondOwner = await addUser('owner-a-second');
  const staff = await addUser('staff-a');
  const ownerB = await addUser('owner-b');
  const admin = await addUser('admin', true);
  users.owner = owner;
  users.secondOwner = secondOwner;
  users.admin = admin;
  await addMember(a, owner.id, 'owner');
  await addMember(a, secondOwner.id, 'owner');
  await addMember(a, staff.id, 'staff');
  await addMember(b, ownerB.id, 'owner');
  cookie.owner = await login(owner);
  cookie.staff = await login(staff);
  cookie.ownerB = await login(ownerB);
  cookie.admin = await login(admin);
});

after(async () => {
  const ids = [...created.restaurants];
  const extra = await pool.query(`select id from restaurants where slug like $1`, [
    `brand-new-${rand}%`,
  ]);
  ids.push(...extra.rows.map((r) => r.id));
  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query("select set_config('reservini.allow_order_event_delete', 'on', true)");
    for (const table of [
      'idempotency_keys',
      'order_item_options',
      'order_events',
      'order_items',
      'orders',
      'product_options',
      'product_option_groups',
      'products',
      'categories',
      'tables',
      'restaurant_counters',
      'restaurant_members',
      'team_invitations',
      'restaurant_settings',
    ]) {
      await client.query(`delete from ${table} where restaurant_id = any($1::uuid[])`, [ids]);
    }
    await client.query('delete from restaurants where id = any($1::uuid[])', [ids]);
    await client.query('commit');
  } catch (err) {
    await client.query('rollback');
    throw err;
  } finally {
    client.release();
  }
  await Promise.all(created.images.map(deleteImage));
  await pool.query('delete from users where id = any($1::uuid[])', [created.users]);
  server.close();
  await pool.end();
});

test('venue type defaults to restaurant and rejects unknown values', async () => {
  const r = await pool.query(
    `insert into restaurants (slug, name) values ($1, 'X') returning id, business_type`,
    [`brand-new-${rand}-d`]
  );
  assert.equal(r.rows[0].business_type, 'restaurant');
  await assert.rejects(
    pool.query(`update restaurants set business_type = 'spaceship' where id = $1`, [r.rows[0].id]),
    (e) => e.code === '23514'
  );
});

test('owner saves branding and can clear a field with null', async () => {
  const body = {
    tagline: 'Best coffee in Sousse',
    brandColor: '#1A73E8',
    logoUrl: `/uploads/${'a'.repeat(32)}.png`,
    coverUrl: 'https://cdn.example.com/cover.jpg',
    reviewUrl: 'https://g.page/r/example',
    phone: '+216 20 123 456',
    address: 'Corniche, Sousse',
  };
  const res = await api('PATCH', `/restaurants/${slug.a}/settings`, cookie.owner, body);
  assert.equal(res.status, 200);
  const { settings } = await res.json();
  assert.equal(settings.tagline, body.tagline);
  assert.equal(settings.brandColor, '#1A73E8');
  assert.equal(settings.logoUrl, body.logoUrl);
  const cleared = await api('PATCH', `/restaurants/${slug.a}/settings`, cookie.owner, {
    tagline: null,
    phone: '',
  });
  const after = (await cleared.json()).settings;
  assert.equal(after.tagline, null);
  assert.equal(after.phone, null);
  assert.equal(after.brandColor, '#1A73E8');
});

test('unsafe or malformed branding values are rejected', async () => {
  const bad = [
    { logoUrl: 'http://cdn.example.com/logo.png' },
    { logoUrl: 'javascript:alert(1)' },
    { coverUrl: 'https://x.com/a b' },
    { reviewUrl: 'https://x.com/"><script>' },
    { brandColor: 'red' },
    { brandColor: '#12345' },
    { tagline: 'x'.repeat(141) },
    { phone: 'call me maybe' },
    { address: 'x'.repeat(201) },
    { tagline: 42 },
  ];
  for (const body of bad) {
    const res = await api('PATCH', `/restaurants/${slug.a}/settings`, cookie.owner, body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test('staff reads settings but cannot change branding; other tenant gets 404', async () => {
  assert.equal((await api('GET', `/restaurants/${slug.a}/settings`, cookie.staff)).status, 200);
  assert.equal(
    (await api('PATCH', `/restaurants/${slug.a}/settings`, cookie.staff, { tagline: 'x' })).status,
    403
  );
  assert.equal(
    (await api('PATCH', `/restaurants/${slug.a}/settings`, cookie.ownerB, { tagline: 'x' })).status,
    404
  );
});

test('public menu exposes type and branding but no internal ids', async () => {
  assert.equal(
    (await api('PATCH', `/restaurants/${slug.a}/settings`, cookie.owner, { theme: 'ocean' }))
      .status,
    200
  );
  const res = await fetch(`${base}/api/v1/public/restaurants/${slug.a}/menu`);
  assert.equal(res.status, 200);
  const text = await res.text();
  const { restaurant } = JSON.parse(text);
  assert.equal(restaurant.businessType, 'cafe');
  assert.equal(restaurant.brandColor, '#1A73E8');
  assert.equal(restaurant.theme, 'ocean');
  assert.equal(restaurant.currency, 'TND');
  assert.equal(restaurant.acceptingOrders, true);
  assert.equal('id' in restaurant, false);
  const rid = (await pool.query('select id from restaurants where slug = $1', [slug.a])).rows[0].id;
  assert.equal(text.includes(rid), false);
});

test('platform admin creates a venue; others cannot; duplicates and bad input fail', async () => {
  const s = `brand-new-${rand}-c1`;
  const make = (c, body) => api('POST', '/admin/restaurants', c, body);
  assert.equal((await make(null, { name: 'N', slug: s })).status, 401);
  assert.equal((await make(cookie.owner, { name: 'N', slug: s })).status, 403);
  const ok = await make(cookie.admin, { name: ' Cafe Nouveau ', slug: s, businessType: 'cafe' });
  assert.equal(ok.status, 201);
  const { restaurant } = await ok.json();
  assert.equal(restaurant.status, 'onboarding');
  assert.equal(restaurant.business_type, 'cafe');
  assert.equal(restaurant.name, 'Cafe Nouveau');
  const settings = await pool.query('select 1 from restaurant_settings where restaurant_id = $1', [
    restaurant.id,
  ]);
  assert.equal(settings.rowCount, 1);
  const ownerEmail = `new-owner-${rand}@example.com`;
  assert.equal(
    (
      await api('POST', `/admin/restaurants/${restaurant.id}/owner-invitation`, cookie.owner, {
        email: ownerEmail,
      })
    ).status,
    403
  );
  const invitationResponse = await api(
    'POST',
    `/admin/restaurants/${restaurant.id}/owner-invitation`,
    cookie.admin,
    { email: ownerEmail }
  );
  assert.equal(invitationResponse.status, 201);
  const invitationResult = await invitationResponse.json();
  assert.equal(invitationResult.emailSent, false);
  assert.equal(invitationResult.emailIssue, 'not_configured');
  const { invitation } = invitationResult;
  assert.equal(invitation.role, 'owner');
  const retryResponse = await api(
    'POST',
    `/admin/restaurants/${restaurant.id}/owner-invitation`,
    cookie.admin,
    { email: ownerEmail }
  );
  assert.equal(retryResponse.status, 201);
  const retryResult = await retryResponse.json();
  assert.equal(retryResult.emailSent, false);
  assert.equal(retryResult.invitation.id, invitation.id);
  assert.equal(retryResult.invitation.token, invitation.token);
  const registration = await api(
    'POST',
    `/restaurants/${restaurant.slug}/team/invitations/register`,
    null,
    {
      token: invitation.token,
      email: ownerEmail,
      fullName: 'New Restaurant Owner',
      password: 'owner-onboarding-password',
    }
  );
  assert.equal(registration.status, 201);
  const newOwner = await pool.query('select id from users where email = $1', [ownerEmail]);
  created.users.push(newOwner.rows[0].id);
  const membership = await pool.query(
    `select m.role from restaurant_members m
      where m.restaurant_id = $1 and m.user_id = $2`,
    [restaurant.id, newOwner.rows[0].id]
  );
  assert.equal(membership.rows[0].role, 'owner');
  const reused = await api(
    'POST',
    `/restaurants/${restaurant.slug}/team/invitations/register`,
    null,
    {
      token: invitation.token,
      email: ownerEmail,
      fullName: 'New Restaurant Owner',
      password: 'owner-onboarding-password',
    }
  );
  assert.equal(reused.status, 409);
  assert.equal((await reused.json()).error.code, 'invitation_used');
  assert.equal((await make(cookie.admin, { name: 'N', slug: s })).status, 409);
  for (const body of [
    { slug: s },
    { name: 'N', slug: 'Bad Slug' },
    { name: 'N', slug: 'a' },
    { name: 'N', slug: `${s}-x`, businessType: 'bank' },
  ]) {
    assert.equal((await make(cookie.admin, body)).status, 400, JSON.stringify(body));
  }
  const pub = await fetch(`${base}/api/v1/public/restaurants/${s}/menu`);
  assert.equal(pub.status, 404);
  assert.equal(
    (await api('PATCH', `/admin/restaurants/${restaurant.id}`, cookie.admin, { status: 'active' }))
      .status,
    200
  );
  assert.equal((await fetch(`${base}/api/v1/public/restaurants/${s}/menu`)).status, 200);
  assert.equal(
    (
      await api('PATCH', `/admin/restaurants/${restaurant.id}`, cookie.admin, {
        status: 'suspended',
      })
    ).status,
    200
  );
  assert.equal((await fetch(`${base}/api/v1/public/restaurants/${s}/menu`)).status, 404);
  assert.equal(
    (await api('PATCH', `/admin/restaurants/${restaurant.id}`, cookie.admin, { status: 'active' }))
      .status,
    200
  );
});

test('platform admin ids are validated and the list shows venue type', async () => {
  assert.equal((await api('GET', '/admin/restaurants/not-a-uuid', cookie.admin)).status, 404);
  assert.equal(
    (await api('PATCH', '/admin/restaurants/not-a-uuid', cookie.admin, { status: 'active' }))
      .status,
    404
  );
  const list = await (await api('GET', '/admin/restaurants', cookie.admin)).json();
  const mine = list.restaurants.find((r) => r.slug === slug.a);
  assert.equal(mine.business_type, 'cafe');
});

test('platform admin can remove cafe owner access without deleting the account', async () => {
  const restaurants = await (await api('GET', '/admin/restaurants', cookie.admin)).json();
  const restaurant = restaurants.restaurants.find((item) => item.slug === slug.a);
  assert.equal(restaurant.owners.length, 2);

  const owner = restaurant.owners.find((item) => item.email === users.owner.email);
  const path = `/admin/restaurants/${restaurant.id}/owners/${owner.membershipId}`;
  assert.equal((await api('PATCH', path, cookie.owner, { active: false })).status, 403);
  assert.equal((await api('PATCH', path, cookie.admin, { active: true })).status, 400);

  const removed = await api('PATCH', path, cookie.admin, { active: false });
  assert.equal(removed.status, 200);
  assert.deepEqual(await removed.json(), { accessRemoved: true });

  const account = await pool.query('select id from users where id = $1', [users.owner.id]);
  assert.equal(account.rowCount, 1);
  const membership = await pool.query(
    `select active from restaurant_members
      where restaurant_id = $1 and user_id = $2`,
    [restaurant.id, users.owner.id]
  );
  assert.equal(membership.rows[0].active, false);

  const updatedList = await (await api('GET', '/admin/restaurants', cookie.admin)).json();
  const updatedRestaurant = updatedList.restaurants.find((item) => item.id === restaurant.id);
  assert.deepEqual(
    updatedRestaurant.owners.map((item) => item.email),
    [users.secondOwner.email]
  );

  const lastOwner = updatedRestaurant.owners[0];
  const lastOwnerResult = await api(
    'PATCH',
    `/admin/restaurants/${restaurant.id}/owners/${lastOwner.membershipId}`,
    cookie.admin,
    { active: false }
  );
  assert.equal(lastOwnerResult.status, 409);
  assert.equal((await lastOwnerResult.json()).error.code, 'last_owner');
});

test('platform admin permanently deletes an archived cafe and all its data', async () => {
  const restaurantId = await addRestaurant('purge');
  await addMember(restaurantId, users.owner.id, 'owner');
  const image = await saveImage(Buffer.from('test cafe image'), 'png');
  created.images.push(image.key);

  assert.equal(
    (await api('DELETE', `/admin/restaurants/${restaurantId}`, cookie.owner)).status,
    403
  );
  assert.equal(
    (await api('DELETE', `/admin/restaurants/${restaurantId}`, cookie.admin)).status,
    409
  );

  const category = await pool.query(
    `insert into categories (restaurant_id, slug, name)
     values ($1, 'purge-category', 'Purge category') returning id`,
    [restaurantId]
  );
  const product = await pool.query(
    `insert into products (restaurant_id, category_id, slug, name, price, image_url)
     values ($1, $2, 'purge-product', 'Purge product', 1, $3) returning id`,
    [restaurantId, category.rows[0].id, image.url]
  );
  const optionGroup = await pool.query(
    `insert into product_option_groups (restaurant_id, product_id, name)
     values ($1, $2, 'Size') returning id`,
    [restaurantId, product.rows[0].id]
  );
  await pool.query(
    `insert into product_options (restaurant_id, group_id, name)
     values ($1, $2, 'Large')`,
    [restaurantId, optionGroup.rows[0].id]
  );
  const table = await pool.query(
    `insert into tables (restaurant_id, label, token)
     values ($1, 'Table 1', $2) returning id`,
    [restaurantId, crypto.randomBytes(32).toString('base64url')]
  );
  const order = await pool.query(
    `insert into orders (
       restaurant_id, order_number, public_token, order_type, table_id, table_label, subtotal, total
     ) values ($1, 1, $2, 'dine_in', $3, 'Table 1', 1, 1) returning id`,
    [restaurantId, crypto.randomBytes(32).toString('base64url'), table.rows[0].id]
  );
  const item = await pool.query(
    `insert into order_items (
       restaurant_id, order_id, product_id, product_name, unit_price, quantity, line_total
     ) values ($1, $2, $3, 'Purge product', 1, 1, 1) returning id`,
    [restaurantId, order.rows[0].id, product.rows[0].id]
  );
  await pool.query(
    `insert into order_item_options (restaurant_id, order_item_id, group_name, option_name)
     values ($1, $2, 'Size', 'Large')`,
    [restaurantId, item.rows[0].id]
  );
  await pool.query(
    `insert into order_events (restaurant_id, order_id, event_type, to_status)
     values ($1, $2, 'created', 'pending')`,
    [restaurantId, order.rows[0].id]
  );
  await pool.query(
    `insert into idempotency_keys (restaurant_id, key, request_hash, order_id)
     values ($1, 'purge-key-123456', 'test-hash', $2)`,
    [restaurantId, order.rows[0].id]
  );
  await pool.query(
    'insert into restaurant_counters (restaurant_id, last_order_number) values ($1, 1)',
    [restaurantId]
  );
  await pool.query(
    `insert into team_invitations (
       restaurant_id, email, role, token, invited_by_user_id, expires_at
     ) values ($1, $2, 'staff', $3, $4, now() + interval '1 hour')`,
    [
      restaurantId,
      `purge-invite-${rand}@example.com`,
      crypto.randomBytes(32).toString('base64url'),
      users.admin.id,
    ]
  );

  const archive = await api('PATCH', `/admin/restaurants/${restaurantId}`, cookie.admin, {
    status: 'suspended',
  });
  assert.equal(archive.status, 200);
  const deleted = await api('DELETE', `/admin/restaurants/${restaurantId}`, cookie.admin);
  assert.equal(deleted.status, 204);
  assert.equal(
    (await pool.query('select 1 from restaurants where id = $1', [restaurantId])).rowCount,
    0
  );

  for (const tableName of [
    'categories',
    'products',
    'product_option_groups',
    'product_options',
    'tables',
    'restaurant_counters',
    'restaurant_settings',
    'restaurant_members',
    'team_invitations',
    'orders',
    'order_items',
    'order_item_options',
    'order_events',
    'idempotency_keys',
  ]) {
    const remaining = await pool.query(
      `select count(*)::int as count from ${tableName} where restaurant_id = $1`,
      [restaurantId]
    );
    assert.equal(remaining.rows[0].count, 0, `${tableName} still contains cafe data`);
  }

  assert.equal(
    (await pool.query('select 1 from users where id = $1', [users.owner.id])).rowCount,
    1
  );
  assert.equal(
    (
      await pool.query(
        `select 1 from restaurant_members
          where restaurant_id = (select id from restaurants where slug = $1)
            and user_id = $2`,
        [slug.a, users.owner.id]
      )
    ).rowCount,
    1
  );
  await assert.rejects(fs.access(path.join(uploadDir(), image.key)), { code: 'ENOENT' });
  assert.equal((await fetch(`${base}/api/v1/public/restaurants/${slug.purge}/menu`)).status, 404);
});
