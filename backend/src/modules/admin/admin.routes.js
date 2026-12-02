import { Router } from 'express';
import { pool } from '../../db/pool.js';
import { requireAuth } from '../../middleware/auth.js';
import { handler, idParam } from '../../utils/http.js';
import { AppError } from '../../utils/AppError.js';
import { isUuid } from '../../utils/validate.js';
import {
  inviteMember,
  parseInviteInput,
  parseMemberPatch,
  updateMember,
} from '../members/team.service.js';
import { env } from '../../config/env.js';
import { invitationMailer } from '../../services/invitation-email.js';

const BUSINESS_TYPES = ['restaurant', 'cafe', 'lounge', 'snack', 'bakery', 'other'];
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Platform admin middleware — checks isPlatformAdmin on the session user.
// Platform admins are not members of any specific restaurant, so the
// tenant-based requireRole middleware does not apply to them.
export function requirePlatformAdmin(req, res, next) {
  if (!req.user) return next(new AppError(401, 'unauthenticated', 'Authentication required'));
  if (!req.user.is_platform_admin) {
    return next(new AppError(403, 'forbidden', 'Platform admin access required'));
  }
  next();
}

export function adminRouter() {
  const router = Router();

  // List all restaurants (platform admin only)
  router.get(
    '/admin/restaurants',
    requireAuth,
    requirePlatformAdmin,
    handler(async (req, res) => {
      const found = await pool.query(
        `select r.id, r.slug, r.name, r.status, r.business_type, r.created_at,
                count(m.id) as member_count,
                coalesce(
                  json_agg(json_build_object(
                    'membershipId', m.id,
                    'email', u.email,
                    'fullName', u.full_name
                  )) filter (where m.role = 'owner' and m.id is not null),
                  '[]'::json
                ) as owners
         from restaurants r
         left join restaurant_members m on m.restaurant_id = r.id and m.active
         left join users u on u.id = m.user_id
         group by r.id, r.slug, r.name, r.status, r.business_type, r.created_at
         order by r.name`
      );
      res.json({ restaurants: found.rows });
    })
  );

  // Create a venue in onboarding status (platform admin only)
  router.post(
    '/admin/restaurants',
    requireAuth,
    requirePlatformAdmin,
    handler(async (req, res) => {
      const { name, slug, businessType = 'restaurant' } = req.body ?? {};
      if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 120) {
        throw new AppError(400, 'validation_error', 'name must be 1-120 characters');
      }
      if (typeof slug !== 'string' || slug.length < 2 || slug.length > 60 || !SLUG_RE.test(slug)) {
        throw new AppError(
          400,
          'validation_error',
          'slug must be 2-60 lowercase letters, digits and dashes'
        );
      }
      if (!BUSINESS_TYPES.includes(businessType)) {
        throw new AppError(
          400,
          'validation_error',
          `businessType must be one of ${BUSINESS_TYPES.join(', ')}`
        );
      }
      try {
        const r = await pool.query(
          `insert into restaurants (slug, name, business_type) values ($1, $2, $3)
           returning id, slug, name, status, business_type`,
          [slug, name.trim(), businessType]
        );
        res.status(201).json({ restaurant: r.rows[0] });
      } catch (err) {
        if (err.code === '23505') throw new AppError(409, 'conflict', 'This slug is already used');
        throw err;
      }
    })
  );

  router.post(
    '/admin/restaurants/:id/owner-invitation',
    requireAuth,
    requirePlatformAdmin,
    handler(async (req, res) => {
      if (!isUuid(req.params.id)) throw new AppError(404, 'not_found', 'Restaurant not found');
      const restaurant = await pool.query(
        'select id, status, name, slug from restaurants where id = $1',
        [req.params.id]
      );
      if (!restaurant.rows[0]) throw new AppError(404, 'not_found', 'Restaurant not found');
      if (restaurant.rows[0].status === 'suspended') {
        throw new AppError(
          409,
          'restaurant_suspended',
          'A suspended restaurant cannot be onboarded'
        );
      }

      const { email } = parseInviteInput({ email: req.body?.email, role: 'owner' });
      const result = await inviteMember({
        restaurantId: restaurant.rows[0].id,
        email,
        role: 'owner',
        actorUserId: req.user.id,
      });
      if (result.invited) {
        const invitationUrl = new URL('/invite.html', env.appOrigin);
        invitationUrl.searchParams.set('slug', restaurant.rows[0].slug);
        invitationUrl.searchParams.set('token', result.invitation.token);
        const delivery = await invitationMailer.send({
          to: email,
          restaurantName: restaurant.rows[0].name,
          role: 'owner',
          invitationUrl: invitationUrl.href,
        });
        res.status(201).json({
          invited: true,
          emailSent: delivery.sent,
          emailIssue: delivery.reason ?? null,
          invitation: result.invitation,
        });
        return;
      }
      res.status(201).json({ invited: false, memberId: result.memberId });
    })
  );

  router.patch(
    '/admin/restaurants/:id/owners/:memberId',
    requireAuth,
    requirePlatformAdmin,
    handler(async (req, res) => {
      const restaurantId = idParam(req);
      const memberId = idParam(req, 'memberId');
      const { role, active } = parseMemberPatch(req.body);
      if (role !== undefined || active !== false) {
        throw new AppError(400, 'validation_error', 'Only owner access can be removed');
      }

      await updateMember({
        restaurantId,
        memberId,
        active: false,
        expectedRole: 'owner',
        actorUserId: req.user.id,
      });
      res.json({ accessRemoved: true });
    })
  );

  // Get restaurant details (platform admin only)
  router.get(
    '/admin/restaurants/:id',
    requireAuth,
    requirePlatformAdmin,
    handler(async (req, res) => {
      if (!isUuid(req.params.id)) throw new AppError(404, 'not_found', 'Restaurant not found');
      const found = await pool.query(
        `select r.id, r.slug, r.name, r.status, r.business_type, r.created_at
         from restaurants r
         where r.id = $1`,
        [req.params.id]
      );
      if (!found.rows[0]) throw new AppError(404, 'not_found', 'Restaurant not found');
      res.json({ restaurant: found.rows[0] });
    })
  );

  // Update restaurant status (platform admin only)
  router.patch(
    '/admin/restaurants/:id',
    requireAuth,
    requirePlatformAdmin,
    handler(async (req, res) => {
      if (!isUuid(req.params.id)) throw new AppError(404, 'not_found', 'Restaurant not found');
      const { status } = req.body ?? {};
      if (!['onboarding', 'active', 'suspended'].includes(status)) {
        throw new AppError(400, 'validation_error', 'Invalid status');
      }
      const updated = await pool.query(
        `update restaurants set status = $1 where id = $2 returning id, slug, name, status`,
        [status, req.params.id]
      );
      if (!updated.rows[0]) throw new AppError(404, 'not_found', 'Restaurant not found');
      res.json({ restaurant: updated.rows[0] });
    })
  );

  return router;
}
