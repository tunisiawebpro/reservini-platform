import 'dotenv/config';

const nodeEnv = process.env.NODE_ENV ?? 'development';
const databaseUrl = process.env.DATABASE_URL ?? '';
const appOrigin =
  process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL || 'http://localhost:3000';
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);

if (!Number.isSafeInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error('TRUST_PROXY_HOPS must be a non-negative integer');
}

if (nodeEnv === 'test' && !/_test(\?.*)?$/.test(databaseUrl)) {
  throw new Error(
    'Refusing to run in test mode: DATABASE_URL must point to a database whose name ends with _test'
  );
}

export const env = {
  nodeEnv,
  port: Number(process.env.PORT ?? 3000),
  databaseUrl,
  appOrigin,
  trustProxyHops,
  // A comma separated list of browser origins that may call the API. The
  // first entry stays the canonical origin used for CSRF origin checks.
  allowedOrigins: (process.env.APP_ORIGINS ?? appOrigin)
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS ?? 12),
  loginRateLimit: Number(process.env.LOGIN_RATE_LIMIT ?? 10),
  uploadDir: process.env.UPLOAD_DIR ?? 'uploads',
  orderRateLimit: Number(process.env.ORDER_RATE_LIMIT ?? 30),
  logLevel: process.env.LOG_LEVEL ?? undefined,
};
