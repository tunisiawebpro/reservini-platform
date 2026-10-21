import crypto from 'node:crypto';
import { AppError } from './AppError.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const isUuid = (v) => typeof v === 'string' && UUID_RE.test(v);

export function fail(message) {
  throw new AppError(400, 'validation_error', message);
}

export function bodyOf(req) {
  const b = req.body ?? {};
  if (typeof b !== 'object' || Array.isArray(b)) fail('Request body must be a JSON object');
  return b;
}

export function str(body, key, { min = 1, max, optional = false } = {}) {
  const v = body[key];
  if (v === undefined || v === null) {
    if (optional) return undefined;
    fail(`${key} is required`);
  }
  if (typeof v !== 'string') fail(`${key} must be a string`);
  const t = v.trim();
  if (t.length < min || t.length > max) fail(`${key} must be between ${min} and ${max} characters`);
  return t;
}

export function int(body, key, { min, max, optional = false } = {}) {
  const v = body[key];
  if (v === undefined) {
    if (optional) return undefined;
    fail(`${key} is required`);
  }
  if (!Number.isInteger(v) || v < min || v > max)
    fail(`${key} must be an integer between ${min} and ${max}`);
  return v;
}

export function bool(body, key, { optional = false } = {}) {
  const v = body[key];
  if (v === undefined) {
    if (optional) return undefined;
    fail(`${key} is required`);
  }
  if (typeof v !== 'boolean') fail(`${key} must be true or false`);
  return v;
}

export function money(body, key, { optional = false } = {}) {
  const v = body[key];
  if (v === undefined) {
    if (optional) return undefined;
    fail(`${key} is required`);
  }
  const s = typeof v === 'number' ? String(v) : v;
  if (typeof s !== 'string' || !/^\d{1,9}(\.\d{1,3})?$/.test(s.trim())) {
    fail(`${key} must be a non-negative amount with at most 3 decimals`);
  }
  return s.trim();
}

export function slugify(text) {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function slugFor(body, name) {
  if (body.slug !== undefined) {
    const s = str(body, 'slug', { max: 80 });
    if (!SLUG_RE.test(s)) fail('slug must use lowercase letters, digits and single dashes');
    return s;
  }
  return slugify(name) || `item-${crypto.randomBytes(3).toString('hex')}`;
}
