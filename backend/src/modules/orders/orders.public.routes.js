import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { pool } from '../../db/pool.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { handler, notFoundError } from '../../utils/http.js';
import { createOrder, getOrderView, parseOrderInput } from './orders.service.js';
import { orderPushService } from './order-push.service.js';

const KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;

export function publicOrdersRouter({ orderRateLimit, pushService = orderPushService } = {}) {
  const router = Router();

  const orderLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: orderRateLimit ?? env.orderRateLimit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) =>
      next(new AppError(429, 'too_many_requests', 'Too many orders, try again later')),
  });
  const pushLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) =>
      next(new AppError(429, 'too_many_requests', 'Too many notification requests')),
  });

  router.get('/push/vapid-public-key', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({
      enabled: env.webPush.enabled,
      publicKey: env.webPush.enabled ? env.webPush.publicKey : null,
    });
  });

  router.post(
    '/restaurants/:slug/orders',
    orderLimiter,
    handler(async (req, res) => {
      const key = req.get('Idempotency-Key');
      if (!key || !KEY_RE.test(key)) {
        throw new AppError(
          400,
          'validation_error',
          'Idempotency-Key header is required (8-128 characters: letters, digits, - and _)'
        );
      }
      const input = parseOrderInput(req.body);
      const { order, replayed } = await createOrder(req.params.slug, key, input);
      res.status(replayed ? 200 : 201).json({ order, replayed });
    })
  );

  router.get(
    '/orders/:publicToken',
    handler(async (req, res) => {
      const token = req.params.publicToken;
      if (typeof token !== 'string' || token.length < 32 || token.length > 100)
        throw notFoundError();
      const found = await pool.query('select id from orders where public_token = $1', [token]);
      if (!found.rows[0]) throw notFoundError();
      res.set('Cache-Control', 'no-store');
      res.json({ order: await getOrderView(pool, found.rows[0].id) });
    })
  );

  router.post(
    '/orders/:publicToken/push-subscriptions',
    pushLimiter,
    handler(async (req, res) => {
      const token = req.params.publicToken;
      if (typeof token !== 'string' || token.length < 32 || token.length > 100) {
        throw notFoundError();
      }
      res.status(201).json(await pushService.subscribe(token, req.body?.subscription));
    })
  );

  router.delete(
    '/orders/:publicToken/push-subscriptions',
    pushLimiter,
    handler(async (req, res) => {
      const token = req.params.publicToken;
      if (typeof token !== 'string' || token.length < 32 || token.length > 100) {
        throw notFoundError();
      }
      await pushService.unsubscribe(token, req.body?.endpoint);
      res.status(204).end();
    })
  );

  return router;
}
