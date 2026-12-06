import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';

let server;
let origin;
const pushCalls = [];

before(async () => {
  server = createApp({
    pushService: {
      async subscribe(token, subscription) {
        pushCalls.push({ type: 'subscribe', token, subscription });
        return { subscribed: true };
      },
      async unsubscribe(token, endpoint) {
        pushCalls.push({ type: 'unsubscribe', token, endpoint });
      },
    },
  }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve()))
  );
});

test('anonymous QR/NFC visitors are limited to the menu, checkout and tracking flow', async () => {
  const menu = await fetch(`${origin}/r/cafe-vegas?table=table-token`, {
    redirect: 'manual',
  });
  assert.equal(menu.status, 200);
  assert.match(menu.headers.get('set-cookie'), /reservini_public_venue=cafe-vegas/);
  assert.match(menu.headers.get('set-cookie'), /HttpOnly/);

  const customerCookie = menu.headers.get('set-cookie').split(';', 1)[0];
  const headers = { cookie: customerCookie };
  const root = await fetch(`${origin}/`, { headers, redirect: 'manual' });
  assert.equal(root.status, 302);
  assert.equal(root.headers.get('location'), '/r/cafe-vegas');

  const checkout = await fetch(`${origin}/customer/order.html`, {
    headers,
    redirect: 'manual',
  });
  assert.equal(checkout.status, 200);

  const menuAlias = await fetch(`${origin}/customer/menu.html?slug=cafe-vegas&table=table-token`, {
    headers,
    redirect: 'manual',
  });
  assert.equal(menuAlias.status, 302);
  assert.equal(menuAlias.headers.get('location'), '/r/cafe-vegas?table=table-token');

  const tracking = await fetch(`${origin}/customer/track.html?token=secret`, {
    redirect: 'manual',
  });
  assert.equal(tracking.status, 200);

  const dashboard = await fetch(`${origin}/dashboard.html`, {
    headers,
    redirect: 'manual',
  });
  assert.equal(dashboard.status, 302);
  assert.equal(dashboard.headers.get('location'), '/r/cafe-vegas');
});

test('checkout and staff pages are not anonymously exposed without scanning a card', async () => {
  for (const page of ['/customer/order.html', '/dashboard.html', '/admin/platform.html']) {
    const response = await fetch(`${origin}${page}`, { redirect: 'manual' });
    assert.equal(response.status, 302, page);
    assert.equal(response.headers.get('location'), '/login.html', page);
  }

  const login = await fetch(`${origin}/login.html`, { redirect: 'manual' });
  assert.equal(login.status, 200);
});

test('public push subscriptions are scoped by the opaque order token', async () => {
  const token = 'private-order-token-that-is-long-enough-123456';
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/subscription-token',
    keys: { p256dh: 'public-key', auth: 'auth-key' },
  };
  const created = await fetch(`${origin}/api/v1/public/orders/${token}/push-subscriptions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ subscription }),
  });
  assert.equal(created.status, 201);
  assert.deepEqual(await created.json(), { subscribed: true });
  assert.deepEqual(pushCalls[0], { type: 'subscribe', token, subscription });

  const removed = await fetch(`${origin}/api/v1/public/orders/${token}/push-subscriptions`, {
    method: 'DELETE',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });
  assert.equal(removed.status, 204);
  assert.deepEqual(pushCalls[1], {
    type: 'unsubscribe',
    token,
    endpoint: subscription.endpoint,
  });

  const invalid = await fetch(`${origin}/api/v1/public/orders/short/push-subscriptions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ subscription }),
  });
  assert.equal(invalid.status, 404);
  assert.equal(pushCalls.length, 2);
});
