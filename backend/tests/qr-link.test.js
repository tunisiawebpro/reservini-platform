import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';

let server;
let base;
before(() => {
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;
});
after(async () => {
  server.close();
  await pool.end();
});

test('the QR short link redirects to the menu and keeps the table token', async () => {
  const res = await fetch(`${base}/r/demo-cafe?table=abc_DEF-123`, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/customer/menu.html?slug=demo-cafe&table=abc_DEF-123');
});

test('the short link cannot be used to inject another URL or oversized values', async () => {
  const evil = await fetch(
    `${base}/r/${encodeURIComponent('x&slug=evil')}?table=${'a'.repeat(101)}`,
    { redirect: 'manual' }
  );
  assert.equal(evil.status, 302);
  const loc = evil.headers.get('location');
  assert.ok(loc.startsWith('/customer/menu.html?'));
  assert.equal(new URL(loc, base).searchParams.getAll('slug').length, 1);
  assert.equal(new URL(loc, base).searchParams.has('table'), false);
});
