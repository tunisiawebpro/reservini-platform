import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/tenant.js';
import { orderEvents } from '../../events/orderEvents.js';
import { handler } from '../../utils/http.js';

const READ = ['owner', 'manager', 'staff', 'kitchen'];

export function ordersStreamRouter({ heartbeatMs = 25_000 } = {}) {
  const router = Router();

  router.get(
    '/restaurants/:slug/orders/stream',
    requireAuth,
    requireRole(...READ),
    handler(async (req, res) => {
      const restaurantId = req.tenant.id;

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');

      // Send an initial comment to keep the connection alive and confirm the stream.
      res.write(': connected\n\n');
      const heartbeat = setInterval(() => {
        if (!res.writableEnded) res.write(': keep-alive\n\n');
      }, heartbeatMs);

      const handlerFor = (type) => (ev) => {
        if (ev.restaurantId !== restaurantId) return;
        res.write(
          `data: ${JSON.stringify({ type, order: ev.order, timestamp: ev.timestamp })}\n\n`
        );
      };
      const onCreated = handlerFor('order_created');
      const onUpdated = handlerFor('order_updated');
      orderEvents.on('order_created', onCreated);
      orderEvents.on('order_updated', onUpdated);
      const cleanup = () => {
        clearInterval(heartbeat);
        orderEvents.off('order_created', onCreated);
        orderEvents.off('order_updated', onUpdated);
      };

      res.on('close', cleanup);
      res.on('error', cleanup);
    })
  );

  return router;
}
