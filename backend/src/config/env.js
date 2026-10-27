import 'dotenv/config';

const nodeEnv = process.env.NODE_ENV ?? 'development';
const databaseUrl = process.env.DATABASE_URL ?? '';

if (nodeEnv === 'test' && !/_test(\?.*)?$/.test(databaseUrl)) {
  throw new Error(
    'Refusing to run in test mode: DATABASE_URL must point to a database whose name ends with _test'
  );
}

export const env = {
  nodeEnv,
  port: Number(process.env.PORT ?? 3000),
  databaseUrl,
  appOrigin: process.env.APP_ORIGIN ?? 'http://localhost:3000',
  // A comma separated list of browser origins that may call the API. The
  // first entry stays the canonical origin used for CSRF origin checks.
  allowedOrigins: (process.env.APP_ORIGINS ?? process.env.APP_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS ?? 12),
  loginRateLimit: Number(process.env.LOGIN_RATE_LIMIT ?? 10),
  uploadDir: process.env.UPLOAD_DIR ?? 'uploads',
  orderRateLimit: Number(process.env.ORDER_RATE_LIMIT ?? 30),
  logLevel: process.env.LOG_LEVEL ?? undefined,
};
