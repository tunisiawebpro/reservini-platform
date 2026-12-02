import { pool } from '../src/db/pool.js';
import { env } from '../src/config/env.js';
import { hashPassword } from '../src/utils/password.js';

const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
const password = process.env.BOOTSTRAP_ADMIN_PASSWORD ?? '';
const fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'Platform Administrator';

async function bootstrapAdmin() {
  if (env.nodeEnv === 'test') throw new Error('Admin bootstrap is not allowed in test mode');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error('Set BOOTSTRAP_ADMIN_EMAIL to a valid email address');
  }
  if (password.length < 12 || password.length > 200) {
    throw new Error('Set BOOTSTRAP_ADMIN_PASSWORD to a password between 12 and 200 characters');
  }
  if (!fullName || fullName.length > 120) {
    throw new Error('BOOTSTRAP_ADMIN_NAME must be between 1 and 120 characters');
  }

  const client = await pool.connect();
  try {
    await client.query('begin');
    await client.query('select pg_advisory_xact_lock($1)', [72110301]);
    const existing = await client.query('select 1 from users where is_platform_admin limit 1');
    if (existing.rowCount)
      throw new Error('A platform admin already exists; bootstrap is one-time');

    const passwordHash = await hashPassword(password);
    await client.query(
      `insert into users (email, password_hash, full_name, is_platform_admin)
       values ($1, $2, $3, true)`,
      [email, passwordHash, fullName]
    );
    await client.query('commit');
    console.info(`Created initial platform admin ${email}. Remove the bootstrap credentials now.`);
  } catch (err) {
    try {
      await client.query('rollback');
    } catch (rollbackError) {
      console.error('Failed to roll back admin bootstrap transaction', rollbackError);
    }
    if (err.code === '23505' && err.constraint === 'users_email_key') {
      throw new Error('That email already belongs to an account; choose a different admin email', {
        cause: err,
      });
    }
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

bootstrapAdmin().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
