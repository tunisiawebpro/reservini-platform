import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { pool } from '../../db/pool.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { COOKIE_NAME, requireAuth } from '../../middleware/auth.js';
import { createSession, deleteSession } from './session.service.js';

let dummyHash;
const getDummyHash = () => (dummyHash ??= hashPassword('not-a-real-password'));

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const publicUser = (u) => ({
  id: u.id,
  email: u.email,
  fullName: u.full_name,
  isPlatformAdmin: u.is_platform_admin,
});

const REMEMBERED_SESSION_TTL_HOURS = 30 * 24;

export function authRouter() {
  const router = Router();

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.loginRateLimit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) =>
      next(new AppError(429, 'too_many_requests', 'Too many attempts, try again later')),
  });

  router.post(
    '/login',
    loginLimiter,
    asyncHandler(async (req, res) => {
      const { email, password } = req.body ?? {};
      const rememberMe = req.body?.rememberMe;
      if (rememberMe !== undefined && typeof rememberMe !== 'boolean') {
        throw new AppError(400, 'validation_error', 'rememberMe must be a boolean');
      }
      if (
        typeof email !== 'string' ||
        typeof password !== 'string' ||
        !email ||
        email.length > 254 ||
        !password ||
        password.length > 200
      ) {
        throw new AppError(400, 'validation_error', 'Email and password are required');
      }

      const found = await pool.query(
        `select id, email, full_name, password_hash, is_platform_admin, status
         from users where email = $1`,
        [email.trim().toLowerCase()]
      );
      const user = found.rows[0];
      const ok = await verifyPassword(user?.password_hash ?? (await getDummyHash()), password);
      if (!user || user.status !== 'active' || !ok) {
        throw new AppError(401, 'invalid_credentials', 'Invalid email or password');
      }

      const ttlHours = rememberMe === true ? REMEMBERED_SESSION_TTL_HOURS : env.sessionTtlHours;
      const token = await createSession(user.id, req.headers['user-agent'], ttlHours);
      res.cookie(COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.nodeEnv === 'production',
        path: '/',
        maxAge: ttlHours * 3600 * 1000,
      });
      res.json({ user: publicUser(user) });
    })
  );

  router.post(
    '/logout',
    asyncHandler(async (req, res) => {
      if (req.sessionToken) await deleteSession(req.sessionToken);
      res.clearCookie(COOKIE_NAME, { path: '/' });
      res.status(204).end();
    })
  );

  router.get('/me', requireAuth, (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  return router;
}
