import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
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

test('every response carries a request id and echoes an inbound one', async () => {
  const res = await fetch(`${base}/api/v1/health`);
  assert.equal(res.status, 200);
  const generated = res.headers.get('x-request-id');
  assert.ok(generated, 'a request id header is set');
  assert.match(generated, /^[0-9a-f-]{36}$/);

  const echoed = await fetch(`${base}/api/v1/health`, {
    headers: { 'x-request-id': 'my-trace-id' },
  });
  assert.equal(echoed.headers.get('x-request-id'), 'my-trace-id');
});

test('the request id never leaks into the error body', async () => {
  const res = await fetch(`${base}/api/v1/does-not-exist`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.deepEqual(Object.keys(body.error).sort(), ['code', 'message']);
  assert.ok(res.headers.get('x-request-id'));
});

test('CORS allows the configured origin with credentials', async () => {
  const res = await fetch(`${base}/api/v1/health`, {
    headers: { origin: env.appOrigin },
  });
  assert.equal(res.headers.get('access-control-allow-origin'), env.appOrigin);
  assert.equal(res.headers.get('access-control-allow-credentials'), 'true');
  assert.equal(res.headers.get('access-control-expose-headers'), 'X-Request-Id');
});

test('CORS does not allow a foreign origin', async () => {
  const res = await fetch(`${base}/api/v1/health`, {
    headers: { origin: 'http://evil.example.com' },
  });
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('a preflight for a staff order route is answered', async () => {
  const res = await fetch(`${base}/api/v1/restaurants/demo/orders`, {
    method: 'OPTIONS',
    headers: {
      origin: env.appOrigin,
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'content-type',
    },
  });
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), env.appOrigin);
  assert.match(res.headers.get('access-control-allow-methods'), /GET/);
});

test('security headers are set and the framework is not advertised', async () => {
  const res = await fetch(`${base}/api/v1/health`);
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(res.headers.get('content-security-policy'));
});

test('an oversized body is rejected', async () => {
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(200_000) }),
  });
  assert.equal(res.status, 413);
});
