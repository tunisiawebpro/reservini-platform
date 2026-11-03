import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { hashPassword } from '../src/utils/password.js';
import { fileSlug, qrSvg } from '../src/modules/tables/qr.js';

const rand = crypto.randomBytes(4).toString('hex');
const slug = { a: `qr-a-${rand}`, b: `qr-b-${rand}` };
const cookie = {};
let server;
let base;

async function member(label, restaurantId, role) {
  const u = (
    await pool.query(
      `insert into users (email, password_hash, full_name) values ($1, $2, $3) returning email, id`,
      [`${label}-${rand}@example.com`, await hashPassword('qr-test-password-1'), label]
    )
  ).rows[0];
  await pool.query(
    `insert into restaurant_members (restaurant_id, user_id, role) values ($1, $2, $3)`,
    [restaurantId, u.id, role]
  );
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: u.email, password: 'qr-test-password-1' }),
  });
  return res.headers.getSetCookie()[0].split(';')[0];
}

before(async () => {
  server = createApp().listen(0);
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
  cookie.owner = await member('owner-a', rid.a, 'owner');
  cookie.manager = await member('mgr-a', rid.a, 'manager');
  cookie.staff = await member('staff-a', rid.a, 'staff');
  cookie.ownerB = await member('owner-b', rid.b, 'owner');
});
after(async () => {
  server.close();
  await pool.end();
});

const call = (method, path, c, body) =>
  fetch(`${base}/api/v1/restaurants/${slug.a}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const mk = async (label) =>
  (await (await call('POST', '/tables', cookie.owner, { label })).json()).table;

test('qrSvg draws a valid, self-contained image and is deterministic', () => {
  const link = `http://localhost:3000/r/demo?table=${'a'.repeat(43)}`;
  const svg = qrSvg(link);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
  assert.ok(svg.includes('<path d="M'));
  assert.equal(/<script|onload|href=/i.test(svg), false);
  assert.equal(qrSvg(link), svg);
  assert.notEqual(qrSvg(link + 'x'), svg);
});

test('fileSlug makes a safe file name', () => {
  assert.equal(fileSlug('Terrasse é/1'), 'Terrasse-e-1');
  assert.equal(fileSlug('../../etc'), 'etc');
  assert.equal(fileSlug('???'), 'table');
});

test('an owner or manager gets the QR as an SVG that is never cached', async () => {
  const table = await mk('T-qr');
  for (const c of [cookie.owner, cookie.manager]) {
    const res = await call('GET', `/tables/${table.id}/qr.svg`, c);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^image\/svg\+xml/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.match(await res.text(), /^<svg /);
  }
  const download = await call('GET', `/tables/${table.id}/qr.svg?download=1`, cookie.owner);
  assert.equal(download.headers.get('content-disposition'), 'attachment; filename="qr-T-qr.svg"');
});

test('the QR changes when the table token is renewed and the old link stops working', async () => {
  const table = await mk('T-rot');
  const before = await (await call('GET', `/tables/${table.id}/qr.svg`, cookie.owner)).text();
  const rotated = (
    await (await call('POST', `/tables/${table.id}/rotate-token`, cookie.owner)).json()
  ).table;
  const after = await (await call('GET', `/tables/${table.id}/qr.svg`, cookie.owner)).text();
  assert.notEqual(before, after);
  assert.equal(
    (await fetch(`${base}/api/v1/public/restaurants/${slug.a}/tables/${table.token}`)).status,
    404
  );
  assert.equal(
    (await fetch(`${base}/api/v1/public/restaurants/${slug.a}/tables/${rotated.token}`)).status,
    200
  );
});

test('staff, anonymous users and other venues cannot get a QR', async () => {
  const table = await mk('T-priv');
  assert.equal((await call('GET', `/tables/${table.id}/qr.svg`)).status, 401);
  assert.equal((await call('GET', `/tables/${table.id}/qr.svg`, cookie.staff)).status, 403);
  assert.equal((await call('GET', `/tables/${table.id}/qr.svg`, cookie.ownerB)).status, 404);
  const foreign = await fetch(`${base}/api/v1/restaurants/${slug.b}/tables/${table.id}/qr.svg`, {
    headers: { cookie: cookie.ownerB },
  });
  assert.equal(foreign.status, 404);
  assert.equal((await call('GET', '/tables/not-a-uuid/qr.svg', cookie.owner)).status, 404);
});

test('an archived table has no QR any more', async () => {
  const table = await mk('T-gone');
  assert.equal((await call('DELETE', `/tables/${table.id}`, cookie.owner)).status, 204);
  assert.equal((await call('GET', `/tables/${table.id}/qr.svg`, cookie.owner)).status, 404);
});

test('a table can be renamed without changing its QR', async () => {
  const table = await mk('T-old');
  const qr = await (await call('GET', `/tables/${table.id}/qr.svg`, cookie.owner)).text();
  const res = await call('PATCH', `/tables/${table.id}`, cookie.owner, { label: ' Terrasse 1 ' });
  assert.equal(res.status, 200);
  const renamed = (await res.json()).table;
  assert.equal(renamed.label, 'Terrasse 1');
  assert.equal(renamed.token, table.token);
  assert.equal(await (await call('GET', `/tables/${table.id}/qr.svg`, cookie.owner)).text(), qr);
});

test('renaming validates the label and respects roles and tenants', async () => {
  const one = await mk('T-one');
  const two = await mk('T-two');
  assert.equal(
    (await call('PATCH', `/tables/${two.id}`, cookie.owner, { label: 'T-one' })).status,
    409
  );
  for (const body of [{ label: '' }, { label: 'x'.repeat(41) }, {}, { label: 5 }]) {
    assert.equal(
      (await call('PATCH', `/tables/${one.id}`, cookie.owner, body)).status,
      400,
      JSON.stringify(body)
    );
  }
  assert.equal(
    (await call('PATCH', `/tables/${one.id}`, cookie.staff, { label: 'X' })).status,
    403
  );
  assert.equal(
    (await call('PATCH', `/tables/${one.id}`, cookie.ownerB, { label: 'X' })).status,
    404
  );
});
