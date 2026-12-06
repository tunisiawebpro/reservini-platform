import { pool } from '../../db/pool.js';
import { orderEvents } from '../../events/orderEvents.js';
import { logger } from '../../config/logger.js';
import { AppError } from '../../utils/AppError.js';
import { notFoundError } from '../../utils/http.js';
import { ACTIONS, ORDER_STATUSES, PAYMENT_METHODS, TERMINAL_STATUSES } from './order-status.js';
import { orderPushService } from './order-push.service.js';

const badRequest = (code, message, details) => new AppError(400, code, message, details);
const conflict = (code, message, details) => new AppError(409, code, message, details);
const unprocessable = (code, message, details) => new AppError(422, code, message, details);

export const MAX_LIMIT = 100;
export const DEFAULT_LIMIT = 25;

const ORDER_COLS = `o.id, o.order_number, o.public_token, o.order_type, o.table_label, o.status,
       o.payment_status, o.payment_method, o.paid_at, o.currency,
       o.subtotal::text as subtotal, o.service_charge::text as service_charge,
       o.tax_total::text as tax_total, o.total::text as total,
       o.customer_name, o.customer_phone, o.notes, o.created_at, o.updated_at`;

function parseIntInt(raw, name, min, max, fallback) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw badRequest('validation_error', `${name} must be an integer between ${min} and ${max}`);
  }
  return n;
}

export function parseListQuery(query = {}) {
  const status = query.status;
  let statuses = null;
  if (status !== undefined && status !== null && status !== '') {
    const list = String(status)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!list.length) throw badRequest('validation_error', 'status must not be empty');
    for (const s of list) {
      if (!ORDER_STATUSES.includes(s)) {
        throw badRequest('validation_error', `Unknown status "${s}"`);
      }
    }
    statuses = [...new Set(list)];
  }

  let paymentStatus = null;
  if (
    query.paymentStatus !== undefined &&
    query.paymentStatus !== null &&
    query.paymentStatus !== ''
  ) {
    const v = String(query.paymentStatus).trim();
    if (!['unpaid', 'paid', 'voided'].includes(v)) {
      throw badRequest('validation_error', 'paymentStatus must be unpaid, paid or voided');
    }
    paymentStatus = v;
  }

  let orderType = null;
  if (query.orderType !== undefined && query.orderType !== null && query.orderType !== '') {
    const v = String(query.orderType).trim();
    if (!['dine_in', 'takeaway'].includes(v)) {
      throw badRequest('validation_error', 'orderType must be dine_in or takeaway');
    }
    orderType = v;
  }

  const limit = parseIntInt(query.limit, 'limit', 1, MAX_LIMIT, DEFAULT_LIMIT);
  const offset = parseIntInt(query.offset, 'offset', 0, 100000, 0);

  let from = null;
  let to = null;
  if (query.from !== undefined && query.from !== null && query.from !== '') {
    const d = new Date(String(query.from));
    if (Number.isNaN(d.getTime()))
      throw badRequest('validation_error', 'from must be a valid date');
    from = d;
  }
  if (query.to !== undefined && query.to !== null && query.to !== '') {
    const d = new Date(String(query.to));
    if (Number.isNaN(d.getTime())) throw badRequest('validation_error', 'to must be a valid date');
    to = d;
  }
  if (from && to && from > to) throw badRequest('validation_error', 'from must be before to');

  return { statuses, paymentStatus, orderType, limit, offset, from, to };
}

export function mapOrderRow(row) {
  return {
    id: row.id,
    orderNumber: row.order_number,
    publicToken: row.public_token,
    status: row.status,
    orderType: row.order_type,
    tableLabel: row.table_label,
    paymentStatus: row.payment_status,
    paymentMethod: row.payment_method,
    paidAt: row.paid_at,
    currency: row.currency,
    subtotal: row.subtotal,
    serviceCharge: row.service_charge,
    taxTotal: row.tax_total,
    total: row.total,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listOrders(restaurantId, filters) {
  const where = ['o.restaurant_id = $1'];
  const params = [restaurantId];

  if (filters.statuses) {
    params.push(filters.statuses);
    where.push(`o.status = any($${params.length}::text[])`);
  }
  if (filters.paymentStatus) {
    params.push(filters.paymentStatus);
    where.push(`o.payment_status = $${params.length}`);
  }
  if (filters.orderType) {
    params.push(filters.orderType);
    where.push(`o.order_type = $${params.length}`);
  }
  if (filters.from) {
    params.push(filters.from);
    where.push(`o.created_at >= $${params.length}`);
  }
  if (filters.to) {
    params.push(filters.to);
    where.push(`o.created_at <= $${params.length}`);
  }

  const limitParam = params.push(filters.limit);
  const offsetParam = params.push(filters.offset);

  const rows = await pool.query(
    `select ${ORDER_COLS}
       from orders o
      where ${where.join(' and ')}
      order by o.created_at desc, o.order_number desc
      limit $${limitParam} offset $${offsetParam}`,
    params
  );

  const counts = await pool.query(
    `select status, count(*)::int as n from orders where restaurant_id = $1 group by status`,
    [restaurantId]
  );

  const byStatus = Object.fromEntries(ORDER_STATUSES.map((s) => [s, 0]));
  for (const row of counts.rows) byStatus[row.status] = row.n;

  return {
    orders: rows.rows.map(mapOrderRow),
    counts: {
      byStatus,
      total: Object.values(byStatus).reduce((a, b) => a + b, 0),
    },
    limit: filters.limit,
    offset: filters.offset,
  };
}

// ---------- transitions ----------

// Locks the order row for the duration of the transaction so two staff members
// cannot move the same order at the same time.
async function loadOrderForUpdate(client, restaurantId, orderId) {
  const r = await client.query(
    `select id, order_number, status, payment_status, payment_method, paid_at,
            total::text as total, currency
       from orders
      where id = $1 and restaurant_id = $2
      for update`,
    [orderId, restaurantId]
  );
  return r.rows[0] ?? null;
}

export async function transitionOrder({ restaurantId, orderId, action, actorUserId, note }) {
  const spec = ACTIONS[action];
  if (!spec) throw badRequest('validation_error', `Unknown action "${action}"`);

  const client = await pool.connect();
  try {
    await client.query('begin');

    const order = await loadOrderForUpdate(client, restaurantId, orderId);
    if (!order) throw notFoundError();

    const from = Array.isArray(spec.from) ? spec.from : [spec.from];
    if (!from.includes(order.status)) {
      throw conflict('invalid_transition', `Cannot ${action} an order that is "${order.status}"`, {
        orderId,
        currentStatus: order.status,
        action,
        allowedFrom: from,
      });
    }

    const updated = await client.query(
      `update orders set status = $3 where id = $1 and restaurant_id = $2 returning status`,
      [orderId, restaurantId, spec.to]
    );
    if (!updated.rows[0]) throw notFoundError();

    await client.query(
      `insert into order_events (restaurant_id, order_id, event_type, from_status, to_status, actor_user_id, note)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [restaurantId, orderId, spec.event, order.status, spec.to, actorUserId, note ?? null]
    );

    await client.query('commit');
    const updatedOrder = await getStaffOrderView(pool, orderId);
    orderEvents.emit('order_updated', {
      restaurantId,
      order: updatedOrder,
      timestamp: new Date().toISOString(),
    });
    void orderPushService.notifyOrderStatus(orderId).catch((error) => {
      logger.error({ err: error, orderId }, 'Could not queue order status notification');
    });
    return { order: updatedOrder, from: order.status, to: spec.to };
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// ---------- payment ----------

export function parsePaymentInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('validation_error', 'Request body must be a JSON object');
  }
  const method = body.method;
  if (!PAYMENT_METHODS.includes(method)) {
    throw badRequest('validation_error', `method must be one of ${PAYMENT_METHODS.join(', ')}`);
  }
  let amount = null;
  if (body.amount !== undefined && body.amount !== null) {
    const s = typeof body.amount === 'number' ? String(body.amount) : body.amount;
    if (typeof s !== 'string' || !/^\d{1,9}(\.\d{1,3})?$/.test(s.trim())) {
      throw badRequest(
        'validation_error',
        'amount must be a non-negative amount with at most 3 decimals'
      );
    }
    amount = s.trim();
  }
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) || null : null;
  return { method, amount, note };
}

export async function recordPayment({ restaurantId, orderId, method, amount, note, actorUserId }) {
  const client = await pool.connect();
  try {
    await client.query('begin');

    const order = await loadOrderForUpdate(client, restaurantId, orderId);
    if (!order) throw notFoundError();

    if (order.payment_status === 'paid') {
      throw conflict('payment_already_recorded', 'This order is already paid', { orderId });
    }
    if (order.payment_status === 'voided') {
      throw conflict('payment_voided', 'The payment of this order was voided', { orderId });
    }
    if (TERMINAL_STATUSES.includes(order.status) && order.status !== 'completed') {
      throw conflict('order_not_payable', `A "${order.status}" order cannot be paid`, {
        orderId,
        status: order.status,
      });
    }

    // The recorded amount must match the order total.
    if (amount !== null && Number(amount) !== Number(order.total)) {
      throw unprocessable(
        'payment_amount_mismatch',
        `The amount must equal the order total (${order.total})`,
        { orderId, expected: order.total, received: amount }
      );
    }

    await client.query(
      `update orders
          set payment_status = 'paid', payment_method = $3, paid_at = now(), paid_by_user_id = $4
        where id = $1 and restaurant_id = $2`,
      [orderId, restaurantId, method, actorUserId]
    );

    await client.query(
      `insert into order_events (restaurant_id, order_id, event_type, from_status, to_status, actor_user_id, note)
       values ($1, $2, 'payment_recorded', $3, $3, $4, $5)`,
      [restaurantId, orderId, order.status, actorUserId, note ?? null]
    );

    await client.query('commit');
    const updatedOrder = await getStaffOrderView(pool, orderId);
    orderEvents.emit('order_updated', {
      restaurantId,
      order: updatedOrder,
      timestamp: new Date().toISOString(),
    });
    return updatedOrder;
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function voidPayment({ restaurantId, orderId, note, actorUserId }) {
  const client = await pool.connect();
  try {
    await client.query('begin');

    const order = await loadOrderForUpdate(client, restaurantId, orderId);
    if (!order) throw notFoundError();

    if (order.payment_status !== 'paid') {
      throw conflict('payment_not_recorded', 'This order has no payment to void', { orderId });
    }

    await client.query(
      `update orders
          set payment_status = 'voided', paid_at = null, paid_by_user_id = null
        where id = $1 and restaurant_id = $2`,
      [orderId, restaurantId]
    );

    await client.query(
      `insert into order_events (restaurant_id, order_id, event_type, from_status, to_status, actor_user_id, note)
       values ($1, $2, 'payment_voided', $3, $3, $4, $5)`,
      [restaurantId, orderId, order.status, actorUserId, note ?? null]
    );

    await client.query('commit');
    const updatedOrder = await getStaffOrderView(pool, orderId);
    orderEvents.emit('order_updated', {
      restaurantId,
      order: updatedOrder,
      timestamp: new Date().toISOString(),
    });
    return updatedOrder;
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// ---------- single order view ----------

export async function getStaffOrderView(db, orderId) {
  const o = (await db.query(`select ${ORDER_COLS} from orders o where o.id = $1`, [orderId]))
    .rows[0];
  if (!o) return null;

  const items = (
    await db.query(
      `select id, product_name, unit_price::text as unit_price,
            options_unit_total::text as options_unit_total, quantity,
            line_total::text as line_total, notes
       from order_items where order_id = $1 order by position`,
      [orderId]
    )
  ).rows;
  const opts = (
    await db.query(
      `select order_item_id, group_name, option_name, price_delta::text as price_delta
       from order_item_options where order_item_id = any($1::uuid[])
      order by group_name, option_name`,
      [items.map((i) => i.id)]
    )
  ).rows;
  const events = (
    await db.query(
      `select id, event_type, from_status, to_status, actor_user_id, note, created_at
       from order_events where order_id = $1 order by id`,
      [orderId]
    )
  ).rows;

  return {
    ...mapOrderRow(o),
    items: items.map((i) => ({
      name: i.product_name,
      quantity: i.quantity,
      unitPrice: i.unit_price,
      optionsUnitTotal: i.options_unit_total,
      lineTotal: i.line_total,
      notes: i.notes,
      options: opts
        .filter((x) => x.order_item_id === i.id)
        .map((x) => ({ group: x.group_name, name: x.option_name, priceDelta: x.price_delta })),
    })),
    events: events.map((e) => ({
      id: e.id,
      type: e.event_type,
      fromStatus: e.from_status,
      toStatus: e.to_status,
      actorUserId: e.actor_user_id,
      note: e.note,
      createdAt: e.created_at,
    })),
  };
}
