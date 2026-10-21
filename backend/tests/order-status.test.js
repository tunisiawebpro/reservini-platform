import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIONS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  TERMINAL_STATUSES,
  TRANSITIONS,
  isAction,
  rolesForAction,
} from '../src/modules/orders/order-status.js';

test('the transition matrix and the action table agree with each other', () => {
  for (const [status, targets] of Object.entries(TRANSITIONS)) {
    assert.equal(ORDER_STATUSES.includes(status), true, status);
    for (const target of targets) {
      assert.equal(ORDER_STATUSES.includes(target), true, target);
      const verb = Object.entries(ACTIONS).find(([, spec]) => spec.to === target);
      assert.ok(verb, `no action reaches "${target}"`);
      const from = Array.isArray(verb[1].from) ? verb[1].from : [verb[1].from];
      assert.equal(from.includes(status), true, `${verb[0]} cannot run from "${status}"`);
    }
  }
});

test('every action has a role list and a known event type', () => {
  const events = new Set([
    'created',
    'accepted',
    'rejected',
    'preparing',
    'ready',
    'completed',
    'cancelled',
    'payment_recorded',
    'payment_voided',
  ]);
  for (const [name, spec] of Object.entries(ACTIONS)) {
    assert.equal(events.has(spec.event), true, `${name} has an unknown event type`);
    assert.equal(ORDER_STATUSES.includes(spec.to), true, `${name} has an unknown target status`);
    const roles = rolesForAction(name);
    assert.ok(roles.length > 0, `${name} has no allowed role`);
    for (const role of roles) {
      assert.equal(['owner', 'manager', 'staff', 'kitchen'].includes(role), true, role);
    }
  }
});

test('terminal statuses have no outgoing transition', () => {
  for (const status of TERMINAL_STATUSES) {
    assert.deepEqual(TRANSITIONS[status], [], status);
  }
});

test('isAction only accepts known verbs', () => {
  assert.equal(isAction('accept'), true);
  assert.equal(isAction('teleport'), false);
  assert.equal(isAction('constructor'), false);
  assert.equal(isAction(undefined), false);
  assert.equal(rolesForAction('nope').length, 0);
});

test('the payment methods are the ones the database allows', () => {
  assert.deepEqual(PAYMENT_METHODS, ['cash', 'card', 'other']);
});
