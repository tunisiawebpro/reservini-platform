import express, { Router } from 'express';
import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/AppError.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/tenant.js';
import { handler, idParam, notFoundError } from '../../utils/http.js';
import {
  MAX_IMAGE_BYTES,
  deleteImage,
  detectImageType,
  keyFromUrl,
  saveImage,
} from '../../storage/imageStorage.js';

const WRITE = ['owner', 'manager'];
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];

async function currentUrl(rid, id) {
  const r = await pool.query(
    'select image_url from products where id = $1 and restaurant_id = $2 and archived_at is null',
    [id, rid]
  );
  if (!r.rows[0]) throw notFoundError();
  return r.rows[0].image_url;
}

async function currentLogoUrl(rid) {
  const r = await pool.query('select logo_url from restaurant_settings where restaurant_id = $1', [
    rid,
  ]);
  if (!r.rows[0]) throw notFoundError();
  return r.rows[0].logo_url;
}

export function imagesRouter() {
  const router = Router();
  const path = '/restaurants/:slug/products/:id/image';
  const logoPath = '/restaurants/:slug/branding/logo';

  router.post(
    logoPath,
    requireAuth,
    requireRole(...WRITE),
    express.raw({ type: ALLOWED, limit: MAX_IMAGE_BYTES }),
    handler(async (req, res) => {
      const old = await currentLogoUrl(req.tenant.id);
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw new AppError(
          415,
          'unsupported_media_type',
          'Send the image as image/jpeg, image/png or image/webp'
        );
      }
      const type = detectImageType(req.body);
      if (!type)
        throw new AppError(
          400,
          'validation_error',
          'The file is not a valid JPEG, PNG or WebP image'
        );
      const savedImage = await saveImage(req.body, type.ext);
      await pool.query('update restaurant_settings set logo_url = $1 where restaurant_id = $2', [
        savedImage.url,
        req.tenant.id,
      ]);
      const oldKey = keyFromUrl(old);
      if (oldKey) await deleteImage(oldKey);
      res.status(201).json({ logoUrl: savedImage.url });
    })
  );

  router.delete(
    logoPath,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const old = await currentLogoUrl(req.tenant.id);
      await pool.query('update restaurant_settings set logo_url = null where restaurant_id = $1', [
        req.tenant.id,
      ]);
      const oldKey = keyFromUrl(old);
      if (oldKey) await deleteImage(oldKey);
      res.status(204).end();
    })
  );

  router.post(
    path,
    requireAuth,
    requireRole(...WRITE),
    express.raw({ type: ALLOWED, limit: MAX_IMAGE_BYTES }),
    handler(async (req, res) => {
      const id = idParam(req);
      const old = await currentUrl(req.tenant.id, id);
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        throw new AppError(
          415,
          'unsupported_media_type',
          'Send the image as image/jpeg, image/png or image/webp'
        );
      }
      const type = detectImageType(req.body);
      if (!type)
        throw new AppError(
          400,
          'validation_error',
          'The file is not a valid JPEG, PNG or WebP image'
        );
      const savedImage = await saveImage(req.body, type.ext);
      const imageUrl = savedImage.url;
      await pool.query('update products set image_url = $1 where id = $2 and restaurant_id = $3', [
        imageUrl,
        id,
        req.tenant.id,
      ]);
      const oldKey = keyFromUrl(old);
      if (oldKey) await deleteImage(oldKey);
      res.status(201).json({ imageUrl });
    })
  );

  router.delete(
    path,
    requireAuth,
    requireRole(...WRITE),
    handler(async (req, res) => {
      const id = idParam(req);
      const old = await currentUrl(req.tenant.id, id);
      await pool.query(
        'update products set image_url = null where id = $1 and restaurant_id = $2',
        [id, req.tenant.id]
      );
      const oldKey = keyFromUrl(old);
      if (oldKey) await deleteImage(oldKey);
      res.status(204).end();
    })
  );

  return router;
}
