import crypto from 'node:crypto';
import * as webPush from 'web-push';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/AppError.js';
import { fail } from '../../utils/validate.js';
import { notFoundError } from '../../utils/http.js';
import { TERMINAL_STATUSES } from './order-status.js';

const ALLOWED_PUSH_HOSTS = new Set([
  'fcm.googleapis.com',
  'push.services.mozilla.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
]);
const MAX_SUBSCRIPTIONS_PER_ORDER = 5;
const endpointHash = (endpoint) => crypto.createHash('sha256').update(endpoint).digest('hex');

const COPY = Object.freeze({
  fr: {
    title: (number) => `Commande #${number}`,
    accepted: 'Le restaurant a accepté votre commande.',
    preparing: 'Votre commande est en préparation.',
    ready: 'Votre commande est prête.',
    completed: 'Votre commande est terminée. Bon appétit !',
    rejected: 'Le restaurant n’a pas pu accepter votre commande.',
    cancelled: 'Votre commande a été annulée.',
  },
  en: {
    title: (number) => `Order #${number}`,
    accepted: 'The restaurant accepted your order.',
    preparing: 'Your order is being prepared.',
    ready: 'Your order is ready.',
    completed: 'Your order is complete. Enjoy!',
    rejected: 'The restaurant could not accept your order.',
    cancelled: 'Your order was cancelled.',
  },
  ar: {
    title: (number) => `الطلب رقم ${number}`,
    accepted: 'قبل المطعم طلبك.',
    preparing: 'طلبك قيد التحضير.',
    ready: 'طلبك جاهز.',
    completed: 'اكتمل طلبك، شهية طيبة!',
    rejected: 'تعذّر على المطعم قبول طلبك.',
    cancelled: 'تم إلغاء طلبك.',
  },
});

export function parsePushEndpoint(value) {
  if (typeof value !== 'string' || value.length > 2048) {
    fail('subscription endpoint is invalid');
  }
  let endpoint;
  try {
    endpoint = new URL(value);
  } catch {
    fail('subscription endpoint is invalid');
  }
  const host = endpoint.hostname.toLowerCase();
  const allowed =
    ALLOWED_PUSH_HOSTS.has(host) ||
    host.endsWith('.push.services.mozilla.com') ||
    host.endsWith('.push.apple.com');
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.username ||
    endpoint.password ||
    (endpoint.port && endpoint.port !== '443') ||
    !allowed
  ) {
    fail('subscription endpoint is not supported');
  }
  return endpoint.href;
}

export function parsePushSubscription(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    fail('subscription must be an object');
  }
  const endpoint = parsePushEndpoint(value.endpoint);

  const keys = value.keys;
  if (!keys || typeof keys !== 'object' || Array.isArray(keys)) {
    fail('subscription keys are invalid');
  }
  if (typeof keys.p256dh !== 'string' || !/^[A-Za-z0-9_-]{20,200}$/.test(keys.p256dh)) {
    fail('subscription p256dh key is invalid');
  }
  if (typeof keys.auth !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(keys.auth)) {
    fail('subscription auth key is invalid');
  }

  return {
    endpoint,
    p256dh: keys.p256dh,
    auth: keys.auth,
  };
}

export function createOrderPushService({
  database = pool,
  transport = webPush,
  configuration = env.webPush,
  appOrigin = env.appOrigin,
  log = logger,
} = {}) {
  if (configuration.enabled) {
    transport.setVapidDetails(
      configuration.subject,
      configuration.publicKey,
      configuration.privateKey
    );
  }

  async function subscribe(publicToken, rawSubscription) {
    if (!configuration.enabled) {
      throw new AppError(503, 'push_unavailable', 'Browser notifications are not configured');
    }

    const subscription = parsePushSubscription(rawSubscription);
    const found = await database.query('select id, status from orders where public_token = $1', [
      publicToken,
    ]);
    if (!found.rows[0]) throw notFoundError();

    const { id: orderId, status } = found.rows[0];
    if (TERMINAL_STATUSES.includes(status)) {
      throw new AppError(409, 'order_finished', 'This order no longer sends notifications');
    }
    const hash = endpointHash(subscription.endpoint);
    const existing = await database.query(
      `select 1 from order_push_subscriptions
        where order_id = $1 and endpoint_hash = $2`,
      [orderId, hash]
    );
    if (!existing.rowCount) {
      const count = await database.query(
        'select count(*)::int as count from order_push_subscriptions where order_id = $1',
        [orderId]
      );
      if (count.rows[0].count >= MAX_SUBSCRIPTIONS_PER_ORDER) {
        throw new AppError(429, 'too_many_subscriptions', 'Too many notification devices');
      }
    }

    await database.query(
      `insert into order_push_subscriptions (order_id, endpoint, endpoint_hash, p256dh, auth)
       values ($1, $2, $3, $4, $5)
       on conflict (order_id, endpoint_hash)
       do update set p256dh = excluded.p256dh, auth = excluded.auth`,
      [orderId, subscription.endpoint, hash, subscription.p256dh, subscription.auth]
    );
    return { subscribed: true };
  }

  async function unsubscribe(publicToken, rawEndpoint) {
    const endpoint = parsePushEndpoint(rawEndpoint);
    await database.query(
      `delete from order_push_subscriptions s
        using orders o
        where s.order_id = o.id and o.public_token = $1 and s.endpoint = $2`,
      [publicToken, endpoint]
    );
  }

  async function notifyOrderStatus(orderId) {
    if (!configuration.enabled) return;

    const found = await database.query(
      `select o.public_token, o.order_number, o.status, s.locale
         from orders o
         join restaurant_settings s on s.restaurant_id = o.restaurant_id
        where o.id = $1`,
      [orderId]
    );
    const order = found.rows[0];
    if (!order) throw notFoundError();

    const subscriptions = await database.query(
      `select endpoint, p256dh, auth
         from order_push_subscriptions
        where order_id = $1`,
      [orderId]
    );
    const copy = COPY[order.locale] ?? COPY.fr;
    const payload = JSON.stringify({
      title: copy.title(order.order_number),
      body: copy[order.status] ?? copy.accepted,
      data: {
        url: new URL(
          `/customer/track.html?token=${encodeURIComponent(order.public_token)}`,
          appOrigin
        ).href,
      },
    });

    await Promise.all(
      subscriptions.rows.map(async (subscription) => {
        try {
          await transport.sendNotification(
            {
              endpoint: subscription.endpoint,
              keys: { p256dh: subscription.p256dh, auth: subscription.auth },
            },
            payload,
            { TTL: 86400, urgency: 'high' }
          );
        } catch (error) {
          if (error.statusCode === 404 || error.statusCode === 410) {
            await database.query(
              'delete from order_push_subscriptions where order_id = $1 and endpoint = $2',
              [orderId, subscription.endpoint]
            );
            return;
          }
          log.error(
            {
              orderId,
              endpointHost: new URL(subscription.endpoint).hostname,
              statusCode: error.statusCode,
            },
            'Could not deliver order status notification'
          );
        }
      })
    );

    if (TERMINAL_STATUSES.includes(order.status)) {
      await database.query('delete from order_push_subscriptions where order_id = $1', [orderId]);
    }
  }

  return { subscribe, unsubscribe, notifyOrderStatus };
}

export const orderPushService = createOrderPushService();
