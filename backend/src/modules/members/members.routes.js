import { Router } from 'express';
import { pool } from '../../db/pool.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole, resolveTenant } from '../../middleware/tenant.js';
import { handler, idParam } from '../../utils/http.js';
import { str } from '../../utils/validate.js';
import {
  acceptInvitation,
  inviteMember,
  listInvitations,
  listMembers,
  parseInviteInput,
  parseMemberPatch,
  registerFromInvitation,
  removeMember,
  revokeInvitation,
  updateMember,
} from './team.service.js';

const MANAGE = ['owner', 'manager'];

export function membersRouter() {
  const router = Router();

  router.get(
    '/restaurants',
    requireAuth,
    handler(async (req, res) => {
      const r = await pool.query(
        `select r.slug, r.name, m.role, s.theme, s.logo_url as "logoUrl"
         from restaurant_members m
         join restaurants r on r.id = m.restaurant_id
         join restaurant_settings s on s.restaurant_id = r.id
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
    requireRole(...MANAGE),
    handler(async (req, res) => {
      res.json({ members: await listMembers(req.tenant.id) });
    })
  );

  // ---------- invitations ----------

  router.get(
    '/restaurants/:slug/team/invitations',
    requireAuth,
    requireRole(...MANAGE),
    handler(async (req, res) => {
      res.json({ invitations: await listInvitations(req.tenant.id) });
    })
  );

  router.post(
    '/restaurants/:slug/team/invitations',
    requireAuth,
    requireRole(...MANAGE),
    handler(async (req, res) => {
      const { email, role } = parseInviteInput(req.body);
      const result = await inviteMember({
        restaurantId: req.tenant.id,
        email,
        role,
        actorUserId: req.user.id,
      });

      // The invitation token is returned once, to the inviter, so that it
      // can be shared over a channel the platform does not control.
      if (result.invited) {
        res.status(201).json({ invited: true, invitation: result.invitation });
        return;
      }
      res.status(201).json({ invited: false, memberId: result.memberId });
    })
  );

  router.delete(
    '/restaurants/:slug/team/invitations/:id',
    requireAuth,
    requireRole(...MANAGE),
    handler(async (req, res) => {
      await revokeInvitation({ restaurantId: req.tenant.id, invitationId: idParam(req) });
      res.status(204).end();
    })
  );

  // Accepting an invitation needs no membership yet, so it only requires a
  // session. The invitation itself is the permission. The restaurant is
  // resolved from the slug without checking a role, because the person
  // accepting has no membership in it yet.
  router.post(
    '/restaurants/:slug/team/invitations/accept',
    requireAuth,
    resolveTenant(),
    handler(async (req, res) => {
      const token = str(req.body ?? {}, 'token', { min: 32, max: 100 });
      const result = await acceptInvitation({
        restaurantId: req.tenant.id,
        token,
        userId: req.user.id,
      });
      res.json({ accepted: true, role: result.role });
    })
  );

  // Registering from an invitation creates the account and the membership.
  router.post(
    '/restaurants/:slug/team/invitations/register',
    resolveTenant(),
    handler(async (req, res) => {
      const body = req.body ?? {};
      const token = str(body, 'token', { min: 32, max: 100 });
      const email = str(body, 'email', { max: 254 });
      const fullName = str(body, 'fullName', { max: 120 });
      const password = str(body, 'password', { min: 8, max: 200 });
      const result = await registerFromInvitation({
        restaurantId: req.tenant.id,
        token,
        email,
        fullName,
        password,
      });
      res.status(201).json({ registered: true, role: result.role });
    })
  );

  // ---------- members ----------

  router.patch(
    '/restaurants/:slug/team/:id',
    requireAuth,
    requireRole(...MANAGE),
    handler(async (req, res) => {
      const id = idParam(req);
      const body = req.body ?? {};

      // Both fields are optional on their own, but at least one is required.
      const { role, active } = parseMemberPatch(body);

      await updateMember({
        restaurantId: req.tenant.id,
        memberId: id,
        role,
        active,
        actorUserId: req.user.id,
      });
      const member = (await listMembers(req.tenant.id)).find((m) => m.membershipId === id) ?? null;
      res.json({ member });
    })
  );

  router.delete(
    '/restaurants/:slug/team/:id',
    requireAuth,
    requireRole(...MANAGE),
    handler(async (req, res) => {
      await removeMember({
        restaurantId: req.tenant.id,
        memberId: idParam(req),
        actorUserId: req.user.id,
      });
      res.status(204).end();
    })
  );

  return router;
}
