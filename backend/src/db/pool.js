import pg from 'pg';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export const pool = new pg.Pool({
  connectionString: env.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 3000,
});

pool.on('error', (err) => {
  logger.error({ err: err.message, stack: err.stack }, 'unexpected PostgreSQL pool error');
});

export async function checkConnection() {
  await pool.query('select 1');
}
