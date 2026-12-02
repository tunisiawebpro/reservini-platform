import crypto from 'node:crypto';
import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/AppError.js';
import { fail } from '../../utils/validate.js';
import { hashPassword } from '../../utils/password.js';

const ROLES = Object.freeze(['owner', 'manager', 'staff', 'kitchen']);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVITATION_TTL_HOURS = 72;

// The roster exposes both ids: "id" is the user, "membershipId" identifies the
// membership row itself and is what the member routes address.
const MEMBER_COLS = `u.id, u.email, u.full_name as "fullName", m.role, m.active,
       m.id as "membershipId", m.created_at as "joinedAt"`;

const forbidden = (message = 'Insufficient permissions') => new AppError(403, 'forbidden', message);
const notFound = () => new AppError(404, 'not_found', 'Not found');
const conflict = (code, message) => new AppError(409, code, message);

// ---------- reads ----------

export async function listMembers(restaurantId) {
  const r = await pool.query(
    `select ${MEMBER_COLS}
       from restaurant_members m
       join users u on u.id = m.user_id
      where m.restaurant_id = $1
      order by u.full_name`,
    [restaurantId]
  );
  return r.rows;
}

export async function listInvitations(restaurantId) {
  const r = await pool.query(
    `select id, email, role, created_at as "createdAt", expires_at as "expiresAt",
            accepted_at as "acceptedAt", revoked_at as "revokedAt"
       from team_invitations
      where restaurant_id = $1
      order by created_at desc`,
    [restaurantId]
  );
  return r.rows;
}

// ---------- validation ----------

export function parseInviteInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    fail('Request body must be a JSON object');
  }

  const email = body.email;
  if (typeof email !== 'string' || !email.trim()) fail('email is required');
  const normalized = email.trim().toLowerCase();
  if (normalized.length > 254 || !EMAIL_RE.test(normalized)) fail('email is not valid');

  const role = body.role;
  if (typeof role !== 'string' || !ROLES.includes(role)) {
    fail('role must be one of owner, manager, staff, kitchen');
  }

  return { email: normalized, role };
}

// Both fields are optional on their own, but at least one must be present.
export function parseMemberPatch(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    fail('Request body must be a JSON object');
  }

  let role;
  if (body.role !== undefined && body.role !== null) {
    if (typeof body.role !== 'string' || !ROLES.includes(body.role)) {
      fail('role must be one of owner, manager, staff, kitchen');
    }
    role = body.role;
  }

  let active;
  if (body.active !== undefined && body.active !== null) {
    if (typeof body.active !== 'boolean') fail('active must be true or false');
    active = body.active;
  }

  if (role === undefined && active === undefined) {
    fail('Provide a role or an active flag');
  }

  return { role, active };
}

// ---------- writes ----------

// Invites someone who does not have an account yet. If the address already
// belongs to a user, the membership is created directly and no invitation
// is needed.
export async function inviteMember({ restaurantId, email, role, actorUserId }) {
  const existing = await pool.query('select id from users where email = $1', [email]);
  const user = existing.rows[0];

  if (user) {
    const member = await pool.query(
      `insert into restaurant_members (restaurant_id, user_id, role)
       values ($1, $2, $3)
       on conflict (restaurant_id, user_id) do update
         set role = excluded.role, active = true
       returning id`,
      [restaurantId, user.id, role]
    );
    return { memberId: member.rows[0].id, userId: user.id, invited: false };
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const r = await pool.query(
    `insert into team_invitations (restaurant_id, email, role, token, invited_by_user_id, expires_at)
     values ($1, $2, $3, $4, $5, now() + $6::int * interval '1 hour')
     on conflict (restaurant_id, email)
       where accepted_at is null and revoked_at is null
     do update set
       role = excluded.role,
       invited_by_user_id = excluded.invited_by_user_id,
       expires_at = now() + $6::int * interval '1 hour'
     returning id, email, role, token, expires_at as "expiresAt"`,
    [restaurantId, email, role, token, actorUserId, INVITATION_TTL_HOURS]
  );
  return { invitation: r.rows[0], invited: true };
}

export async function revokeInvitation({ restaurantId, invitationId }) {
  const r = await pool.query(
    `update team_invitations
        set revoked_at = now()
      where id = $1 and restaurant_id = $2
        and accepted_at is null and revoked_at is null
      returning id`,
    [invitationId, restaurantId]
  );
  if (!r.rows[0]) throw notFound();
}

// Accepts an invitation for an account that already exists. The user must be
// signed in, so the account exists; the invitation binds that account to
// the restaurant.
export async function acceptInvitation({ restaurantId, token, userId }) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const r = await client.query(
      `select id, email, role, expires_at, accepted_at, revoked_at
         from team_invitations
        where restaurant_id = $1 and token = $2
        for update`,
      [restaurantId, token]
    );
    const invitation = r.rows[0];
    if (!invitation) throw notFound();
    if (invitation.accepted_at)
      throw conflict('invitation_used', 'This invitation was already used');
    if (invitation.revoked_at) throw conflict('invitation_revoked', 'This invitation was revoked');
    if (new Date(invitation.expires_at) < new Date()) {
      throw conflict('invitation_expired', 'This invitation has expired');
    }

    // The invitation is bound to one address. A different account may not use it.
    const user = await client.query('select id, email from users where id = $1', [userId]);
    if (!user.rows[0]) throw notFound();
    if (user.rows[0].email !== invitation.email) {
      throw forbidden('This invitation was issued to a different email address');
    }

    await client.query(
      `insert into restaurant_members (restaurant_id, user_id, role)
       values ($1, $2, $3)
       on conflict (restaurant_id, user_id) do update
         set role = excluded.role, active = true`,
      [restaurantId, userId, invitation.role]
    );
    await client.query('update team_invitations set accepted_at = now() where id = $1', [
      invitation.id,
    ]);
    await client.query('commit');
    return { role: invitation.role };
  } catch (err) {
    try {
      await client.query('rollback');
    } catch (rollbackError) {
      console.error('Failed to roll back invitation acceptance', rollbackError);
    }
    throw err;
  } finally {
    client.release();
  }
}

// Registers a new account from an invitation and accepts it in one step.
export async function registerFromInvitation({ restaurantId, token, email, fullName, password }) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const r = await client.query(
      `select id, email, role, expires_at, accepted_at, revoked_at
         from team_invitations
        where restaurant_id = $1 and token = $2
        for update`,
      [restaurantId, token]
    );
    const invitation = r.rows[0];
    if (!invitation) throw notFound();
    if (invitation.accepted_at)
      throw conflict('invitation_used', 'This invitation was already used');
    if (invitation.revoked_at) throw conflict('invitation_revoked', 'This invitation was revoked');
    if (new Date(invitation.expires_at) < new Date()) {
      throw conflict('invitation_expired', 'This invitation has expired');
    }
    if (email.trim().toLowerCase() !== invitation.email) {
      throw forbidden('This invitation was issued to a different email address');
    }

    const passwordHash = await hashPassword(password);
    const user = await client.query(
      `insert into users (email, password_hash, full_name)
       values ($1, $2, $3)
       returning id`,
      [email.trim().toLowerCase(), passwordHash, fullName.trim()]
    );
    const userId = user.rows[0].id;

    await client.query(
      `insert into restaurant_members (restaurant_id, user_id, role)
       values ($1, $2, $3)`,
      [restaurantId, userId, invitation.role]
    );
    await client.query('update team_invitations set accepted_at = now() where id = $1', [
      invitation.id,
    ]);
    await client.query('commit');
    return { userId, role: invitation.role };
  } catch (err) {
    try {
      await client.query('rollback');
    } catch (rollbackError) {
      console.error('Failed to roll back invitation registration', rollbackError);
    }
    if (err.code === '23505' && err.constraint === 'users_email_key') {
      throw conflict(
        'account_exists',
        'An account already exists for this email; sign in to accept the invitation'
      );
    }
    throw err;
  } finally {
    client.release();
  }
}

// Changes the role or the active flag of a member.
export async function updateMember({
  restaurantId,
  memberId,
  role,
  active,
  actorUserId,
  expectedRole,
}) {
  const current = await pool.query(
    `select m.id, m.role, m.active, u.id as user_id
       from restaurant_members m
       join users u on u.id = m.user_id
      where m.id = $1 and m.restaurant_id = $2`,
    [memberId, restaurantId]
  );
  const member = current.rows[0];
  if (!member) throw notFound();
  if (expectedRole !== undefined && member.role !== expectedRole) throw notFound();

  // A restaurant must always keep at least one active owner, otherwise
  // nobody could administer it and the team would be locked out.
  const losingOwnership = member.role === 'owner' && (role !== 'owner' || active === false);

  // The owner cannot lock themselves out by deactivating their own account.
  if (active === false && member.user_id === actorUserId) {
    throw conflict('cannot_deactivate_self', 'You cannot deactivate your own membership');
  }

  if (losingOwnership) {
    const owners = await pool.query(
      `select count(*)::int as n
         from restaurant_members
        where restaurant_id = $1 and role = 'owner' and active`,
      [restaurantId]
    );
    if (owners.rows[0].n <= 1) {
      throw conflict('last_owner', 'A restaurant must keep at least one active owner');
    }
  }

  const sets = [];
  const values = [memberId, restaurantId];
  if (role !== undefined) {
    values.push(role);
    sets.push(`role = $${values.length}`);
  }
  if (active !== undefined) {
    values.push(active);
    sets.push(`active = $${values.length}`);
  }
  if (sets.length === 0) fail('No fields to update');

  const r = await pool.query(
    `update restaurant_members set ${sets.join(', ')}
      where id = $1 and restaurant_id = $2
      returning id`,
    values
  );
  if (!r.rows[0]) throw notFound();
  return r.rows[0];
}

export async function removeMember({ restaurantId, memberId, actorUserId }) {
  const current = await pool.query(
    `select m.id, m.role, u.id as user_id
       from restaurant_members m
       join users u on u.id = m.user_id
      where m.id = $1 and m.restaurant_id = $2`,
    [memberId, restaurantId]
  );
  const member = current.rows[0];
  if (!member) throw notFound();

  if (member.user_id === actorUserId) {
    throw conflict('cannot_remove_self', 'You cannot remove your own membership');
  }
  if (member.role === 'owner') {
    const owners = await pool.query(
      `select count(*)::int as n
         from restaurant_members
        where restaurant_id = $1 and role = 'owner' and active`,
      [restaurantId]
    );
    if (owners.rows[0].n <= 1) {
      throw conflict('last_owner', 'A restaurant must keep at least one active owner');
    }
  }

  const r = await pool.query(
    `delete from restaurant_members where id = $1 and restaurant_id = $2 returning id`,
    [memberId, restaurantId]
  );
  if (!r.rows[0]) throw notFound();
}
