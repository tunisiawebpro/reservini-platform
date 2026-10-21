import { Router } from 'express';
import { pool } from '../../db/pool.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/tenant.js';
import { handler, idParam } from '../../utils/http.js';
import { AppError } from '../../utils/AppError.js';
import { isAction, rolesForAction } from './order-status.js';
import {
  getStaffOrderView,
  listOrders,
  parseListQuery,
  parsePaymentInput,
  recordPayment,
  transitionOrder,
  voidPayment,
} from './orders.staff.service.js';

const READ = ['owner', 'manager', 'staff', 'kitchen'];
const WRITE = ['owner', 'manager', 'staff'];

export function staffOrdersRouter() {
  const router = Router();
  const base = '/restaurants/:slug/orders';

  // ---------- listing ----------

  router.get(
    base,
    requireAuth,
    requireRole(...READ),
    handler(async (req, res) => {
      const filters = parseListQuery(req.query);
      res.json(await listOrders(req.tenant.id, filters));
    })
  );

  // ---------- single order ----------

  router.get(
    `${base}/:id`,
    requireAuth,
    requireRole(...READ),
    handler(async (req, res) => {
      const id = idParam(req);
      const found = await pool.query('select id from orders where id = $1 and restaurant_id = $2', [
        id,
        req.tenant.id,
      ]);
      if (!found.rows[0]) throw new AppError(404, 'not_found', 'Not found');
      res.json({ order: await getStaffOrderView(pool, id) });
    })
  );

  // ---------- payment ----------
  // Registered before the ":action" route so that "payment" is never
  // interpreted as a state-machine verb.

  router.post(
    `${base}/:id/payment`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const id = idParam(req);
      const { method, amount, note } = parsePaymentInput(req.body);
      const order = await recordPayment({
        restaurantId: req.tenant.id,
        orderId: id,
        method,
        amount,
        note,
        actorUserId: req.user.id,
      });
      res.json({ order });
    })
  );

  router.post(
    `${base}/:id/payment/void`,
    requireAuth,
    requireRole('owner', 'manager'),
    handler(async (req, res) => {
      const id = idParam(req);
      const body = req.body ?? {};
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) || null : null;
      const order = await voidPayment({
        restaurantId: req.tenant.id,
        orderId: id,
        note,
        actorUserId: req.user.id,
      });
      res.json({ order });
    })
  );

  // ---------- state machine ----------

  // Every member of the team may reach this route; the per-action role check
  // below decides who may run which verb (kitchen cannot reject or cancel).
  router.post(
    `${base}/:id/:action`,
    requireAuth,
    requireRole(...READ),
    handler(async (req, res) => {
      const id = idParam(req);
      const action = req.params.action;
      if (!isAction(action)) {
        throw new AppError(400, 'validation_error', `Unknown action "${action}"`);
      }
      const allowed = rolesForAction(action);
      if (!allowed.includes(req.tenant.role)) {
        throw new AppError(403, 'forbidden', 'Insufficient permissions');
      }
      const body = req.body ?? {};
      const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) || null : null;
      const result = await transitionOrder({
        restaurantId: req.tenant.id,
        orderId: id,
        action,
        actorUserId: req.user.id,
        note,
      });
      res.json(result);
    })
  );

  return router;
}
