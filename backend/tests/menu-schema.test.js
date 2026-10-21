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

const failsWith = (promise, code) => assert.rejects(promise, (err) => err.code === code);

const restaurant = async (c, slug) =>
  (await c.query(`insert into restaurants (slug, name) values ($1, 'R') returning id`, [slug]))
    .rows[0].id;
const category = async (c, rid, slug) =>
  (
    await c.query(
      `insert into categories (restaurant_id, slug, name) values ($1, $2, 'C') returning id`,
      [rid, slug]
    )
  ).rows[0].id;
const product = async (c, rid, cid, slug, price = '5.000') =>
  (
    await c.query(
      `insert into products (restaurant_id, category_id, slug, name, price) values ($1, $2, $3, 'P', $4) returning id`,
      [rid, cid, slug, price]
    )
  ).rows[0].id;
const group = async (c, rid, pid, min = 0, max = 1) =>
  (
    await c.query(
      `insert into product_option_groups (restaurant_id, product_id, name, min_select, max_select)
     values ($1, $2, 'G', $3, $4) returning id`,
      [rid, pid, min, max]
    )
  ).rows[0].id;
const addTable = (c, rid, label, token) =>
  c.query(`insert into tables (restaurant_id, label, token) values ($1, $2, $3)`, [
    rid,
    label,
    token,
  ]);
const token = (seed) => seed.padEnd(43, 'x');

test('migration 003 is recorded', async () => {
  const r = await pool.query(
    `select 1 from schema_migrations where filename = '003_menu_and_tables.sql'`
  );
  assert.equal(r.rowCount, 1);
});

test('the same product slug is allowed in two different restaurants', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'ms-a');
    const b = await restaurant(c, 'ms-b');
    await product(c, a, await category(c, a, 'drinks'), 'coffee');
    await product(c, b, await category(c, b, 'drinks'), 'coffee');
  }));

test('duplicate product slug inside one restaurant is rejected', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'ms-c');
    const cat = await category(c, a, 'drinks');
    await product(c, a, cat, 'coffee');
    await failsWith(product(c, a, cat, 'coffee'), '23505');
  }));

test('a product cannot use another restaurant category (composite FK)', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'ms-d');
    const b = await restaurant(c, 'ms-e');
    const foreignCategory = await category(c, b, 'drinks');
    await failsWith(product(c, a, foreignCategory, 'coffee'), '23503');
  }));

test('negative price is rejected', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'ms-f');
    const cat = await category(c, a, 'drinks');
    await failsWith(product(c, a, cat, 'coffee', '-1.000'), '23514');
  }));

test('price keeps three decimals exactly (no floating point)', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'ms-g');
    const cat = await category(c, a, 'drinks');
    const pid = await product(c, a, cat, 'coffee', '12.345');
    const r = await c.query('select price::text as price from products where id = $1', [pid]);
    assert.equal(r.rows[0].price, '12.345');
  }));

test('an option group cannot attach to another restaurant product', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'ms-h');
    const b = await restaurant(c, 'ms-i');
    const foreignProduct = await product(c, b, await category(c, b, 'drinks'), 'coffee');
    await failsWith(group(c, a, foreignProduct), '23503');
  }));

test('option group max_select below min_select is rejected', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'ms-j');
    const pid = await product(c, a, await category(c, a, 'drinks'), 'coffee');
    await failsWith(group(c, a, pid, 3, 2), '23514');
  }));

test('an option cannot attach to another restaurant option group', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'ms-k');
    const b = await restaurant(c, 'ms-l');
    const pid = await product(c, b, await category(c, b, 'drinks'), 'coffee');
    const foreignGroup = await group(c, b, pid);
    await failsWith(
      c.query(
        `insert into product_options (restaurant_id, group_id, name) values ($1, $2, 'Extra')`,
        [a, foreignGroup]
      ),
      '23503'
    );
  }));

async function failsInSavepoint(c, run, code) {
  await c.query('savepoint sp');
  try {
    await assert.rejects(run(), (err) => err.code === code);
  } finally {
    await c.query('rollback to savepoint sp');
  }
}

test('table tokens are unique across all restaurants and must be long', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'ms-m');
    const b = await restaurant(c, 'ms-n');
    await addTable(c, a, 'T1', token('shared'));
    await failsInSavepoint(c, () => addTable(c, b, 'T1', token('shared')), '23505');
    await failsInSavepoint(c, () => addTable(c, b, 'T2', 'short'), '23514');
  }));

test('active table labels are unique, but an archived label can be reused', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'ms-o');
    await addTable(c, a, 'T1', token('one'));
    await failsInSavepoint(c, () => addTable(c, a, 'T1', token('two')), '23505');
    await c.query(
      `update tables set archived_at = now() where restaurant_id = $1 and label = 'T1'`,
      [a]
    );
    await addTable(c, a, 'T1', token('three'));
  }));

test('a category that still has products cannot be deleted', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'ms-p');
    const cat = await category(c, a, 'drinks');
    await product(c, a, cat, 'coffee');
    await failsWith(c.query('delete from categories where id = $1', [cat]), '23503');
  }));
