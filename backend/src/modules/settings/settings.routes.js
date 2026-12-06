import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/tenant.js';
import { handler } from '../../utils/http.js';
import { parseSettingsPatch, readSettings, writeSettings } from './settings.service.js';

const MANAGE = ['owner', 'manager'];

export function settingsRouter() {
  const router = Router();
  const base = '/restaurants/:slug/settings';

  // ---------- read ----------
  // Every member of the team may read the settings: the staff area needs the
  // currency and the order types to render correctly.
  router.get(
    base,
    requireAuth,
    requireRole('owner', 'manager', 'staff', 'kitchen'),
    handler(async (req, res) => {
      res.json({
        restaurant: { name: req.tenant.name },
        settings: await readSettings(req.tenant.id),
      });
    })
  );

  // ---------- write ----------
  router.patch(
    base,
    requireAuth,
    requireRole(...MANAGE),
    handler(async (req, res) => {
      const patch = parseSettingsPatch(req.body);
      res.json({ settings: await writeSettings(req.tenant.id, patch) });
    })
  );

  return router;
}
