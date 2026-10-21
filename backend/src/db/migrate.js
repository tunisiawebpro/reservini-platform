import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';
import { logger } from '../config/logger.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'migrations');
const LOCK_ID = 727274;

async function run() {
  const client = await pool.connect();
  try {
    await client.query('select pg_advisory_lock($1)', [LOCK_ID]);
    await client.query(`
      create table if not exists schema_migrations (
        filename text primary key,
        applied_at timestamptz not null default now()
      )`);
    const done = await client.query('select filename from schema_migrations');
    const applied = new Set(done.rows.map((r) => r.filename));
    const files = (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort();

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = (await fs.readFile(path.join(dir, file), 'utf8')).replace(/^\uFEFF/, '');
      try {
        await client.query('begin');
        await client.query(sql);
        await client.query('insert into schema_migrations (filename) values ($1)', [file]);
        await client.query('commit');
        logger.info({ file }, 'migration applied');
      } catch (err) {
        await client.query('rollback');
        throw err;
      }
    }
    logger.info({ count: files.length - applied.size }, 'migrations up to date');
  } finally {
    await client.query('select pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
    client.release();
    await pool.end();
  }
}

run().catch((err) => {
  logger.fatal({ err: err.message, stack: err.stack }, 'migration failed');
  process.exit(1);
});
