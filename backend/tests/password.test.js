import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../src/utils/password.js';

test('hash uses argon2id and verifies the right password', async () => {
  const hash = await hashPassword('correct horse battery');
  assert.ok(hash.startsWith('$argon2id$'));
  assert.equal(await verifyPassword(hash, 'correct horse battery'), true);
});

test('wrong password is rejected', async () => {
  const hash = await hashPassword('secret-one');
  assert.equal(await verifyPassword(hash, 'secret-two'), false);
});

test('same password gives different hashes (salted)', async () => {
  const a = await hashPassword('same-password');
  const b = await hashPassword('same-password');
  assert.notEqual(a, b);
});

test('malformed hash returns false instead of throwing', async () => {
  assert.equal(await verifyPassword('not-a-hash', 'whatever'), false);
});
