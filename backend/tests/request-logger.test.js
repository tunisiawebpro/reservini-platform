import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRequestPath } from '../src/middleware/requestLogger.js';

test('request logs redact public order tokens and scanned table tokens', () => {
  const orderToken = 'private-order-token-0123456789-abcdefghijk';
  const tableToken = 'private-table-token-0123456789-abcdefghijk';
  const path = sanitizeRequestPath(
    `/api/v1/public/orders/${orderToken}/push-subscriptions?token=${orderToken}&table=${tableToken}`
  );
  assert.equal(
    path,
    '/api/v1/public/orders/[redacted]/push-subscriptions?token=[redacted]&table=[redacted]'
  );
  assert.equal(path.includes(orderToken), false);
  assert.equal(path.includes(tableToken), false);
  assert.equal(
    sanitizeRequestPath(`/api/v1/public/restaurants/cafe-vegas/tables/${tableToken}`),
    '/api/v1/public/restaurants/cafe-vegas/tables/[redacted]'
  );
});

test('request path logging preserves non-sensitive menu routes', () => {
  assert.equal(
    sanitizeRequestPath('/api/v1/public/restaurants/cafe-vegas/menu?locale=fr'),
    '/api/v1/public/restaurants/cafe-vegas/menu?locale=fr'
  );
});
