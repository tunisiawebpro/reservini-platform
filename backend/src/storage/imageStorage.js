// Product photos use local disk by default or Cloudinary for ephemeral hosts.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const KEY_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;
const CLOUDINARY_KEY_RE = /^[a-f0-9]{32}$/;
const IMAGE_MIME_TYPES = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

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
export function keyFromUrl(url) {
  if (typeof url !== 'string') return null;
  if (url.startsWith('/uploads/') && KEY_RE.test(url.slice(9))) return url.slice(9);
  if (env.imageStorageProvider !== 'cloudinary') return null;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (
    segments.length < 4 ||
    segments[0] !== env.cloudinary.cloudName ||
    segments[1] !== 'image' ||
    segments[2] !== 'upload'
  ) {
    return null;
  }
  const assetSegments = segments.slice(3);
  if (assetSegments[0].startsWith('v') && /^v\d+$/.test(assetSegments[0])) {
    assetSegments.shift();
  }
  if (assetSegments.length !== 1) return null;
  const match = /^([a-f0-9]{32})\.(jpg|png|webp)$/.exec(assetSegments[0]);
  return match?.[1] ?? null;
}

function cloudinarySignature(params) {
  const payload = Object.entries(params)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join('&');
  return crypto.createHash('sha1').update(`${payload}${env.cloudinary.apiSecret}`).digest('hex');
}

function cloudinaryEndpoint(action) {
  return `https://api.cloudinary.com/v1_1/${env.cloudinary.cloudName}/image/${action}`;
}

async function cloudinaryResponse(response, operation) {
  const body = await response.json();
  if (!response.ok) {
    const detail = typeof body?.error?.message === 'string' ? `: ${body.error.message}` : '';
    throw new Error(`Cloudinary ${operation} failed with status ${response.status}${detail}`);
  }
  return body;
}

async function saveCloudinaryImage(buf, ext, key) {
  const timestamp = Math.floor(Date.now() / 1000);
  const params = { public_id: key, timestamp };
  const form = new FormData();
  form.set('file', new Blob([buf], { type: IMAGE_MIME_TYPES[ext] }), `${key}.${ext}`);
  form.set('api_key', env.cloudinary.apiKey);
  form.set('public_id', key);
  form.set('timestamp', String(timestamp));
  form.set('signature', cloudinarySignature(params));

  const response = await fetch(cloudinaryEndpoint('upload'), {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(15_000),
  });
  const body = await cloudinaryResponse(response, 'upload');
  if (body.public_id !== key || keyFromUrl(body.secure_url) !== key) {
    throw new Error('Cloudinary returned an unexpected image identifier or URL');
  }
  return { key, url: body.secure_url };
}

export async function saveImage(buf, ext) {
  if (!Object.hasOwn(IMAGE_MIME_TYPES, ext)) throw new TypeError('Unsupported image extension');
  const randomKey = crypto.randomBytes(16).toString('hex');
  if (env.imageStorageProvider === 'cloudinary') {
    return saveCloudinaryImage(buf, ext, randomKey);
  }

  const key = `${randomKey}.${ext}`;
  await fs.mkdir(uploadDir(), { recursive: true });
  await fs.writeFile(path.join(uploadDir(), key), buf, { flag: 'wx' });
  return { key, url: urlForKey(key) };
}

export async function deleteImage(key) {
  if (env.imageStorageProvider === 'cloudinary') {
    if (typeof key !== 'string' || !CLOUDINARY_KEY_RE.test(key)) return;

    const timestamp = Math.floor(Date.now() / 1000);
    const params = { public_id: key, timestamp };
    const form = new FormData();
    form.set('api_key', env.cloudinary.apiKey);
    form.set('public_id', key);
    form.set('timestamp', String(timestamp));
    form.set('signature', cloudinarySignature(params));

    const response = await fetch(cloudinaryEndpoint('destroy'), {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    const body = await cloudinaryResponse(response, 'delete');
    if (!['ok', 'not found'].includes(body.result)) {
      throw new Error(`Cloudinary delete returned unexpected result: ${body.result}`);
    }
    return;
  }

  if (typeof key === 'string' && KEY_RE.test(key)) {
    await fs.rm(path.join(uploadDir(), key), { force: true });
  }
}
