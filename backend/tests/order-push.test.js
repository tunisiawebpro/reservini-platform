import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createOrderPushService,
  parsePushEndpoint,
  parsePushSubscription,
} from '../src/modules/orders/order-push.service.js';

const endpoint = 'https://fcm.googleapis.com/fcm/send/subscription-token';
const subscription = {
  endpoint,
  keys: {
    p256dh: 'A'.repeat(43),
    auth: 'B'.repeat(22),
  },
};

test('push subscriptions accept supported HTTPS push providers and valid keys', () => {
  assert.deepEqual(parsePushSubscription(subscription), {
    endpoint,
    p256dh: 'A'.repeat(43),
    auth: 'B'.repeat(22),
  });
  assert.equal(
    parsePushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/secret'),
    'https://updates.push.services.mozilla.com/wpush/v2/secret'
  );
});

test('push subscriptions reject malformed keys and arbitrary destinations', () => {
  for (const unsafeEndpoint of [
    'http://fcm.googleapis.com/send/token',
    'https://fcm.googleapis.com.attacker.invalid/send/token',
    'https://127.0.0.1/send/token',
    'https://fcm.googleapis.com:444/send/token',
  ]) {
    assert.throws(() => parsePushEndpoint(unsafeEndpoint), /endpoint is not supported/);
  }
  assert.throws(
    () => parsePushSubscription({ ...subscription, keys: { p256dh: 'short', auth: 'short' } }),
    /p256dh key is invalid/
  );
});

test('subscription is bound to an existing active order and stored by endpoint hash', async () => {
  const queries = [];
  const database = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('select id, status from orders')) {
        return { rows: [{ id: 'order-1', status: 'preparing' }] };
      }
      if (sql.includes('select 1 from order_push_subscriptions')) {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('select count(*)')) {
        return { rows: [{ count: 0 }] };
      }
      return { rowCount: 1, rows: [] };
    },
  };
  const transport = {
    setVapidDetails: (...args) =>
      assert.deepEqual(args, ['mailto:help@example.com', 'public', 'private']),
  };
  const service = createOrderPushService({
    database,
    transport,
    configuration: {
      enabled: true,
      publicKey: 'public',
      privateKey: 'private',
      subject: 'mailto:help@example.com',
    },
  });

  assert.deepEqual(await service.subscribe('public-order-token', subscription), {
    subscribed: true,
  });
  assert.match(queries.at(-1).sql, /endpoint_hash/);
  assert.equal(queries.at(-1).params[0], 'order-1');
  assert.match(queries.at(-1).params[2], /^[a-f0-9]{64}$/);
});

test('push status changes send localized notifications and remove dead subscriptions', async () => {
  const queries = [];
  const notifications = [];
  const database = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('select o.public_token')) {
        return {
          rows: [
            {
              public_token: 'private-order-token',
              order_number: 14,
              status: 'preparing',
              locale: 'fr',
            },
          ],
        };
      }
      if (sql.includes('select endpoint, p256dh, auth')) {
        return {
          rows: [
            {
              endpoint,
              p256dh: subscription.keys.p256dh,
              auth: subscription.keys.auth,
            },
          ],
        };
      }
      return { rowCount: 1, rows: [] };
    },
  };
  const transport = {
    setVapidDetails() {},
    async sendNotification(...args) {
      notifications.push(args);
      const error = new Error('Subscription expired');
      error.statusCode = 410;
      throw error;
    },
  };
  const service = createOrderPushService({
    database,
    transport,
    configuration: {
      enabled: true,
      publicKey: 'public',
      privateKey: 'private',
      subject: 'mailto:help@example.com',
    },
    appOrigin: 'https://reservini.example',
    log: { error() {} },
  });

  await service.notifyOrderStatus('order-1');
  assert.equal(notifications.length, 1);
  const payload = JSON.parse(notifications[0][1]);
  assert.equal(payload.title, 'Commande #14');
  assert.equal(payload.body, 'Votre commande est en préparation.');
  assert.equal(
    payload.data.url,
    'https://reservini.example/customer/track.html?token=private-order-token'
  );
  assert.match(queries.at(-1).sql, /delete from order_push_subscriptions/);
});
