import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRate,
  fromMillimes,
  priceOrder,
  toBasisPoints,
  toMillimes,
} from '../src/modules/orders/pricing.js';

test('toMillimes parses exact amounts', () => {
  assert.equal(toMillimes('12.345'), 12345n);
  assert.equal(toMillimes('5'), 5000n);
  assert.equal(toMillimes('0.5'), 500n);
  assert.equal(toMillimes('0.000'), 0n);
});

test('toMillimes rejects invalid amounts', () => {
  for (const bad of ['1.2345', '-1', 'abc', '', '1,5', '1e3']) {
    assert.throws(() => toMillimes(bad), bad);
  }
});

test('fromMillimes formats three decimals', () => {
  assert.equal(fromMillimes(12345n), '12.345');
  assert.equal(fromMillimes(0n), '0.000');
  assert.equal(fromMillimes(5n), '0.005');
  assert.equal(fromMillimes(1000n), '1.000');
  assert.throws(() => fromMillimes(-1n));
});

test('addition is exact (no floating point drift)', () => {
  assert.equal(fromMillimes(toMillimes('0.100') + toMillimes('0.200')), '0.300');
  assert.equal(0.1 + 0.2 === 0.3, false);
});

test('rates round half up to the nearest millime', () => {
  assert.equal(toBasisPoints('0.0700'), 700n);
  assert.equal(applyRate(10000n, 700n), 700n);
  assert.equal(applyRate(1005n, 700n), 70n);
  assert.equal(applyRate(1n, 5000n), 1n);
  assert.equal(applyRate(0n, 700n), 0n);
});

test('priceOrder computes lines, service charge, tax and total', () => {
  const result = priceOrder(
    [
      { unit: 3000n, optionsUnit: 500n, quantity: 2 },
      { unit: 2000n, optionsUnit: 0n, quantity: 1 },
    ],
    { serviceBps: 1000n, taxBps: 700n }
  );
  assert.deepEqual(
    result.lines.map((l) => l.lineTotal),
    [7000n, 2000n]
  );
  assert.equal(result.subtotal, 9000n);
  assert.equal(result.serviceCharge, 900n);
  assert.equal(result.taxTotal, 693n);
  assert.equal(result.total, 10593n);
  assert.equal(fromMillimes(result.total), '10.593');
});

test('priceOrder with zero rates adds nothing', () => {
  const result = priceOrder([{ unit: 1500n, optionsUnit: 250n, quantity: 3 }]);
  assert.equal(result.subtotal, 5250n);
  assert.equal(result.total, 5250n);
  assert.equal(result.serviceCharge, 0n);
  assert.equal(result.taxTotal, 0n);
});
