import crypto from 'node:crypto';
import { Router } from 'express';
import { pool } from '../../db/pool.js';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/tenant.js';
import { fileSlug, qrSvg } from '../tables/qr.js';
import { bodyOf, bool, fail, int, isUuid, money, slugFor, str } from '../../utils/validate.js';

const READ = ['owner', 'manager', 'staff', 'kitchen'];
const WRITE = ['owner', 'manager'];

const handler = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err.code === '23505') {
      return next(
        new AppError(409, 'conflict', 'A record with the same unique value already exists')
      );
    }
    if (err.code === '23503') {
      return next(new AppError(409, 'conflict', 'Record is referenced by other data'));
    }
    next(err);
  }
};

const notFound = () => new AppError(404, 'not_found', 'Not found');

function idParam(req) {
  if (!isUuid(req.params.id)) throw notFound();
  return req.params.id;
}

const defined = (pairs) => pairs.filter(([, v]) => v !== undefined);

// table and column names below come from constants in this file, never from the client
async function updateRow(table, id, restaurantId, entries, returning) {
  if (entries.length === 0) fail('No fields to update');
  const sets = entries.map(([col], i) => `${col} = $${i + 3}`).join(', ');
  const r = await pool.query(
    `update ${table} set ${sets}
      where id = $1 and restaurant_id = $2 and archived_at is null
      returning ${returning}`,
    [id, restaurantId, ...entries.map(([, v]) => v)]
  );
  if (!r.rows[0]) throw notFound();
  return r.rows[0];
}

async function archiveRow(table, id, restaurantId) {
  const r = await pool.query(
    `update ${table} set archived_at = now()
      where id = $1 and restaurant_id = $2 and archived_at is null returning id`,
    [id, restaurantId]
  );
  if (!r.rows[0]) throw notFound();
}

async function hardDeleteRow(table, id, restaurantId) {
  // A row can only be permanently removed after it has been archived first,
  // mirroring the restaurant archive-then-purge workflow.
  const r = await pool.query(
    `delete from ${table}
      where id = $1 and restaurant_id = $2 and archived_at is not null
      returning id`,
    [id, restaurantId]
  );
  if (!r.rows[0]) throw notFound();
}

async function assertCategory(restaurantId, categoryId) {
  if (!isUuid(categoryId)) fail('categoryId is invalid');
  const r = await pool.query(
    `select 1 from categories where id = $1 and restaurant_id = $2 and archived_at is null`,
    [categoryId, restaurantId]
  );
  if (!r.rowCount) fail('categoryId is invalid');
}

const CATEGORY_COLS = 'id, slug, name, position';
const PRODUCT_COLS =
  'id, category_id as "categoryId", slug, name, description, price, available, position, image_url as "imageUrl"';
const TABLE_COLS = 'id, label, token, token_rotated_at';

const newToken = () => crypto.randomBytes(32).toString('base64url');
const tableOut = (row, slug) => ({
  id: row.id,
  label: row.label,
  token: row.token,
  link: `${env.appOrigin}/r/${slug}?table=${row.token}`,
  tokenRotatedAt: row.token_rotated_at,
});

export function menuRouter() {
  const router = Router();
  const base = '/restaurants/:slug';

  // ---------- categories ----------
  router.get(
    `${base}/categories`,
    requireAuth,
    requireRole(...READ),
    handler(async (req, res) => {
      const archived = req.query.archived === 'true';
      const r = await pool.query(
        `select ${CATEGORY_COLS} from categories
        where restaurant_id = $1 and ${
          archived ? 'archived_at is not null' : 'archived_at is null'
        } order by position, name`,
        [req.tenant.id]
      );
      res.json({ categories: r.rows });
    })
  );

  router.post(
    `${base}/categories`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const body = bodyOf(req);
      const name = str(body, 'name', { max: 120 });
      const slug = slugFor(body, name);
      const position = int(body, 'position', { min: 0, max: 10000, optional: true }) ?? 0;
      const r = await pool.query(
        `insert into categories (restaurant_id, slug, name, position)
       values ($1, $2, $3, $4) returning ${CATEGORY_COLS}`,
        [req.tenant.id, slug, name, position]
      );
      res.status(201).json({ category: r.rows[0] });
    })
  );

  router.patch(
    `${base}/categories/:id`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const id = idParam(req);
      const body = bodyOf(req);
      const entries = defined([
        ['name', str(body, 'name', { max: 120, optional: true })],
        ['position', int(body, 'position', { min: 0, max: 10000, optional: true })],
      ]);
      res.json({
        category: await updateRow('categories', id, req.tenant.id, entries, CATEGORY_COLS),
      });
    })
  );

  router.delete(
    `${base}/categories/:id`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const id = idParam(req);
      const used = await pool.query(
        `select 1 from products
        where restaurant_id = $1 and category_id = $2 and archived_at is null limit 1`,
        [req.tenant.id, id]
      );
      if (used.rowCount) {
        throw new AppError(
          409,
          'category_not_empty',
          'Archive or move the products in this category first'
        );
      }
      await archiveRow('categories', id, req.tenant.id);
      res.status(204).end();
    })
  );

  router.delete(
    `${base}/categories/:id/permanent`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      await hardDeleteRow('categories', idParam(req), req.tenant.id);
      res.status(204).end();
    })
  );

  // ---------- products ----------
  router.get(
    `${base}/products`,
    requireAuth,
    requireRole(...READ),
    handler(async (req, res) => {
      const archived = req.query.archived === 'true';
      const params = [req.tenant.id];
      let extra = '';
      if (req.query.categoryId !== undefined) {
        if (!isUuid(req.query.categoryId)) fail('categoryId is invalid');
        params.push(req.query.categoryId);
        extra = 'and category_id = $2';
      }
      const r = await pool.query(
        `select ${PRODUCT_COLS} from products
        where restaurant_id = $1 and ${
          archived ? 'archived_at is not null' : 'archived_at is null'
        } ${extra} order by position, name`,
        params
      );
      res.json({ products: r.rows });
    })
  );

  router.post(
    `${base}/products`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const body = bodyOf(req);
      const name = str(body, 'name', { max: 120 });
      const slug = slugFor(body, name);
      const price = money(body, 'price');
      const description = str(body, 'description', { min: 0, max: 1000, optional: true }) || null;
      const available = bool(body, 'available', { optional: true }) ?? true;
      const position = int(body, 'position', { min: 0, max: 10000, optional: true }) ?? 0;
      await assertCategory(req.tenant.id, body.categoryId);
      const r = await pool.query(
        `insert into products
         (restaurant_id, category_id, slug, name, description, price, available, position)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning ${PRODUCT_COLS}`,
        [req.tenant.id, body.categoryId, slug, name, description, price, available, position]
      );
      res.status(201).json({ product: r.rows[0] });
    })
  );

  router.patch(
    `${base}/products/:id`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const id = idParam(req);
      const body = bodyOf(req);
      const description = str(body, 'description', { min: 0, max: 1000, optional: true });
      if (body.categoryId !== undefined) await assertCategory(req.tenant.id, body.categoryId);
      const entries = defined([
        ['name', str(body, 'name', { max: 120, optional: true })],
        ['description', description === undefined ? undefined : description || null],
        ['price', money(body, 'price', { optional: true })],
        ['available', bool(body, 'available', { optional: true })],
        ['position', int(body, 'position', { min: 0, max: 10000, optional: true })],
        ['category_id', body.categoryId],
      ]);
      res.json({ product: await updateRow('products', id, req.tenant.id, entries, PRODUCT_COLS) });
    })
  );

  router.delete(
    `${base}/products/:id`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      await archiveRow('products', idParam(req), req.tenant.id);
      res.status(204).end();
    })
  );

  router.delete(
    `${base}/products/:id/permanent`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      await hardDeleteRow('products', idParam(req), req.tenant.id);
      res.status(204).end();
    })
  );

  // ---------- tables ----------
  router.get(
    `${base}/tables`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const r = await pool.query(
        `select ${TABLE_COLS} from tables
        where restaurant_id = $1 and archived_at is null order by label`,
        [req.tenant.id]
      );
      res.json({ tables: r.rows.map((row) => tableOut(row, req.tenant.slug)) });
    })
  );

  router.post(
    `${base}/tables`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const label = str(bodyOf(req), 'label', { max: 40 });
      const r = await pool.query(
        `insert into tables (restaurant_id, label, token) values ($1, $2, $3) returning ${TABLE_COLS}`,
        [req.tenant.id, label, newToken()]
      );
      res.status(201).json({ table: tableOut(r.rows[0], req.tenant.slug) });
    })
  );

  router.post(
    `${base}/tables/:id/rotate-token`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const id = idParam(req);
      const r = await pool.query(
        `update tables set token = $3, token_rotated_at = now()
        where id = $1 and restaurant_id = $2 and archived_at is null returning ${TABLE_COLS}`,
        [id, req.tenant.id, newToken()]
      );
      if (!r.rows[0]) throw notFound();
      res.json({ table: tableOut(r.rows[0], req.tenant.slug) });
    })
  );

  router.patch(
    `${base}/tables/:id`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const id = idParam(req);
      const label = str(bodyOf(req), 'label', { max: 40 });
      const row = await updateRow('tables', id, req.tenant.id, [['label', label]], TABLE_COLS);
      res.json({ table: tableOut(row, req.tenant.slug) });
    })
  );

  // The QR image holds the secret table link, so only owners and managers can fetch it.
  router.get(
    `${base}/tables/:id/qr.svg`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const id = idParam(req);
      const r = await pool.query(
        `select ${TABLE_COLS} from tables where id = $1 and restaurant_id = $2 and archived_at is null`,
        [id, req.tenant.id]
      );
      if (!r.rows[0]) throw notFound();
      const table = tableOut(r.rows[0], req.tenant.slug);
      res.set({
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="qr-${fileSlug(table.label)}.svg"`,
      });
      res.send(qrSvg(table.link));
    })
  );

  router.delete(
    `${base}/tables/:id`,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      await archiveRow('tables', idParam(req), req.tenant.id);
      res.status(204).end();
    })
  );

  return router;
}
