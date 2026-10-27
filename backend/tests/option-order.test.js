import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { hashPassword } from '../src/utils/password.js';

const rand = crypto.randomBytes(4).toString('hex');
const slug = `opo-${rand}`;
let server;
let base;
let cookie;
let productId;

before(async () => {
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;
  const rid = (
    await pool.query(
      `insert into restaurants (slug, name, status) values ($1, 'O', 'active') returning id`,
      [slug]
    )
  ).rows[0].id;
  const cat = (
    await pool.query(
      `insert into categories (restaurant_id, slug, name) values ($1, 'c', 'C') returning id`,
      [rid]
    )
  ).rows[0].id;
  productId = (
    await pool.query(
      `insert into products (restaurant_id, category_id, slug, name, price) values ($1, $2, 'p', 'P', '3.000') returning id`,
      [rid, cat]
    )
  ).rows[0].id;
  const u = (
    await pool.query(
      `insert into users (email, password_hash, full_name) values ($1, $2, 'O') returning email, id`,
      [`opo-${rand}@example.com`, await hashPassword('order-test-pass-1')]
    )
  ).rows[0];
  await pool.query(
    `insert into restaurant_members (restaurant_id, user_id, role) values ($1, $2, 'owner')`,
    [rid, u.id]
  );
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: u.email, password: 'order-test-pass-1' }),
  });
  cookie = res.headers.getSetCookie()[0].split(';')[0];
});
after(async () => {
  server.close();
  await pool.end();
});

const post = (path, body) =>
  fetch(`${base}/api/v1/restaurants/${slug}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  }).then((r) => r.json());

test('groups and options appear in the order they were created, not alphabetically', async () => {
  const taille = (
    await post(`/products/${productId}/option-groups`, {
      name: 'Taille',
      minSelect: 1,
      maxSelect: 1,
    })
  ).group;
  const supp = (await post(`/products/${productId}/option-groups`, { name: 'Accompagnements' }))
    .group;
  assert.ok(supp.position > taille.position);
  for (const name of ['Zéro sucre', 'Avec sucre', 'Miel'])
    await post(`/option-groups/${taille.id}/options`, { name });
  const menu = await (await fetch(`${base}/api/v1/public/restaurants/${slug}/menu`)).json();
  const groups = menu.categories[0].products[0].optionGroups;
  assert.deepEqual(
    groups.map((g) => g.name),
    ['Taille', 'Accompagnements']
  );
  assert.deepEqual(
    groups[0].options.map((o) => o.name),
    ['Zéro sucre', 'Avec sucre', 'Miel']
  );
});
