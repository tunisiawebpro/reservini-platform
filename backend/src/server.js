import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { createApp } from './app.js';
import { pool } from './db/pool.js';

const server = createApp().listen(env.port, () => {
  logger.info({ port: env.port, env: env.nodeEnv }, 'API listening');
});

// Drains in-flight requests before closing the database pool, so a rolling
// deploy does not cut a request that is already writing to Postgres.
let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'shutting down');

  const force = setTimeout(() => {
    logger.error('graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, 10_000);
  force.unref();

  server.close(async (err) => {
    if (err) logger.error({ err: err.message }, 'error while closing server');
    try {
      await pool.end();
      logger.info('shutdown complete');
      clearTimeout(force);
      process.exit(err ? 1 : 0);
    } catch (poolErr) {
      logger.error({ err: poolErr.message }, 'error while closing database pool');
      process.exit(1);
    }
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error(
    { reason: reason instanceof Error ? reason.message : String(reason) },
    'unhandled rejection'
  );
});

process.on('uncaughtException', (err) => {
  logger.fatal({ err: err.message, stack: err.stack }, 'uncaught exception');
  process.exit(1);
});
