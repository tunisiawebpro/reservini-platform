import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { hashPassword } from '../src/utils/password.js';

const email = `auth-test-${crypto.randomUUID()}@example.com`;
const password = 'correct horse battery';
const servers = [];
let userId;

const start = () => {
  const server = createApp().listen(0);
  servers.push(server);
  return `http://localhost:${server.address().port}`;
};
const post = (base, path, body, headers = {}) =>
  fetch(`${base}/api/v1/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const cookieOf = (res) => res.headers.getSetCookie()[0]?.split(';')[0];

before(async () => {
  const r = await pool.query(
    `insert into users (email, password_hash, full_name) values ($1, $2, 'Auth Test') returning id`,
    [email, await hashPassword(password)]
  );
  userId = r.rows[0].id;
});

after(async () => {
  await pool.query('delete from users where id = $1', [userId]);
  for (const s of servers) s.close();
  await pool.end();
});

test('login succeeds, sets an HttpOnly SameSite cookie, leaks no hash', async () => {
  const res = await post(start(), '/login', { email: email.toUpperCase(), password });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.user.email, email);
  assert.equal(JSON.stringify(body).includes('password'), false);
  const setCookie = res.headers.getSetCookie()[0];
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Lax/i);
});

test('raw session token is never stored, only its hash', async () => {
  const res = await post(start(), '/login', { email, password });
  const token = cookieOf(res).split('=')[1];
  const raw = await pool.query('select 1 from sessions where token_hash = $1', [token]);
  const hashed = await pool.query('select 1 from sessions where token_hash = $1', [
    crypto.createHash('sha256').update(token).digest('hex'),
  ]);
  assert.equal(raw.rowCount, 0);
  assert.equal(hashed.rowCount, 1);
});

test('remembered sessions persist for 30 days and remain server-side revocable', async () => {
  const base = start();
  const res = await post(base, '/login', { email, password, rememberMe: true });
  assert.equal(res.status, 200);
  const token = cookieOf(res).split('=')[1];
  const setCookie = res.headers.getSetCookie()[0];
  assert.match(setCookie, /Max-Age=2592000/i);

  const session = await pool.query(
    `select expires_at > now() + interval '29 days' as remembered
       from sessions where token_hash = $1`,
    [crypto.createHash('sha256').update(token).digest('hex')]
  );
  assert.equal(session.rows[0].remembered, true);

  const out = await post(base, '/logout', undefined, { cookie: cookieOf(res) });
  assert.equal(out.status, 204);
  const me = await fetch(`${base}/api/v1/auth/me`, {
    headers: { cookie: cookieOf(res) },
  });
  assert.equal(me.status, 401);
});

test('rememberMe must be a boolean when supplied', async () => {
  const res = await post(start(), '/login', { email, password, rememberMe: 'yes' });
  assert.equal(res.status, 400);
});

test('/me needs a valid session', async () => {
  const base = start();
  assert.equal((await fetch(`${base}/api/v1/auth/me`)).status, 401);
  const cookie = cookieOf(await post(base, '/login', { email, password }));
  const me = await fetch(`${base}/api/v1/auth/me`, { headers: { cookie } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.email, email);
});

test('wrong password and unknown email give the same 401', async () => {
  const base = start();
  const a = await post(base, '/login', { email, password: 'wrong-password' });
  const b = await post(base, '/login', { email: 'nobody@example.com', password: 'wrong-password' });
  assert.equal(a.status, 401);
  assert.equal(b.status, 401);
  assert.deepEqual(await a.json(), await b.json());
});

test('logout invalidates the session server-side', async () => {
  const base = start();
  const cookie = cookieOf(await post(base, '/login', { email, password }));
  const out = await post(base, '/logout', undefined, { cookie });
  assert.equal(out.status, 204);
  const me = await fetch(`${base}/api/v1/auth/me`, { headers: { cookie } });
  assert.equal(me.status, 401);
});

test('state-changing request with a foreign Origin is refused', async () => {
  const res = await post(
    start(),
    '/login',
    { email, password },
    { origin: 'https://evil.example' }
  );
  assert.equal(res.status, 403);
});

test('login is rate limited', async () => {
  const base = start();
  let last;
  for (let i = 0; i < 11; i++)
    last = await post(base, '/login', { email, password: 'wrong-password' });
  assert.equal(last.status, 429);
});
