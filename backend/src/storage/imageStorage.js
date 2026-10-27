// Object storage abstraction for product photos. Local disk today; swap the functions for S3 later.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const KEY_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

// The type is decided from the file's own bytes, never from the name or the Content-Type header.
export function detectImageType(buf) {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return { ext: 'png', mime: 'image/png' };
  if (
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  )
    return { ext: 'webp', mime: 'image/webp' };
  return null;
}

// Works even if config/env.js has no uploadDir entry yet.
export const uploadDir = () => path.resolve(env.uploadDir ?? process.env.UPLOAD_DIR ?? 'uploads');
export const urlForKey = (key) => `/uploads/${key}`;
export const keyFromUrl = (url) =>
  typeof url === 'string' && url.startsWith('/uploads/') && KEY_RE.test(url.slice(9))
    ? url.slice(9)
    : null;

export async function saveImage(buf, ext) {
  const key = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  await fs.mkdir(uploadDir(), { recursive: true });
  await fs.writeFile(path.join(uploadDir(), key), buf, { flag: 'wx' });
  return key;
}

export async function deleteImage(key) {
  if (!KEY_RE.test(key)) return;
  await fs.rm(path.join(uploadDir(), key), { force: true });
}
