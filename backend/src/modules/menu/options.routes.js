import { Router } from 'express';
import { pool } from '../../db/pool.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/tenant.js';
import { bodyOf, bool, fail, int, money, str } from '../../utils/validate.js';
import { handler, idParam, notFoundError } from '../../utils/http.js';

const READ = ['owner', 'manager', 'staff', 'kitchen'];
const WRITE = ['owner', 'manager'];

const GROUP_COLS =
  'id, product_id as "productId", name, min_select as "minSelect", max_select as "maxSelect", position';
const OPTION_COLS =
  'id, group_id as "groupId", name, price_delta as "priceDelta", available, position';

const defined = (pairs) => pairs.filter(([, v]) => v !== undefined);

// table and column names come from constants in this file, never from the client
async function updateById(table, id, restaurantId, entries, returning) {
  if (entries.length === 0) fail('No fields to update');
  const sets = entries.map(([col], i) => `${col} = $${i + 3}`).join(', ');
  const r = await pool.query(
    `update ${table} set ${sets} where id = $1 and restaurant_id = $2 returning ${returning}`,
    [id, restaurantId, ...entries.map(([, v]) => v)]
  );
  if (!r.rows[0]) throw notFoundError();
  return r.rows[0];
}

async function assertActiveProduct(restaurantId, productId) {
  const r = await pool.query(
    'select 1 from products where id = $1 and restaurant_id = $2 and archived_at is null',
    [productId, restaurantId]
  );
  if (!r.rowCount) throw notFoundError();
}

async function assertGroup(restaurantId, groupId) {
  const r = await pool.query(
    'select 1 from product_option_groups where id = $1 and restaurant_id = $2',
    [groupId, restaurantId]
  );
  if (!r.rowCount) throw notFoundError();
}

export function optionsRouter() {
  const router = Router();
  const base = '/restaurants/:slug';

  router.get(
    `${base}/products/:id/option-groups`,
    requireAuth,
    requireRole(...READ),
    handler(async (req, res) => {
      const productId = idParam(req);
      await assertActiveProduct(req.tenant.id, productId);
      const groups = await pool.query(
        `select ${GROUP_COLS} from product_option_groups
        where restaurant_id = $1 and product_id = $2 order by position, name`,
        [req.tenant.id, productId]
      );
      const options = await pool.query(
        `select ${OPTION_COLS} from product_options
        where restaurant_id = $1 and group_id = any($2::uuid[]) order by position, name`,
        [req.tenant.id, groups.rows.map((g) => g.id)]
      );
      res.json({
        groups: groups.rows.map((g) => ({
          ...g,
          options: options.rows.filter((o) => o.groupId === g.id),
        })),
      });
    })
  );

  router.post(
    `${base}/products/:id/option-groups`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const productId = idParam(req);
      const body = bodyOf(req);
      const name = str(body, 'name', { max: 120 });
      const minSelect = int(body, 'minSelect', { min: 0, max: 50, optional: true }) ?? 0;
      const maxSelect = int(body, 'maxSelect', { min: 1, max: 50, optional: true }) ?? 1;
      const given = int(body, 'position', { min: 0, max: 10000, optional: true }) ?? null;
      if (maxSelect < minSelect) fail('maxSelect must be greater than or equal to minSelect');
      await assertActiveProduct(req.tenant.id, productId);
      const r = await pool.query(
        `insert into product_option_groups
         (restaurant_id, product_id, name, min_select, max_select, position)
       values ($1, $2, $3, $4, $5,
         coalesce($6::int, (select coalesce(max(position) + 1, 0) from product_option_groups
                             where restaurant_id = $1 and product_id = $2)))
       returning ${GROUP_COLS}`,
        [req.tenant.id, productId, name, minSelect, maxSelect, given]
      );
      res.status(201).json({ group: r.rows[0] });
    })
  );

  router.patch(
    `${base}/option-groups/:id`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const id = idParam(req);
      const body = bodyOf(req);
      const entries = defined([
        ['name', str(body, 'name', { max: 120, optional: true })],
        ['min_select', int(body, 'minSelect', { min: 0, max: 50, optional: true })],
        ['max_select', int(body, 'maxSelect', { min: 1, max: 50, optional: true })],
        ['position', int(body, 'position', { min: 0, max: 10000, optional: true })],
      ]);
      res.json({
        group: await updateById('product_option_groups', id, req.tenant.id, entries, GROUP_COLS),
      });
    })
  );

  router.delete(
    `${base}/option-groups/:id`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const id = idParam(req);
      const client = await pool.connect();
      try {
        await client.query('begin');
        const g = await client.query(
          'select 1 from product_option_groups where id = $1 and restaurant_id = $2 for update',
          [id, req.tenant.id]
        );
        if (!g.rowCount) throw notFoundError();
        await client.query(
          'delete from product_options where group_id = $1 and restaurant_id = $2',
          [id, req.tenant.id]
        );
        await client.query(
          'delete from product_option_groups where id = $1 and restaurant_id = $2',
          [id, req.tenant.id]
        );
        await client.query('commit');
      } catch (err) {
        await client.query('rollback');
        throw err;
      } finally {
        client.release();
      }
      res.status(204).end();
    })
  );

  router.post(
    `${base}/option-groups/:id/options`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const groupId = idParam(req);
      const body = bodyOf(req);
      const name = str(body, 'name', { max: 120 });
      const priceDelta = money(body, 'priceDelta', { optional: true }) ?? '0';
      const available = bool(body, 'available', { optional: true }) ?? true;
      const given = int(body, 'position', { min: 0, max: 10000, optional: true }) ?? null;
      await assertGroup(req.tenant.id, groupId);
      const r = await pool.query(
        `insert into product_options (restaurant_id, group_id, name, price_delta, available, position)
       values ($1, $2, $3, $4, $5,
         coalesce($6::int, (select coalesce(max(position) + 1, 0) from product_options
                             where restaurant_id = $1 and group_id = $2)))
       returning ${OPTION_COLS}`,
        [req.tenant.id, groupId, name, priceDelta, available, given]
      );
      res.status(201).json({ option: r.rows[0] });
    })
  );

  router.patch(
    `${base}/options/:id`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const id = idParam(req);
      const body = bodyOf(req);
      const entries = defined([
        ['name', str(body, 'name', { max: 120, optional: true })],
        ['price_delta', money(body, 'priceDelta', { optional: true })],
        ['available', bool(body, 'available', { optional: true })],
        ['position', int(body, 'position', { min: 0, max: 10000, optional: true })],
      ]);
      res.json({
        option: await updateById('product_options', id, req.tenant.id, entries, OPTION_COLS),
      });
    })
  );

  router.delete(
    `${base}/options/:id`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const r = await pool.query(
        'delete from product_options where id = $1 and restaurant_id = $2 returning id',
        [idParam(req), req.tenant.id]
      );
      if (!r.rowCount) throw notFoundError();
      res.status(204).end();
    })
  );

  return router;
}
