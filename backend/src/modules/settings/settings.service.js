import { pool } from '../../db/pool.js';
import { AppError } from '../../utils/AppError.js';
import { fail } from '../../utils/validate.js';

const LOCALES = Object.freeze(['fr', 'ar', 'en']);
const THEMES = Object.freeze(['classic', 'sage', 'ocean', 'berry']);
const CURRENCY_RE = /^[A-Z]{3}$/;

// The settings row is created automatically when a restaurant is created, so
// a missing row means the trigger did not run. Treat it as a hard failure
// rather than silently creating defaults.
const SETTINGS_COLS = `currency, timezone, locale, theme,
       dine_in_enabled as "dineInEnabled",
       takeaway_enabled as "takeawayEnabled",
       accepting_orders as "acceptingOrders",
       service_charge_rate::text as "serviceChargeRate",
       tax_rate::text as "taxRate",
       tagline, logo_url as "logoUrl", cover_url as "coverUrl",
       review_url as "reviewUrl", brand_color as "brandColor", phone, address,
       updated_at as "updatedAt"`;

export async function readSettings(restaurantId) {
  // The row is created by a trigger when the restaurant is created. A row
  // that is missing anyway (deleted out of band, or an older data set) is
  // recreated with the defaults rather than failing the request.
  await pool.query(
    `insert into restaurant_settings (restaurant_id) values ($1) on conflict do nothing`,
    [restaurantId]
  );
  const r = await pool.query(
    `select ${SETTINGS_COLS} from restaurant_settings where restaurant_id = $1`,
    [restaurantId]
  );
  if (!r.rows[0]) {
    throw new AppError(500, 'settings_missing', 'Restaurant settings are not initialised');
  }
  return r.rows[0];
}

function optionalString(body, key, { max, pattern, patternMessage }) {
  const v = body[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') fail(`${key} must be a string`);
  const t = v.trim();
  if (t.length === 0) fail(`${key} must not be empty`);
  if (t.length > max) fail(`${key} must be at most ${max} characters`);
  if (pattern && !pattern.test(t)) fail(patternMessage);
  return t;
}

function optionalBool(body, key) {
  const v = body[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'boolean') fail(`${key} must be true or false`);
  return v;
}

// A rate is a fraction between 0 and 1, for example 0.07 for 7 percent.
// It is validated as a string so that no floating point rounding happens.
function optionalRate(body, key) {
  const v = body[key];
  if (v === undefined || v === null) return undefined;
  const s = typeof v === 'number' ? String(v) : v;
  if (typeof s !== 'string') fail(`${key} must be a number between 0 and 1`);
  const t = s.trim();
  if (!/^\d+(\.\d{1,4})?$/.test(t)) {
    fail(`${key} must be a number between 0 and 1 with at most 4 decimals`);
  }
  if (Number(t) > 1) fail(`${key} must be between 0 and 1`);
  return t;
}

// Optional text that may be cleared by sending null or an empty string.
function nullableText(body, key, { max, pattern, patternMessage }) {
  const v = body[key];
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== 'string') fail(`${key} must be a string or null`);
  const t = v.trim();
  if (t === '') return null;
  if (t.length > max) fail(`${key} must be at most ${max} characters`);
  if (pattern && !pattern.test(t)) fail(patternMessage);
  return t;
}

const httpsUrl = (key) => ({
  max: 500,
  pattern: /^https:\/\/[^\s<>"']+$/i,
  patternMessage: `${key} must be a valid https:// URL`,
});
const logoImageUrl = {
  max: 500,
  pattern: /^(?:https:\/\/[^\s<>"']+|\/uploads\/[a-f0-9]{32}\.(?:jpg|png|webp))$/i,
  patternMessage: 'logoUrl must be an https:// URL or a managed image URL',
};

export function parseSettingsPatch(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    fail('Request body must be a JSON object');
  }

  const currency = optionalString(body, 'currency', {
    max: 3,
    pattern: CURRENCY_RE,
    patternMessage: 'currency must be a 3 letter uppercase code such as TND',
  });
  const timezone = optionalString(body, 'timezone', {
    max: 64,
    label: 'timezone',
    pattern: /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)+$/,
    patternMessage: 'timezone must look like Africa/Tunis',
  });
  const locale = optionalString(body, 'locale', { max: 5 });
  if (locale !== undefined && !LOCALES.includes(locale)) {
    fail('locale must be one of fr, ar, en');
  }
  const theme = optionalString(body, 'theme', { max: 24 });
  if (theme !== undefined && !THEMES.includes(theme)) {
    fail(`theme must be one of ${THEMES.join(', ')}`);
  }

  const patch = {
    currency,
    timezone,
    locale,
    theme,
    dineInEnabled: optionalBool(body, 'dineInEnabled'),
    takeawayEnabled: optionalBool(body, 'takeawayEnabled'),
    acceptingOrders: optionalBool(body, 'acceptingOrders'),
    serviceChargeRate: optionalRate(body, 'serviceChargeRate'),
    taxRate: optionalRate(body, 'taxRate'),
    tagline: nullableText(body, 'tagline', { max: 140 }),
    logoUrl: nullableText(body, 'logoUrl', logoImageUrl),
    coverUrl: nullableText(body, 'coverUrl', httpsUrl('coverUrl')),
    reviewUrl: nullableText(body, 'reviewUrl', httpsUrl('reviewUrl')),
    brandColor: nullableText(body, 'brandColor', {
      max: 7,
      pattern: /^#[0-9a-fA-F]{6}$/,
      patternMessage: 'brandColor must look like #1A73E8',
    }),
    phone: nullableText(body, 'phone', {
      max: 30,
      pattern: /^[0-9+()\-\s.]{6,30}$/,
      patternMessage: 'phone is not valid',
    }),
    address: nullableText(body, 'address', { max: 200 }),
  };

  const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
  if (entries.length === 0) fail('No fields to update');
  return patch;
}

// The column names are fixed constants of this module, never client input.
const COLUMN_BY_FIELD = Object.freeze({
  currency: 'currency',
  timezone: 'timezone',
  locale: 'locale',
  theme: 'theme',
  dineInEnabled: 'dine_in_enabled',
  takeawayEnabled: 'takeaway_enabled',
  acceptingOrders: 'accepting_orders',
  serviceChargeRate: 'service_charge_rate',
  taxRate: 'tax_rate',
  tagline: 'tagline',
  logoUrl: 'logo_url',
  coverUrl: 'cover_url',
  reviewUrl: 'review_url',
  brandColor: 'brand_color',
  phone: 'phone',
  address: 'address',
});

export async function writeSettings(restaurantId, patch) {
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
  const sets = entries.map(([field], i) => `${COLUMN_BY_FIELD[field]} = $${i + 2}`).join(', ');

  // Make sure the row exists before updating it.
  await pool.query(
    `insert into restaurant_settings (restaurant_id) values ($1) on conflict do nothing`,
    [restaurantId]
  );

  const r = await pool.query(
    `update restaurant_settings set ${sets} where restaurant_id = $1 returning ${SETTINGS_COLS}`,
    [restaurantId, ...entries.map(([, v]) => v)]
  );
  if (!r.rows[0]) {
    throw new AppError(404, 'not_found', 'Not found');
  }
  return r.rows[0];
}
