import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/AppError.js';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;
const DAY_MS = 86400000;

const bad = (message) => new AppError(400, 'validation_error', message);

function parseDay(raw, name) {
  if (typeof raw !== 'string' || !DAY_RE.test(raw)) throw bad(`${name} must look like YYYY-MM-DD`);
  const t = Date.parse(`${raw}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== raw)
    throw bad(`${name} is not a valid date`);
  return t;
}

// Dates are calendar days in the venue timezone. Default: the last 30 days.
export function parseRange(query, timezone) {
  let { from, to } = query;
  if (to === undefined || to === '') {
    to = new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
  }
  if (from === undefined || from === '') {
    from = new Date(parseDay(to, 'to') - 29 * DAY_MS).toISOString().slice(0, 10);
  }
  const f = parseDay(from, 'from');
  const t = parseDay(to, 'to');
  if (f > t) throw bad('from must not be after to');
  if ((t - f) / DAY_MS + 1 > MAX_DAYS) throw bad(`The range must not exceed ${MAX_DAYS} days`);
  return { from, to };
}

const ratio = (part, whole) => (whole === 0 ? null : Math.round((part / whole) * 10000) / 10000);

export async function buildSummary(restaurantId, timezone, range) {
  const p = [restaurantId, timezone, range.from, range.to];
  const inRange = `o.restaurant_id = $1
    and o.created_at >= ($3::date)::timestamp at time zone $2
    and o.created_at < (($4::date + 1))::timestamp at time zone $2`;

  const [totals, byDay, byHour, top, prep] = await Promise.all([
    pool.query(
      `select count(*)::int as orders,
              count(*) filter (where o.status = 'completed')::int as completed,
              count(*) filter (where o.status = 'rejected')::int as rejected,
              count(*) filter (where o.status = 'cancelled')::int as cancelled,
              count(*) filter (where o.status in ('pending','accepted','preparing','ready'))::int as open,
              count(*) filter (where o.order_type = 'dine_in')::int as dine_in,
              count(*) filter (where o.order_type = 'takeaway')::int as takeaway,
              coalesce(sum(o.total) filter (where o.payment_status = 'paid'), 0)::numeric(12,3)::text as paid_revenue,
              coalesce(sum(o.total) filter (where o.status = 'completed'), 0)::numeric(12,3)::text as completed_sales,
              coalesce(avg(o.total) filter (where o.status = 'completed'), 0)::numeric(12,3)::text as average_order_value
         from orders o where ${inRange}`,
      p
    ),
    pool.query(
      `select to_char((o.created_at at time zone $2)::date, 'YYYY-MM-DD') as day,
              count(*)::int as orders,
              coalesce(sum(o.total) filter (where o.status = 'completed'), 0)::numeric(12,3)::text as completed_sales
         from orders o where ${inRange} group by 1 order by 1`,
      p
    ),
    pool.query(
      `select extract(hour from o.created_at at time zone $2)::int as hour, count(*)::int as orders
         from orders o where ${inRange} group by 1 order by 1`,
      p
    ),
    pool.query(
      `select i.product_id as "productId", max(i.product_name) as name,
              sum(i.quantity)::int as quantity, sum(i.line_total)::text as sales
         from order_items i
         join orders o on o.restaurant_id = i.restaurant_id and o.id = i.order_id
        where ${inRange} and o.status not in ('rejected', 'cancelled')
        group by i.product_id order by sum(i.quantity) desc, max(i.product_name) limit 10`,
      p
    ),
    pool.query(
      `select count(*)::int as samples,
              coalesce(round(avg(extract(epoch from (r.created_at - a.created_at)))), 0)::int as avg_seconds
         from orders o
         join order_events a on a.restaurant_id = o.restaurant_id and a.order_id = o.id and a.event_type = 'accepted'
         join order_events r on r.restaurant_id = o.restaurant_id and r.order_id = o.id and r.event_type = 'ready'
        where ${inRange}`,
      p
    ),
  ]);

  const t = totals.rows[0];
  return {
    range: { ...range, timezone },
    orders: {
      total: t.orders,
      completed: t.completed,
      rejected: t.rejected,
      cancelled: t.cancelled,
      open: t.open,
      dineIn: t.dine_in,
      takeaway: t.takeaway,
    },
    rates: {
      rejection: ratio(t.rejected, t.orders),
      cancellation: ratio(t.cancelled, t.orders),
      completion: ratio(t.completed, t.orders),
    },
    money: {
      paidRevenue: t.paid_revenue,
      completedSales: t.completed_sales,
      averageOrderValue: t.average_order_value,
    },
    byDay: byDay.rows.map((r) => ({
      day: r.day,
      orders: r.orders,
      completedSales: r.completed_sales,
    })),
    byHour: byHour.rows,
    topProducts: top.rows,
    preparationTime: {
      samples: prep.rows[0].samples,
      averageSeconds: prep.rows[0].samples ? prep.rows[0].avg_seconds : null,
    },
    notes: {
      paidRevenue: 'Total of orders recorded as paid by staff.',
      completedSales: 'Total of orders that reached the completed status.',
      averageOrderValue: 'Average total of completed orders.',
      topProducts: 'Quantities sold in orders that were not rejected or cancelled.',
      preparationTime:
        'Average time between accepted and ready, only for orders that have both events.',
      rates:
        'Fractions between 0 and 1 of all orders created in the range; null when there are no orders.',
    },
  };
}
