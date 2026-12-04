import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { uploadDir } from '../src/storage/imageStorage.js';
import { hashPassword } from '../src/utils/password.js';

const rand = crypto.randomBytes(4).toString('hex');
const slug = { a: `img-a-${rand}`, b: `img-b-${rand}` };
const cookie = {};
const rid = {};
let server;
let base;
let productA;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(40)]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([40, 0, 0, 0]),
  Buffer.from('WEBP'),
  crypto.randomBytes(30),
]);

async function addUser(label, restaurantId, role) {
  const u = (
    await pool.query(
      `insert into users (email, password_hash, full_name) values ($1, $2, $3) returning email, id`,
      [`${label}-${rand}@example.com`, await hashPassword('image-test-pass-1'), label]
    )
  ).rows[0];
  await pool.query(
    `insert into restaurant_members (restaurant_id, user_id, role) values ($1, $2, $3)`,
    [restaurantId, u.id, role]
  );
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: u.email, password: 'image-test-pass-1' }),
  });
  return res.headers.getSetCookie()[0].split(';')[0];
}

before(async () => {
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;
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
  productA = (
    await pool.query(
      `insert into products (restaurant_id, category_id, slug, name, price) values ($1, $2, 'p', 'Pizza', '9.000') returning id`,
      [rid.a, cat]
    )
  ).rows[0].id;
  cookie.owner = await addUser('own-a', rid.a, 'owner');
  cookie.staff = await addUser('staff-a', rid.a, 'staff');
  cookie.ownerB = await addUser('own-b', rid.b, 'owner');
});
after(async () => {
  server.close();
  await pool.end();
});

const upload = (c, body, type = 'image/png', s = slug.a, id = productA) =>
  fetch(`${base}/api/v1/restaurants/${s}/products/${id}/image`, {
    method: 'POST',
    headers: { 'content-type': type, ...(c ? { cookie: c } : {}) },
    body,
  });
const uploadLogo = (c, body, type = 'image/png', s = slug.a) =>
  fetch(`${base}/api/v1/restaurants/${s}/branding/logo`, {
    method: 'POST',
    headers: { 'content-type': type, ...(c ? { cookie: c } : {}) },
    body,
  });
const file = (url) => path.join(uploadDir(), url.replace('/uploads/', ''));

test('only owners and managers can set a restaurant logo', async () => {
  assert.equal((await uploadLogo(null, PNG)).status, 401);
  assert.equal((await uploadLogo(cookie.staff, PNG)).status, 403);
  assert.equal((await uploadLogo(cookie.ownerB, PNG)).status, 404);
});

test('restaurant logos can be uploaded, replaced and removed', async () => {
  const firstResponse = await uploadLogo(cookie.owner, PNG);
  assert.equal(firstResponse.status, 201);
  const firstUrl = (await firstResponse.json()).logoUrl;
  assert.match(firstUrl, /^\/uploads\/[a-f0-9]{32}\.png$/);
  assert.equal(fs.existsSync(file(firstUrl)), true);

  const publicMenu = async () =>
    (await fetch(`${base}/api/v1/public/restaurants/${slug.a}/menu`)).json();
  assert.equal((await publicMenu()).restaurant.logoUrl, firstUrl);

  const secondResponse = await uploadLogo(cookie.owner, WEBP, 'image/webp');
  assert.equal(secondResponse.status, 201);
  const secondUrl = (await secondResponse.json()).logoUrl;
  assert.match(secondUrl, /\.webp$/);
  assert.equal(fs.existsSync(file(firstUrl)), false);
  assert.equal((await publicMenu()).restaurant.logoUrl, secondUrl);

  const removed = await fetch(`${base}/api/v1/restaurants/${slug.a}/branding/logo`, {
    method: 'DELETE',
    headers: { cookie: cookie.owner },
  });
  assert.equal(removed.status, 204);
  assert.equal(fs.existsSync(file(secondUrl)), false);
  assert.equal((await publicMenu()).restaurant.logoUrl, null);
});

test('only owners and managers of the venue can upload', async () => {
  assert.equal((await upload(null, PNG)).status, 401);
  assert.equal((await upload(cookie.staff, PNG)).status, 403);
  assert.equal((await upload(cookie.ownerB, PNG)).status, 404);
  assert.equal(
    (await upload(cookie.owner, PNG, 'image/png', slug.a, crypto.randomUUID())).status,
    404
  );
});

test('a valid image is stored under a random name, served safely and shown in the menus', async () => {
  const res = await upload(cookie.owner, PNG);
  assert.equal(res.status, 201);
  const { imageUrl } = await res.json();
  assert.match(imageUrl, /^\/uploads\/[a-f0-9]{32}\.png$/);
  assert.equal(fs.existsSync(file(imageUrl)), true);
  const served = await fetch(`${base}${imageUrl}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
  const pub = await (await fetch(`${base}/api/v1/public/restaurants/${slug.a}/menu`)).json();
  assert.equal(pub.categories[0].products[0].imageUrl, imageUrl);
  const admin = await (
    await fetch(`${base}/api/v1/restaurants/${slug.a}/products`, {
      headers: { cookie: cookie.owner },
    })
  ).json();
  assert.equal(admin.products[0].imageUrl, imageUrl);
  assert.equal(JSON.stringify(pub).includes(rid.a), false);
});

test('replacing a photo removes the old file; JPEG and WebP are accepted', async () => {
  const first = (await (await upload(cookie.owner, JPEG, 'image/jpeg')).json()).imageUrl;
  const second = (await (await upload(cookie.owner, WEBP, 'image/webp')).json()).imageUrl;
  assert.match(second, /\.webp$/);
  assert.equal(fs.existsSync(file(first)), false);
  assert.equal(fs.existsSync(file(second)), true);
});

test('files that are not real images are refused even with an image Content-Type', async () => {
  for (const body of [
    Buffer.from('<script>alert(1)</script>'),
    Buffer.from('GIF89a' + 'x'.repeat(30)),
    Buffer.alloc(0),
  ]) {
    const res = await upload(cookie.owner, body, 'image/png');
    assert.ok([400, 415].includes(res.status), String(res.status));
  }
  assert.equal((await upload(cookie.owner, PNG, 'text/html')).status, 415);
  assert.equal((await upload(cookie.owner, PNG, 'image/svg+xml')).status, 415);
});

test('oversized uploads are refused', async () => {
  const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024 + 10)]);
  assert.equal((await upload(cookie.owner, big)).status, 413);
});

test('removing a photo deletes the file and clears the product', async () => {
  const url = (await (await upload(cookie.owner, PNG)).json()).imageUrl;
  const del = await fetch(`${base}/api/v1/restaurants/${slug.a}/products/${productA}/image`, {
    method: 'DELETE',
    headers: { cookie: cookie.owner },
  });
  assert.equal(del.status, 204);
  assert.equal(fs.existsSync(file(url)), false);
  assert.equal((await fetch(`${base}${url}`)).status, 404);
  const pub = await (await fetch(`${base}/api/v1/public/restaurants/${slug.a}/menu`)).json();
  assert.equal(pub.categories[0].products[0].imageUrl, null);
});

test('the uploads folder cannot be used to read other files', async () => {
  for (const p of [
    '/uploads/../.env',
    '/uploads/%2e%2e/.env.test',
    '/uploads/..%2f..%2fpackage.json',
  ]) {
    const res = await fetch(`${base}${p}`);
    assert.ok(
      res.status === 404 || res.status === 400 || res.status === 403,
      `${p} -> ${res.status}`
    );
  }
});
