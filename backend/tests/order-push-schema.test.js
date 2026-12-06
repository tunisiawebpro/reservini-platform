import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db/pool.js';

after(async () => {
  await pool.end();
});

test('migration 012 records order push subscriptions with cascading order cleanup', async () => {
  const migration = await pool.query(
    `select 1 from schema_migrations where filename = '012_order_push_subscriptions.sql'`
  );
  assert.equal(migration.rowCount, 1);

  const table = await pool.query(
    `select column_name
       from information_schema.columns
      where table_schema = current_schema()
        and table_name = 'order_push_subscriptions'`
  );
  assert.deepEqual(
    table.rows.map((row) => row.column_name).sort(),
    ['auth', 'created_at', 'endpoint', 'endpoint_hash', 'id', 'order_id', 'p256dh'].sort()
  );

  const constraint = await pool.query(
    `select confdeltype
       from pg_constraint
      where conrelid = 'order_push_subscriptions'::regclass
        and contype = 'f'`
  );
  assert.equal(constraint.rows.length, 1);
  assert.equal(constraint.rows[0].confdeltype, 'c');
});
