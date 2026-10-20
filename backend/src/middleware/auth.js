import { AppError } from '../utils/AppError.js';
import { env } from '../config/env.js';
import { findSession } from '../modules/auth/session.service.js';

export const COOKIE_NAME = 'sid';

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export async function loadSession(req, res, next) {
  try {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME] ?? null;
    req.sessionToken = token;
    req.user = token ? await findSession(token) : null;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req, res, next) {
  if (!req.user) return next(new AppError(401, 'unauthenticated', 'Authentication required'));
  next();
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function checkOrigin(req, res, next) {
  const origin = req.headers.origin;
  if (!SAFE_METHODS.has(req.method) && origin && origin !== env.appOrigin) {
    return next(new AppError(403, 'forbidden_origin', 'Origin not allowed'));
  }
  next();
}
