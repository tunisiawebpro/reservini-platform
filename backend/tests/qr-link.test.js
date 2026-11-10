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

test('the QR and NFC link opens the menu page directly, without a redirect', async () => {
  const res = await fetch(`${base}/r/demo-cafe?table=abc_DEF-123`, { redirect: 'manual' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const html = await res.text();
  assert.ok(html.includes('/js/customer/menu.js'));
  assert.equal(html.includes('abc_DEF-123'), false);
});

test('the page for a venue code is the same for any code (the page checks the venue itself)', async () => {
  const a = await (await fetch(`${base}/r/one`)).text();
  const b = await (await fetch(`${base}/r/${encodeURIComponent('x&slug=evil')}`)).text();
  assert.equal(a, b);
});

test('/r/ without a venue code is not a page', async () => {
  assert.equal((await fetch(`${base}/r/`, { redirect: 'manual' })).status, 404);
});
