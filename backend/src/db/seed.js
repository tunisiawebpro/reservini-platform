import { pool } from './pool.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { hashPassword } from '../utils/password.js';

if (env.nodeEnv === 'production') {
  logger.error('refusing to seed demo data in production');
  process.exit(1);
}

const PASSWORD = process.env.SEED_PASSWORD ?? 'DevPassword123!';

async function seed() {
  const hash = await hashPassword(PASSWORD);
  const client = await pool.connect();
  try {
    await client.query('begin');

    const user = async (email, fullName, admin = false) =>
      (
        await client.query(
          `insert into users (email, password_hash, full_name, is_platform_admin)
         values ($1, $2, $3, $4)
         on conflict (email) do update
           set password_hash = excluded.password_hash, full_name = excluded.full_name
         returning id`,
          [email, hash, fullName, admin]
        )
      ).rows[0].id;

    const restaurant = async (slug, name) =>
      (
        await client.query(
          `insert into restaurants (slug, name, status) values ($1, $2, 'active')
         on conflict (slug) do update set name = excluded.name, status = 'active'
         returning id`,
          [slug, name]
        )
      ).rows[0].id;

    const member = (rid, uid, role) =>
      client.query(
        `insert into restaurant_members (restaurant_id, user_id, role) values ($1, $2, $3)
         on conflict (restaurant_id, user_id) do update set role = excluded.role, active = true`,
        [rid, uid, role]
      );

    const a = await restaurant('demo-cafe-a', 'Demo Cafe A');
    const b = await restaurant('demo-cafe-b', 'Demo Cafe B');
    await member(a, await user('owner-a@demo.local', 'Owner A'), 'owner');
    await member(a, await user('staff-a@demo.local', 'Staff A'), 'staff');
    await member(b, await user('owner-b@demo.local', 'Owner B'), 'owner');
    await user('admin@demo.local', 'Platform Admin', true);

    await client.query('commit');
    logger.info('seeded demo-cafe-a and demo-cafe-b');
    logger.info(
      { password: PASSWORD },
      'dev logins: owner-a@demo.local, staff-a@demo.local, owner-b@demo.local, admin@demo.local'
    );
  } catch (err) {
    await client.query('rollback');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((err) => {
  logger.fatal({ err: err.message, stack: err.stack }, 'seed failed');
  process.exit(1);
});
