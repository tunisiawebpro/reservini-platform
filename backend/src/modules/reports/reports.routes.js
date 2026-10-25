import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/tenant.js';
import { handler } from '../../utils/http.js';
import { readSettings } from '../settings/settings.service.js';
import { buildSummary, parseRange } from './reports.service.js';

export function reportsRouter() {
  const router = Router();

  router.get(
    '/restaurants/:slug/reports/summary',
    requireAuth,
    requireRole('owner', 'manager'),
    handler(async (req, res) => {
      const { timezone } = await readSettings(req.tenant.id);
      const range = parseRange(req.query, timezone);
      res.set('Cache-Control', 'no-store');
      res.json({ summary: await buildSummary(req.tenant.id, timezone, range) });
    })
  );

  return router;
}
