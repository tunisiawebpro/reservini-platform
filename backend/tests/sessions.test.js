import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db/pool.js';

after(async () => {
  await pool.end();
});

async function inRolledBackTx(fn) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    await fn(client);
  } finally {
    await client.query('rollback');
    client.release();
  }
}

const addUser = (c, email) =>
  c.query(
    `insert into users (email, password_hash, full_name) values ($1, 'x', 'T') returning id`,
    [email]
  );
const addSession = (c, userId, hash, interval) =>
  c.query(
    `insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + $3::interval)`,
    [hash, userId, interval]
  );

test('migration 002 is recorded', async () => {
  const r = await pool.query(`select 1 from schema_migrations where filename = '002_sessions.sql'`);
  assert.equal(r.rowCount, 1);
});

test('duplicate session token hash is rejected', () =>
  inRolledBackTx(async (c) => {
    const u = (await addUser(c, 's1@example.com')).rows[0];
    await addSession(c, u.id, 'hash-1', '1 day');
    await assert.rejects(addSession(c, u.id, 'hash-1', '1 day'), (e) => e.code === '23505');
  }));

test('session must expire in the future', () =>
  inRolledBackTx(async (c) => {
    const u = (await addUser(c, 's2@example.com')).rows[0];
    await assert.rejects(addSession(c, u.id, 'hash-2', '-1 hour'), (e) => e.code === '23514');
  }));
