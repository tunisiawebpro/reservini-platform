import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/tenant.js';
import { orderEvents } from '../../events/orderEvents.js';
import { handler } from '../../utils/http.js';

const READ = ['owner', 'manager', 'staff', 'kitchen'];

export function ordersStreamRouter() {
  const router = Router();

  router.get(
    '/restaurants/:slug/orders/stream',
    requireAuth,
    requireRole(...READ),
    handler(async (req, res) => {
      const restaurantId = req.tenant.id;

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');

      // Send an initial comment to keep the connection alive and confirm the stream.
      res.write(': connected\n\n');

      const handleEvent = (ev) => {
        if (ev.restaurantId !== restaurantId) return;
        const payload = JSON.stringify({
          type: ev.type,
          order: ev.order,
          timestamp: ev.timestamp,
        });
        res.write(`data: ${payload}\n\n`);
      };

      orderEvents.on('order_created', handleEvent);
      orderEvents.on('order_updated', handleEvent);

      res.on('close', () => {
        orderEvents.off('order_created', handleEvent);
        orderEvents.off('order_updated', handleEvent);
      });

      res.on('error', () => {
        orderEvents.off('order_created', handleEvent);
        orderEvents.off('order_updated', handleEvent);
      });
    })
  );

  return router;
}
