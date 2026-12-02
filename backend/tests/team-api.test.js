import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { hashPassword } from '../src/utils/password.js';

const rand = crypto.randomBytes(4).toString('hex');
const password = 'team-test-password';
const created = { users: [], restaurants: [] };
const slug = {};
const cookie = {};
let server;
let base;
let passwordHash;

async function addUser(label) {
  const r = await pool.query(
    `insert into users (email, password_hash, full_name) values ($1, $2, $3) returning id, email`,
    [`${label}-${rand}@example.com`, passwordHash, `User ${label}`]
  );
  created.users.push(r.rows[0].id);
  return r.rows[0];
}

async function addRestaurant(label) {
  const s = `team-${label}-${rand}`;
  const r = await pool.query(
    `insert into restaurants (slug, name, status) values ($1, $2, 'active') returning id`,
    [s, `Restaurant ${label}`]
  );
  created.restaurants.push(r.rows[0].id);
  slug[label] = s;
  return r.rows[0].id;
}

const addMember = (rid, uid, role) =>
  pool.query(
    `insert into restaurant_members (restaurant_id, user_id, role) values ($1, $2, $3) returning id`,
    [rid, uid, role]
  );

async function login(user) {
  const res = await fetch(`${base}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: user.email, password }),
  });
  assert.equal(res.status, 200);
  return res.headers.getSetCookie()[0].split(';')[0];
}

const api = (method, path, c, body) =>
  fetch(`${base}/api/v1${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

async function expectError(res, status, code) {
  assert.equal(res.status, status, `expected ${status} got ${res.status}`);
  assert.equal((await res.json()).error.code, code);
}

// Looks up the membership id of a user in a restaurant.
async function membershipId(rid, userId) {
  const r = await pool.query(
    'select id from restaurant_members where restaurant_id = $1 and user_id = $2',
    [rid, userId]
  );
  return r.rows[0]?.id ?? null;
}

let ridA;
let ridB;

before(async () => {
  passwordHash = await hashPassword(password);
  server = createApp().listen(0);
  base = `http://localhost:${server.address().port}`;

  ridA = await addRestaurant('a');
  ridB = await addRestaurant('b');
  const ownerA = await addUser('owner-a');
  const managerA = await addUser('manager-a');
  const staffA = await addUser('staff-a');
  const ownerB = await addUser('owner-b');

  await addMember(ridA, ownerA.id, 'owner');
  await addMember(ridA, managerA.id, 'manager');
  await addMember(ridA, staffA.id, 'staff');
  await addMember(ridB, ownerB.id, 'owner');

  cookie.ownerA = await login(ownerA);
  cookie.managerA = await login(managerA);
  cookie.staffA = await login(staffA);
  cookie.ownerB = await login(ownerB);
});

after(async () => {
  const ids = created.restaurants;
  await pool.query('delete from team_invitations where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from restaurant_members where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from restaurant_settings where restaurant_id = any($1::uuid[])', [ids]);
  await pool.query('delete from restaurants where id = any($1::uuid[])', [ids]);
  await pool.query('delete from users where id = any($1::uuid[])', [created.users]);
  server.close();
  await pool.end();
});

test('the roster lists the team with the membership id', async () => {
  const res = await api('GET', `/restaurants/${slug.a}/team`, cookie.ownerA);
  assert.equal(res.status, 200);
  const { members } = await res.json();
  assert.equal(members.length, 3);
  assert.ok(members.every((m) => m.membershipId && m.email && m.role));
  assert.deepEqual(members.map((m) => m.role).sort(), ['manager', 'owner', 'staff']);
});

test('a manager can invite someone who does not have an account', async () => {
  const res = await api('POST', `/restaurants/${slug.a}/team/invitations`, cookie.managerA, {
    email: `new-${rand}@example.com`,
    role: 'staff',
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.invited, true);
  assert.equal(body.invitation.role, 'staff');
  assert.ok(body.invitation.token.length >= 32);
  assert.ok(body.invitation.expiresAt);
});

test('inviting an address that already has an account adds it directly', async () => {
  const existing = await addUser('existing');
  const res = await api('POST', `/restaurants/${slug.a}/team/invitations`, cookie.ownerA, {
    email: existing.email,
    role: 'kitchen',
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.invited, false);
  assert.ok(body.memberId);
});

test('an invitation can be listed and revoked', async () => {
  const created = await api('POST', `/restaurants/${slug.a}/team/invitations`, cookie.ownerA, {
    email: `revoke-${rand}@example.com`,
    role: 'staff',
  });
  const { invitation } = await created.json();

  const list = await api('GET', `/restaurants/${slug.a}/team/invitations`, cookie.ownerA);
  assert.equal(list.status, 200);
  const { invitations } = await list.json();
  assert.ok(invitations.some((i) => i.id === invitation.id));

  const del = await api(
    'DELETE',
    `/restaurants/${slug.a}/team/invitations/${invitation.id}`,
    cookie.ownerA
  );
  assert.equal(del.status, 204);

  const after = await api('GET', `/restaurants/${slug.a}/team/invitations`, cookie.ownerA);
  const { invitations: afterList } = await after.json();
  const revoked = afterList.find((i) => i.id === invitation.id);
  assert.ok(revoked.revokedAt);
});

test('a revoked invitation cannot be accepted', async () => {
  const created = await api('POST', `/restaurants/${slug.a}/team/invitations`, cookie.ownerA, {
    email: `revoked-${rand}@example.com`,
    role: 'staff',
  });
  const { invitation } = await created.json();
  await api('DELETE', `/restaurants/${slug.a}/team/invitations/${invitation.id}`, cookie.ownerA);

  const res = await api('POST', `/restaurants/${slug.a}/team/invitations/accept`, cookie.staffA, {
    token: invitation.token,
  });
  assert.equal(res.status, 409);
  assert.equal((await res.json()).error.code, 'invitation_revoked');
});

test('an invitation for an existing account can only be accepted once concurrently', async () => {
  const email = `accept-${rand}@example.com`;
  const createdInvitation = await api(
    'POST',
    `/restaurants/${slug.a}/team/invitations`,
    cookie.ownerA,
    { email, role: 'staff' }
  );
  const { invitation } = await createdInvitation.json();
  const newUser = await pool.query(
    `insert into users (email, password_hash, full_name)
     values ($1, $2, $3) returning id, email`,
    [email, passwordHash, 'New Invitee']
  );
  created.users.push(newUser.rows[0].id);
  const inviteeCookie = await login(newUser.rows[0]);
  const accept = () =>
    api('POST', `/restaurants/${slug.a}/team/invitations/accept`, inviteeCookie, {
      token: invitation.token,
    });

  const responses = await Promise.all([accept(), accept()]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
  const rejected = responses.find((response) => response.status === 409);
  assert.equal((await rejected.json()).error.code, 'invitation_used');
  const membership = await pool.query(
    `select count(*)::int as count
       from restaurant_members
      where restaurant_id = $1 and user_id = $2`,
    [ridA, newUser.rows[0].id]
  );
  assert.equal(membership.rows[0].count, 1);
});

test('a staff member cannot invite anybody', async () => {
  await expectError(
    await api('POST', `/restaurants/${slug.a}/team/invitations`, cookie.staffA, {
      email: `nope-${rand}@example.com`,
      role: 'owner',
    }),
    403,
    'forbidden'
  );
});

test('another tenant gets 404 on every team route', async () => {
  assert.equal((await api('GET', `/restaurants/${slug.a}/team`, cookie.ownerB)).status, 404);
  assert.equal(
    (await api('GET', `/restaurants/${slug.a}/team/invitations`, cookie.ownerB)).status,
    404
  );
  assert.equal(
    (
      await api('POST', `/restaurants/${slug.a}/team/invitations`, cookie.ownerB, {
        email: `x-${rand}@example.com`,
        role: 'staff',
      })
    ).status,
    404
  );
});

test('the role of a member can be changed', async () => {
  const staffUser = await pool.query(
    'select user_id from restaurant_members where restaurant_id = $1 and role = $2',
    [ridA, 'staff']
  );
  const mid = await membershipId(ridA, staffUser.rows[0].user_id);

  const res = await api('PATCH', `/restaurants/${slug.a}/team/${mid}`, cookie.ownerA, {
    role: 'kitchen',
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).member.role, 'kitchen');
});

test('a member can be deactivated and reactivated', async () => {
  const managerUser = await pool.query(
    'select user_id from restaurant_members where restaurant_id = $1 and role = $2',
    [ridA, 'manager']
  );
  const mid = await membershipId(ridA, managerUser.rows[0].user_id);

  const off = await api('PATCH', `/restaurants/${slug.a}/team/${mid}`, cookie.ownerA, {
    active: false,
  });
  assert.equal(off.status, 200);
  assert.equal((await off.json()).member.active, false);

  const on = await api('PATCH', `/restaurants/${slug.a}/team/${mid}`, cookie.ownerA, {
    active: true,
  });
  assert.equal(on.status, 200);
  assert.equal((await on.json()).member.active, true);
});

test('the last active owner cannot be demoted or removed', async () => {
  const ownerUser = await pool.query(
    'select user_id from restaurant_members where restaurant_id = $1 and role = $2',
    [ridA, 'owner']
  );
  const mid = await membershipId(ridA, ownerUser.rows[0].user_id);

  await expectError(
    await api('PATCH', `/restaurants/${slug.a}/team/${mid}`, cookie.ownerA, { role: 'staff' }),
    409,
    'last_owner'
  );
  // A different actor (manager) trying to remove the last owner hits last_owner,
  // not cannot_remove_self (which is self-removal).
  await expectError(
    await api('DELETE', `/restaurants/${slug.a}/team/${mid}`, cookie.managerA),
    409,
    'last_owner'
  );
});

test('an owner cannot deactivate their own membership', async () => {
  const ownerUser = await pool.query(
    'select user_id from restaurant_members where restaurant_id = $1 and role = $2',
    [ridA, 'owner']
  );
  const mid = await membershipId(ridA, ownerUser.rows[0].user_id);
  await expectError(
    await api('PATCH', `/restaurants/${slug.a}/team/${mid}`, cookie.ownerA, { active: false }),
    409,
    'cannot_deactivate_self'
  );
});

test('a member can be removed from the team', async () => {
  const user = await addUser('to-remove');
  await addMember(ridA, user.id, 'staff');
  const mid = await membershipId(ridA, user.id);

  const res = await api('DELETE', `/restaurants/${slug.a}/team/${mid}`, cookie.ownerA);
  assert.equal(res.status, 204);
  assert.equal(await membershipId(ridA, user.id), null);
});

test('an invalid role is rejected', async () => {
  const user = await addUser('bad-role');
  await addMember(ridA, user.id, 'staff');
  const mid = await membershipId(ridA, user.id);

  await expectError(
    await api('PATCH', `/restaurants/${slug.a}/team/${mid}`, cookie.ownerA, { role: 'superuser' }),
    400,
    'validation_error'
  );
  await expectError(
    await api('POST', `/restaurants/${slug.a}/team/invitations`, cookie.ownerA, {
      email: `bad-${rand}@example.com`,
      role: 'superuser',
    }),
    400,
    'validation_error'
  );
});

test('an invalid email is rejected', async () => {
  await expectError(
    await api('POST', `/restaurants/${slug.a}/team/invitations`, cookie.ownerA, {
      email: 'not-an-email',
      role: 'staff',
    }),
    400,
    'validation_error'
  );
});

test('a member of another tenant cannot be patched', async () => {
  const ownerBUser = await pool.query(
    'select user_id from restaurant_members where restaurant_id = $1',
    [ridB]
  );
  const mid = await membershipId(ridB, ownerBUser.rows[0].user_id);

  const res = await api('PATCH', `/restaurants/${slug.a}/team/${mid}`, cookie.ownerA, {
    role: 'kitchen',
  });
  assert.equal(res.status, 404);
});

test('a deactivated member loses access immediately', async () => {
  const user = await addUser('to-deactivate');
  await addMember(ridA, user.id, 'staff');
  const c = await login(user);
  assert.equal((await api('GET', `/restaurants/${slug.a}/team`, c)).status, 403);

  const mid = await membershipId(ridA, user.id);
  await api('PATCH', `/restaurants/${slug.a}/team/${mid}`, cookie.ownerA, { active: false });

  // The session is still valid, but the membership is gone.
  assert.equal((await api('GET', `/restaurants/${slug.a}/team`, c)).status, 404);
});
