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

async function failsWith(promise, code) {
  await assert.rejects(promise, (err) => err.code === code);
}

const addRestaurant = (c, slug) =>
  c.query(`insert into restaurants (slug, name) values ($1, 'Test') returning id`, [slug]);
const addUser = (c, email) =>
  c.query(
    `insert into users (email, password_hash, full_name) values ($1, 'x', 'T') returning id`,
    [email]
  );

test('migration 001 is recorded', async () => {
  const r = await pool.query(
    `select 1 from schema_migrations where filename = '001_init_tenancy.sql'`
  );
  assert.equal(r.rowCount, 1);
});

test('duplicate restaurant slug is rejected', () =>
  inRolledBackTx(async (c) => {
    await addRestaurant(c, 'cafe-a');
    await failsWith(addRestaurant(c, 'cafe-a'), '23505');
  }));

test('invalid slug format is rejected', () =>
  inRolledBackTx(async (c) => {
    await failsWith(addRestaurant(c, 'Bad Slug!'), '23514');
  }));

test('email must be lowercase', () =>
  inRolledBackTx(async (c) => {
    await failsWith(addUser(c, 'Upper@Example.com'), '23514');
  }));

test('duplicate email is rejected', () =>
  inRolledBackTx(async (c) => {
    await addUser(c, 'a@example.com');
    await failsWith(addUser(c, 'a@example.com'), '23505');
  }));

test('invalid member role is rejected', () =>
  inRolledBackTx(async (c) => {
    const r = (await addRestaurant(c, 'cafe-b')).rows[0];
    const u = (await addUser(c, 'b@example.com')).rows[0];
    await failsWith(
      c.query(
        `insert into restaurant_members (restaurant_id, user_id, role) values ($1, $2, 'god')`,
        [r.id, u.id]
      ),
      '23514'
    );
  }));

test('a user cannot join the same restaurant twice', () =>
  inRolledBackTx(async (c) => {
    const r = (await addRestaurant(c, 'cafe-c')).rows[0];
    const u = (await addUser(c, 'c@example.com')).rows[0];
    const q = `insert into restaurant_members (restaurant_id, user_id, role) values ($1, $2, 'staff')`;
    await c.query(q, [r.id, u.id]);
    await failsWith(c.query(q, [r.id, u.id]), '23505');
  }));

test('a restaurant with members cannot be deleted', () =>
  inRolledBackTx(async (c) => {
    const r = (await addRestaurant(c, 'cafe-d')).rows[0];
    const u = (await addUser(c, 'd@example.com')).rows[0];
    await c.query(
      `insert into restaurant_members (restaurant_id, user_id, role) values ($1, $2, 'owner')`,
      [r.id, u.id]
    );
    await failsWith(c.query('delete from restaurants where id = $1', [r.id]), '23503');
  }));
