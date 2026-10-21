import pino from 'pino';
import { env } from './env.js';

const redact = {
  paths: [
    'req.headers.cookie',
    'req.headers.authorization',
    'req.headers["x-api-key"]',
    'password',
    '*.password',
    'passwordHash',
    '*.passwordHash',
  ],
  censor: '[redacted]',
};

// Structured JSON on stdout. No pretty-printer dependency so that production
// logs stay machine readable and the install stays small.
export const logger = pino({
  level: process.env.LOG_LEVEL ?? (env.nodeEnv === 'test' ? 'silent' : 'info'),
  redact,
  base: { service: 'restaurant-api' },
  timestamp: pino.stdTimeFunctions.isoTime,
});
