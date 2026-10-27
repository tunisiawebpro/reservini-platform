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
  urlForKey,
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

export function imagesRouter() {
  const router = Router();
  const path = '/restaurants/:slug/products/:id/image';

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
      const key = await saveImage(req.body, type.ext);
      const imageUrl = urlForKey(key);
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
