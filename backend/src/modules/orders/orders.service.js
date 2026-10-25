import crypto from 'node:crypto';
import { pool } from '../../db/pool.js';
import { orderEvents } from '../../events/orderEvents.js';
import { AppError } from '../../utils/AppError.js';
import { fail, isUuid } from '../../utils/validate.js';
import { notFoundError } from '../../utils/http.js';
import { fromMillimes, priceOrder, toBasisPoints, toMillimes } from './pricing.js';

function text(value, field, max, required) {
  if (value === undefined || value === null) {
    if (required) fail(`${field} is required`);
    return null;
  }
  if (typeof value !== 'string') fail(`${field} must be a string`);
  const t = value.trim();
  if (!t) {
    if (required) fail(`${field} is required`);
    return null;
  }
  if (t.length > max) fail(`${field} must be at most ${max} characters`);
  return t;
}

export function parseOrderInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    fail('Request body must be a JSON object');

  const orderType = body.orderType;
  if (orderType !== 'dine_in' && orderType !== 'takeaway')
    fail('orderType must be dine_in or takeaway');

  let tableToken = null;
  if (orderType === 'dine_in') {
    tableToken = body.tableToken;
    if (typeof tableToken !== 'string' || tableToken.length < 32 || tableToken.length > 100) {
      fail('tableToken is required for dine_in orders');
    }
  }

  const customerName = text(body.customerName, 'customerName', 80, orderType === 'takeaway');
  const customerPhone = text(body.customerPhone, 'customerPhone', 30, false);
  if (customerPhone && !/^[0-9+()\-\s.]{6,30}$/.test(customerPhone))
    fail('customerPhone is not valid');
  const notes = text(body.notes, 'notes', 500, false);

  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 50) {
    fail('items must contain between 1 and 50 entries');
  }
  const items = body.items.map((raw, i) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      fail(`items[${i}] must be an object`);
    if (!isUuid(raw.productId)) fail(`items[${i}].productId is invalid`);
    if (!Number.isInteger(raw.quantity) || raw.quantity < 1 || raw.quantity > 99) {
      fail(`items[${i}].quantity must be an integer between 1 and 99`);
    }
    const optionIds = raw.optionIds ?? [];
    if (!Array.isArray(optionIds) || optionIds.length > 20 || !optionIds.every(isUuid)) {
      fail(`items[${i}].optionIds must be an array of up to 20 valid ids`);
    }
    const normalized = optionIds.map((id) => id.toLowerCase());
    if (new Set(normalized).size !== normalized.length)
      fail(`items[${i}].optionIds must not contain duplicates`);
    return {
      productId: raw.productId.toLowerCase(),
      quantity: raw.quantity,
      optionIds: normalized.sort(),
      notes: text(raw.notes, `items[${i}].notes`, 200, false),
    };
  });

  return { orderType, tableToken, customerName, customerPhone, notes, items };
}

export async function getOrderView(db, orderId) {
  const o = (
    await db.query(
      `select o.id, o.order_number, o.public_token, o.order_type, o.table_label, o.status,
            o.payment_status, o.currency, o.subtotal::text as subtotal,
            o.service_charge::text as service_charge, o.tax_total::text as tax_total,
            o.total::text as total, o.created_at, r.slug, r.name as restaurant_name
       from orders o join restaurants r on r.id = o.restaurant_id
      where o.id = $1`,
      [orderId]
    )
  ).rows[0];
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

  return {
    orderNumber: o.order_number,
    publicToken: o.public_token,
    status: o.status,
    paymentStatus: o.payment_status,
    orderType: o.order_type,
    tableLabel: o.table_label,
    currency: o.currency,
    subtotal: o.subtotal,
    serviceCharge: o.service_charge,
    taxTotal: o.tax_total,
    total: o.total,
    createdAt: o.created_at,
    restaurant: { slug: o.slug, name: o.restaurant_name },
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
  };
}

const unprocessable = (code, message, details) => new AppError(422, code, message, details);

export async function createOrder(slug, idemKey, input) {
  const requestHash = crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');
  const client = await pool.connect();
  try {
    await client.query('begin');

    const found = await client.query(
      `select r.id, s.currency, s.dine_in_enabled, s.takeaway_enabled, s.accepting_orders,
              s.service_charge_rate::text as service_rate, s.tax_rate::text as tax_rate
         from restaurants r
         join restaurant_settings s on s.restaurant_id = r.id
        where r.slug = $1 and r.status = 'active'`,
      [slug]
    );
    const restaurant = found.rows[0];
    if (!restaurant) throw notFoundError();
    const rid = restaurant.id;

    // Serialises concurrent requests that carry the same idempotency key.
    await client.query('select pg_advisory_xact_lock(hashtextextended($1::text, 0))', [
      `${rid}:${idemKey}`,
    ]);
    const existing = await client.query(
      'select request_hash, order_id from idempotency_keys where restaurant_id = $1 and key = $2',
      [rid, idemKey]
    );
    if (existing.rows[0]) {
      if (existing.rows[0].request_hash !== requestHash) {
        throw unprocessable(
          'idempotency_key_reused',
          'This Idempotency-Key was already used with a different order'
        );
      }
      const order = await getOrderView(client, existing.rows[0].order_id);
      await client.query('commit');
      orderEvents.emit('order_created', {
        restaurantId: rid,
        order,
        timestamp: new Date().toISOString(),
      });
      return { order, replayed: true };
    }

    if (!restaurant.accepting_orders) {
      throw unprocessable('ordering_closed', 'This restaurant is not accepting orders right now');
    }
    const modeEnabled =
      input.orderType === 'dine_in' ? restaurant.dine_in_enabled : restaurant.takeaway_enabled;
    if (!modeEnabled)
      throw unprocessable('order_type_disabled', 'This order type is not available');

    let table = null;
    if (input.orderType === 'dine_in') {
      const t = await client.query(
        'select id, label from tables where restaurant_id = $1 and token = $2 and archived_at is null',
        [rid, input.tableToken]
      );
      table = t.rows[0];
      if (!table) throw unprocessable('invalid_table', 'This table link is not valid');
    }

    const productIds = [...new Set(input.items.map((i) => i.productId))];
    const products = await client.query(
      `select id, name, price::text as price, available from products
        where restaurant_id = $1 and archived_at is null and id = any($2::uuid[])`,
      [rid, productIds]
    );
    const groups = await client.query(
      `select id, product_id, name, min_select, max_select from product_option_groups
        where restaurant_id = $1 and product_id = any($2::uuid[])`,
      [rid, productIds]
    );
    const options = await client.query(
      `select id, group_id, name, price_delta::text as price_delta, available from product_options
        where restaurant_id = $1 and group_id = any($2::uuid[])`,
      [rid, groups.rows.map((g) => g.id)]
    );
    const productById = new Map(products.rows.map((p) => [p.id, p]));
    const groupById = new Map(groups.rows.map((g) => [g.id, g]));
    const optionById = new Map(options.rows.map((o) => [o.id, o]));

    const lines = input.items.map((item) => {
      const product = productById.get(item.productId);
      if (!product || !product.available) {
        throw unprocessable('product_unavailable', 'A product in your cart is not available', {
          productId: item.productId,
        });
      }
      const counts = new Map();
      const optionRows = [];
      let optionsUnit = 0n;
      for (const optionId of item.optionIds) {
        const option = optionById.get(optionId);
        const group = option ? groupById.get(option.group_id) : null;
        if (!option || !group || group.product_id !== product.id) {
          throw unprocessable('invalid_option', 'An option does not belong to this product', {
            productId: product.id,
            optionId,
          });
        }
        if (!option.available) {
          throw unprocessable('option_unavailable', 'An option in your cart is not available', {
            productId: product.id,
            optionId,
          });
        }
        counts.set(group.id, (counts.get(group.id) ?? 0) + 1);
        optionsUnit += toMillimes(option.price_delta);
        optionRows.push({
          groupName: group.name,
          optionName: option.name,
          priceDelta: option.price_delta,
        });
      }
      for (const group of groups.rows.filter((g) => g.product_id === product.id)) {
        const n = counts.get(group.id) ?? 0;
        if (n < group.min_select || n > group.max_select) {
          throw unprocessable(
            'invalid_option_selection',
            `Choose between ${group.min_select} and ${group.max_select} option(s) for "${group.name}"`,
            { productId: product.id, groupId: group.id }
          );
        }
      }
      return {
        product,
        item,
        unit: toMillimes(product.price),
        optionsUnit,
        quantity: item.quantity,
        optionRows,
      };
    });

    const priced = priceOrder(lines, {
      serviceBps: toBasisPoints(restaurant.service_rate),
      taxBps: toBasisPoints(restaurant.tax_rate),
    });

    const counter = await client.query(
      `insert into restaurant_counters (restaurant_id, last_order_number) values ($1, 1)
       on conflict (restaurant_id)
       do update set last_order_number = restaurant_counters.last_order_number + 1
       returning last_order_number`,
      [rid]
    );
    const orderNumber = counter.rows[0].last_order_number;

    const inserted = await client.query(
      `insert into orders
         (restaurant_id, order_number, public_token, order_type, table_id, table_label,
          customer_name, customer_phone, notes, currency, subtotal, service_charge, tax_total, total)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       returning id`,
      [
        rid,
        orderNumber,
        crypto.randomBytes(32).toString('base64url'),
        input.orderType,
        table?.id ?? null,
        table?.label ?? null,
        input.customerName,
        input.customerPhone,
        input.notes,
        restaurant.currency,
        fromMillimes(priced.subtotal),
        fromMillimes(priced.serviceCharge),
        fromMillimes(priced.taxTotal),
        fromMillimes(priced.total),
      ]
    );
    const orderId = inserted.rows[0].id;

    for (const [index, l] of lines.entries()) {
      const row = await client.query(
        `insert into order_items
           (restaurant_id, order_id, product_id, product_name, unit_price, options_unit_total,
            quantity, line_total, notes, position)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning id`,
        [
          rid,
          orderId,
          l.product.id,
          l.product.name,
          l.product.price,
          fromMillimes(l.optionsUnit),
          l.quantity,
          fromMillimes(priced.lines[index].lineTotal),
          l.item.notes,
          index,
        ]
      );
      for (const o of l.optionRows) {
        await client.query(
          `insert into order_item_options (restaurant_id, order_item_id, group_name, option_name, price_delta)
           values ($1, $2, $3, $4, $5)`,
          [rid, row.rows[0].id, o.groupName, o.optionName, o.priceDelta]
        );
      }
    }

    await client.query(
      `insert into order_events (restaurant_id, order_id, event_type, from_status, to_status)
       values ($1, $2, 'created', null, 'pending')`,
      [rid, orderId]
    );
    await client.query(
      `insert into idempotency_keys (restaurant_id, key, request_hash, order_id) values ($1, $2, $3, $4)`,
      [rid, idemKey, requestHash, orderId]
    );

    await client.query('commit');
    orderEvents.emit('order_created', {
      restaurantId: rid,
      order: await getOrderView(client, orderId),
      timestamp: new Date().toISOString(),
    });
    return { order: await getOrderView(client, orderId), replayed: false };
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
