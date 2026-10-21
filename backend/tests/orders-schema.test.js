import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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

async function failsInSavepoint(c, run, code) {
  await c.query('savepoint sp');
  try {
    await assert.rejects(run(), (err) => err.code === code);
  } finally {
    await c.query('rollback to savepoint sp');
  }
}

const rand = () => crypto.randomBytes(4).toString('hex');
const tok = () => crypto.randomBytes(32).toString('base64url');

async function insert(c, tableName, row) {
  const cols = Object.keys(row);
  const marks = cols.map((_, i) => `$${i + 1}`).join(', ');
  const r = await c.query(
    `insert into ${tableName} (${cols.join(', ')}) values (${marks}) returning *`,
    Object.values(row)
  );
  return r.rows[0];
}

const restaurant = async (c, slug) =>
  (await c.query(`insert into restaurants (slug, name) values ($1, 'R') returning id`, [slug]))
    .rows[0].id;
const user = async (c) =>
  (
    await c.query(
      `insert into users (email, password_hash, full_name) values ($1, 'x', 'T') returning id`,
      [`u-${rand()}@example.com`]
    )
  ).rows[0].id;
const product = async (c, rid) => {
  const cat = (
    await c.query(
      `insert into categories (restaurant_id, slug, name) values ($1, 'drinks', 'C') returning id`,
      [rid]
    )
  ).rows[0].id;
  return (
    await c.query(
      `insert into products (restaurant_id, category_id, slug, name, price)
     values ($1, $2, 'coffee', 'P', '3.000') returning id`,
      [rid, cat]
    )
  ).rows[0].id;
};
const table = async (c, rid, label) =>
  (
    await c.query(
      `insert into tables (restaurant_id, label, token) values ($1, $2, $3) returning id`,
      [rid, label, tok()]
    )
  ).rows[0].id;

const addOrder = async (c, rid, over = {}) =>
  (
    await insert(c, 'orders', {
      restaurant_id: rid,
      order_number: 1,
      public_token: tok(),
      order_type: 'takeaway',
      subtotal: '10.000',
      total: '10.000',
      ...over,
    })
  ).id;

const addItem = async (c, rid, orderId, productId, over = {}) =>
  (
    await insert(c, 'order_items', {
      restaurant_id: rid,
      order_id: orderId,
      product_id: productId,
      product_name: 'Coffee',
      unit_price: '3.000',
      options_unit_total: '0.500',
      quantity: 2,
      line_total: '7.000',
      ...over,
    })
  ).id;

const addKey = (c, rid, key, orderId) =>
  insert(c, 'idempotency_keys', { restaurant_id: rid, key, request_hash: 'h', order_id: orderId });

test('migration 004 is recorded', async () => {
  const r = await pool.query(`select 1 from schema_migrations where filename = '004_orders.sql'`);
  assert.equal(r.rowCount, 1);
});

test('dine-in needs a table and takeaway must not have one', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-a');
    const t = await table(c, a, 'T1');
    await addOrder(c, a, {
      order_number: 1,
      order_type: 'dine_in',
      table_id: t,
      table_label: 'T1',
    });
    await failsInSavepoint(
      c,
      () => addOrder(c, a, { order_number: 2, order_type: 'dine_in' }),
      '23514'
    );
    await failsInSavepoint(
      c,
      () =>
        addOrder(c, a, { order_number: 3, order_type: 'takeaway', table_id: t, table_label: 'T1' }),
      '23514'
    );
  }));

test('an order cannot use a table of another restaurant (composite FK)', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-b');
    const b = await restaurant(c, 'od-c');
    const foreignTable = await table(c, b, 'T1');
    await failsInSavepoint(
      c,
      () => addOrder(c, a, { order_type: 'dine_in', table_id: foreignTable, table_label: 'T1' }),
      '23503'
    );
  }));

test('invalid order status, payment status and payment method are rejected', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-d');
    await failsInSavepoint(c, () => addOrder(c, a, { status: 'bogus' }), '23514');
    await failsInSavepoint(c, () => addOrder(c, a, { payment_status: 'bogus' }), '23514');
    await failsInSavepoint(c, () => addOrder(c, a, { payment_method: 'bitcoin' }), '23514');
  }));

test('a paid order needs paid_at and paid_by_user_id; a submitted order is unpaid by default', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-e');
    const u = await user(c);
    const fresh = await c.query('select payment_status, status from orders where id = $1', [
      await addOrder(c, a, { order_number: 1 }),
    ]);
    assert.equal(fresh.rows[0].payment_status, 'unpaid');
    assert.equal(fresh.rows[0].status, 'pending');
    await failsInSavepoint(
      c,
      () => addOrder(c, a, { order_number: 2, payment_status: 'paid' }),
      '23514'
    );
    await failsInSavepoint(
      c,
      () => addOrder(c, a, { order_number: 3, payment_status: 'paid', paid_at: new Date() }),
      '23514'
    );
    await addOrder(c, a, {
      order_number: 4,
      payment_status: 'paid',
      paid_at: new Date(),
      paid_by_user_id: u,
      payment_method: 'cash',
    });
  }));

test('totals must add up and amounts cannot be negative', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-f');
    await addOrder(c, a, {
      order_number: 1,
      subtotal: '10.000',
      service_charge: '1.000',
      tax_total: '0.500',
      total: '11.500',
    });
    await failsInSavepoint(
      c,
      () => addOrder(c, a, { order_number: 2, subtotal: '10.000', total: '11.000' }),
      '23514'
    );
    await failsInSavepoint(
      c,
      () => addOrder(c, a, { order_number: 3, subtotal: '-1.000', total: '-1.000' }),
      '23514'
    );
  }));

test('public tokens are globally unique and must be long', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-g');
    const b = await restaurant(c, 'od-h');
    const shared = tok();
    await addOrder(c, a, { public_token: shared });
    await failsInSavepoint(c, () => addOrder(c, b, { public_token: shared }), '23505');
    await failsInSavepoint(c, () => addOrder(c, b, { public_token: 'short' }), '23514');
  }));

test('order numbers are unique per restaurant but reusable across restaurants', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-i');
    const b = await restaurant(c, 'od-j');
    await addOrder(c, a, { order_number: 1 });
    await failsInSavepoint(c, () => addOrder(c, a, { order_number: 1 }), '23505');
    await addOrder(c, b, { order_number: 1 });
    await failsInSavepoint(c, () => addOrder(c, a, { order_number: 0 }), '23514');
  }));

test('order item amounts must be consistent', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-k');
    const orderId = await addOrder(c, a);
    const productId = await product(c, a);
    await addItem(c, a, orderId, productId);
    await failsInSavepoint(
      c,
      () => addItem(c, a, orderId, productId, { line_total: '6.000' }),
      '23514'
    );
    await failsInSavepoint(
      c,
      () => addItem(c, a, orderId, productId, { quantity: 0, line_total: '0.000' }),
      '23514'
    );
    await failsInSavepoint(
      c,
      () => addItem(c, a, orderId, productId, { quantity: 100, line_total: '350.000' }),
      '23514'
    );
  }));

test('order items cannot point to another restaurant order or product', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-l');
    const b = await restaurant(c, 'od-m');
    const orderA = await addOrder(c, a);
    const orderB = await addOrder(c, b);
    const productA = await product(c, a);
    const productB = await product(c, b);
    await addItem(c, a, orderA, productA);
    await failsInSavepoint(c, () => addItem(c, a, orderB, productA), '23503');
    await failsInSavepoint(c, () => addItem(c, a, orderA, productB), '23503');
  }));

test('order item options stay inside their restaurant and cannot be negative', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-n');
    const b = await restaurant(c, 'od-o');
    const itemA = await addItem(c, a, await addOrder(c, a), await product(c, a));
    await insert(c, 'order_item_options', {
      restaurant_id: a,
      order_item_id: itemA,
      group_name: 'Size',
      option_name: 'Large',
      price_delta: '0.500',
    });
    await failsInSavepoint(
      c,
      () =>
        insert(c, 'order_item_options', {
          restaurant_id: b,
          order_item_id: itemA,
          group_name: 'Size',
          option_name: 'Large',
        }),
      '23503'
    );
    await failsInSavepoint(
      c,
      () =>
        insert(c, 'order_item_options', {
          restaurant_id: a,
          order_item_id: itemA,
          group_name: 'Size',
          option_name: 'Large',
          price_delta: '-1.000',
        }),
      '23514'
    );
  }));

test('order events are append-only', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-p');
    const orderId = await addOrder(c, a);
    await insert(c, 'order_events', {
      restaurant_id: a,
      order_id: orderId,
      event_type: 'created',
      to_status: 'pending',
    });
    await failsInSavepoint(
      c,
      () => c.query(`update order_events set note = 'edited' where order_id = $1`, [orderId]),
      '55000'
    );
    await failsInSavepoint(
      c,
      () => c.query('delete from order_events where order_id = $1', [orderId]),
      '55000'
    );
    await failsInSavepoint(
      c,
      () =>
        insert(c, 'order_events', { restaurant_id: a, order_id: orderId, event_type: 'hacked' }),
      '23514'
    );
  }));

test('idempotency keys are unique per restaurant and bound to that restaurant orders', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-q');
    const b = await restaurant(c, 'od-r');
    const orderA = await addOrder(c, a);
    const orderB = await addOrder(c, b);
    await addKey(c, a, 'key-12345678', orderA);
    await failsInSavepoint(c, () => addKey(c, a, 'key-12345678', orderA), '23505');
    await addKey(c, b, 'key-12345678', orderB);
    await failsInSavepoint(c, () => addKey(c, a, 'key-short1', orderB), '23503');
    await failsInSavepoint(c, () => addKey(c, a, 'abc', orderA), '23514');
  }));

test('orders and referenced products and restaurants cannot be deleted', () =>
  inRolledBackTx(async (c) => {
    const a = await restaurant(c, 'od-s');
    const orderId = await addOrder(c, a);
    const productId = await product(c, a);
    await addItem(c, a, orderId, productId);
    await failsInSavepoint(
      c,
      () => c.query('delete from orders where id = $1', [orderId]),
      '23503'
    );
    await failsInSavepoint(
      c,
      () => c.query('delete from products where id = $1', [productId]),
      '23503'
    );
    await failsInSavepoint(c, () => c.query('delete from restaurants where id = $1', [a]), '23503');
  }));

test('migration 006 is recorded and a voided payment no longer needs a payer', () =>
  inRolledBackTx(async (c) => {
    const r = await c.query(
      `select 1 from schema_migrations where filename = '006_order_payment_void.sql'`
    );
    assert.equal(r.rowCount, 1);

    const a = await restaurant(c, 'od-void');
    // A voided payment has neither a payment date nor a payer.
    await addOrder(c, a, { order_number: 1, payment_status: 'voided' });
    // Only a "paid" order must carry the payment proof.
    await failsInSavepoint(
      c,
      () => addOrder(c, a, { order_number: 2, payment_status: 'paid' }),
      '23514'
    );
  }));
