import { pool } from '../src/db/pool.js';

// Removes leftovers from earlier failed test runs: restaurants whose settings
// row was deleted before the restaurant itself.
const orphans = await pool.query(
  `select r.id, r.slug
     from restaurants r
     left join restaurant_settings s on s.restaurant_id = r.id
    where s.restaurant_id is null
      and (r.slug like 'settings-%' or r.slug like 'stafford-%')`
);

for (const row of orphans.rows) {
  // order_events is append-only by design, so the trigger is disabled for
  // this cleanup only.
  await pool.query('alter table order_events disable trigger order_events_append_only');
  await pool.query('delete from order_events where restaurant_id = $1', [row.id]);
  await pool.query('alter table order_events enable trigger order_events_append_only');
  await pool.query('delete from order_item_options where restaurant_id = $1', [row.id]);
  await pool.query('delete from order_items where restaurant_id = $1', [row.id]);
  await pool.query('delete from idempotency_keys where restaurant_id = $1', [row.id]);
  await pool.query('delete from orders where restaurant_id = $1', [row.id]);
  await pool.query('delete from restaurant_counters where restaurant_id = $1', [row.id]);
  await pool.query('delete from product_options where restaurant_id = $1', [row.id]);
  await pool.query('delete from product_option_groups where restaurant_id = $1', [row.id]);
  await pool.query('delete from products where restaurant_id = $1', [row.id]);
  await pool.query('delete from categories where restaurant_id = $1', [row.id]);
  await pool.query('delete from tables where restaurant_id = $1', [row.id]);
  await pool.query('delete from restaurant_members where restaurant_id = $1', [row.id]);
  await pool.query('delete from restaurants where id = $1', [row.id]);
  console.log('removed orphan', row.slug);
}

console.log('cleaned', orphans.rowCount, 'orphans');
await pool.end();
