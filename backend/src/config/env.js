import 'dotenv/config';

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? '',
  appOrigin: process.env.APP_ORIGIN ?? 'http://localhost:3000',
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS ?? 12),
  loginRateLimit: Number(process.env.LOGIN_RATE_LIMIT ?? 10),
};
