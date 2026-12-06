import crypto from 'node:crypto';
import { pool } from '../../db/pool.js';
import { env } from '../../config/env.js';

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

export async function createSession(userId, userAgent, ttlHours = env.sessionTtlHours) {
  const token = crypto.randomBytes(32).toString('base64url');
  await pool.query(
    `insert into sessions (token_hash, user_id, user_agent, expires_at)
     values ($1, $2, $3, now() + $4::int * interval '1 hour')`,
    [sha256(token), userId, (userAgent ?? '').slice(0, 255), ttlHours]
  );
  return token;
}

export async function findSession(token) {
  const r = await pool.query(
    `select u.id, u.email, u.full_name, u.is_platform_admin
       from sessions s
       join users u on u.id = s.user_id
      where s.token_hash = $1 and s.expires_at > now() and u.status = 'active'`,
    [sha256(token)]
  );
  return r.rows[0] ?? null;
}

export async function deleteSession(token) {
  await pool.query('delete from sessions where token_hash = $1', [sha256(token)]);
}
