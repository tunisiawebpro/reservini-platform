import { pool } from '../db/pool.js';
import { AppError } from '../utils/AppError.js';

// Must run after requireAuth. The tenant is derived from the URL slug AND the
// authenticated user's active membership, never from a client-supplied id.
export function requireRole(...roles) {
  return async (req, res, next) => {
    try {
      const found = await pool.query(
        `select r.id, r.slug, r.name, m.role
           from restaurants r
           join restaurant_members m on m.restaurant_id = r.id
          where r.slug = $1
            and m.user_id = $2
            and m.active
            and r.status in ('onboarding', 'active')`,
        [req.params.slug, req.user.id]
      );
      const tenant = found.rows[0];
      if (!tenant) throw new AppError(404, 'not_found', 'Restaurant not found');
      if (!roles.includes(tenant.role)) {
        throw new AppError(403, 'forbidden', 'Insufficient permissions');
      }
      req.tenant = tenant;
      next();
    } catch (err) {
      next(err);
    }
  };
}
