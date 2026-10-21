import { Router } from 'express';
import { pool } from '../../db/pool.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/tenant.js';

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function membersRouter() {
  const router = Router();

  router.get(
    '/restaurants',
    requireAuth,
    asyncHandler(async (req, res) => {
      const r = await pool.query(
        `select r.slug, r.name, m.role
         from restaurant_members m
         join restaurants r on r.id = m.restaurant_id
        where m.user_id = $1 and m.active and r.status in ('onboarding', 'active')
        order by r.name`,
        [req.user.id]
      );
      res.json({ restaurants: r.rows });
    })
  );

  router.get(
    '/restaurants/:slug/team',
    requireAuth,
    requireRole('owner', 'manager'),
    asyncHandler(async (req, res) => {
      const r = await pool.query(
        `select u.id, u.email, u.full_name as "fullName", m.role, m.active
           from restaurant_members m
           join users u on u.id = m.user_id
          where m.restaurant_id = $1
          order by u.full_name`,
        [req.tenant.id]
      );
      res.json({ members: r.rows });
    })
  );

  return router;
}
