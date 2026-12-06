import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './config/env.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { checkOrigin, loadSession, parseCookies } from './middleware/auth.js';
import { requestLogger } from './middleware/requestLogger.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { membersRouter } from './modules/members/members.routes.js';
import { menuRouter } from './modules/menu/menu.routes.js';
import { optionsRouter } from './modules/menu/options.routes.js';
import { imagesRouter } from './modules/menu/images.routes.js';
import { publicRouter } from './modules/public/public.routes.js';
import { publicOrdersRouter } from './modules/orders/orders.public.routes.js';
import { staffOrdersRouter } from './modules/orders/orders.staff.routes.js';
import { ordersStreamRouter } from './modules/orders/orders.stream.routes.js';
import { settingsRouter } from './modules/settings/settings.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { reportsRouter } from './modules/reports/reports.routes.js';
import { uploadDir } from './storage/imageStorage.js';
import { checkConnection } from './db/pool.js';

const PUBLIC_VENUE_COOKIE = 'reservini_public_venue';
const RESTAURANT_SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CLIENT_FLOW_PATHS = new Set(['/customer/order.html']);
const AUTH_ENTRY_PATHS = new Set(['/login.html', '/invite.html']);

function publicVenueSlug(req) {
  const slug = parseCookies(req.headers.cookie)[PUBLIC_VENUE_COOKIE];
  return slug && slug.length <= 80 && RESTAURANT_SLUG_RE.test(slug) ? slug : null;
}

function setPublicVenueCookie(res, slug) {
  const secure = env.nodeEnv === 'production' ? '; Secure' : '';
  res.append(
    'Set-Cookie',
    `${PUBLIC_VENUE_COOKIE}=${slug}; Path=/; Max-Age=21600; SameSite=Lax; HttpOnly${secure}`
  );
}

function clearPublicVenueCookie(res) {
  const secure = env.nodeEnv === 'production' ? '; Secure' : '';
  res.append(
    'Set-Cookie',
    `${PUBLIC_VENUE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly${secure}`
  );
}

function restrictAnonymousPages(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();

  const page = req.path;
  const isDocument = page === '/' || page === '/index.html' || page.endsWith('.html');
  if (!isDocument) return next();

  const venueSlug = publicVenueSlug(req);
  if (page === '/' || page === '/index.html') {
    if (!venueSlug) return next();
    return loadSession(req, res, (err) => {
      if (err) return next(err);
      if (req.user) {
        clearPublicVenueCookie(res);
        return next();
      }
      return res.redirect(302, `/r/${encodeURIComponent(venueSlug)}`);
    });
  }

  if (
    AUTH_ENTRY_PATHS.has(page) ||
    page === '/customer/track.html' ||
    (CLIENT_FLOW_PATHS.has(page) && venueSlug)
  ) {
    return next();
  }

  return loadSession(req, res, (err) => {
    if (err) return next(err);
    if (req.user) {
      clearPublicVenueCookie(res);
      return next();
    }
    if (venueSlug) return res.redirect(302, `/r/${encodeURIComponent(venueSlug)}`);
    return res.redirect(302, '/login.html');
  });
}

export function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (env.trustProxyHops > 0) app.set('trust proxy', env.trustProxyHops);
  // Full helmet (nosniff, frame protection, HSTS, ...) with a strict CSP: no inline scripts and
  // no inline event handlers (every page loads its script from a file). Inline styles are allowed
  // because the UI sets style attributes. data: images are used for the photo preview.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: [
            "'self'",
            'data:',
            ...(env.imageStorageProvider === 'cloudinary' ? ['https://res.cloudinary.com'] : []),
          ],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          // Only upgrade to https in production; browsers such as Safari would break plain-http localhost.
          upgradeInsecureRequests: env.nodeEnv === 'production' ? [] : null,
        },
      },
    })
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(requestLogger);

  // Serve the frontend from the same origin as the API so that HttpOnly
  // session cookies work without CORS. The frontend lives in frontend/public.
  const frontendDir = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    'frontend',
    'public'
  );
  // Link printed on QR codes and NFC cards: /r/:slug?table=:token. It opens the menu directly
  // (no redirect, no landing page): the venue comes from the path and the table from the query.
  app.get('/r/:slug', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (RESTAURANT_SLUG_RE.test(req.params.slug)) {
      setPublicVenueCookie(res, req.params.slug);
    }
    res.sendFile(path.join(frontendDir, 'customer', 'menu.html'));
  });
  app.get('/customer/menu.html', (req, res) => {
    const requestedSlug =
      typeof req.query.slug === 'string' && RESTAURANT_SLUG_RE.test(req.query.slug)
        ? req.query.slug
        : publicVenueSlug(req);
    if (!requestedSlug) return res.redirect(302, '/');
    const table =
      typeof req.query.table === 'string' && req.query.table.length <= 100
        ? `?table=${encodeURIComponent(req.query.table)}`
        : '';
    return res.redirect(302, `/r/${encodeURIComponent(requestedSlug)}${table}`);
  });
  app.use(restrictAnonymousPages);
  // Product photos: random file names, served as static files that can never be executed.
  app.use(
    '/uploads',
    express.static(uploadDir(), {
      index: false,
      dotfiles: 'ignore',
      immutable: true,
      maxAge: '30d',
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'");
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      },
    })
  );
  app.use(express.static(frontendDir));

  app.use(
    cors({
      origin(origin, callback) {
        // Same-origin and non-browser clients send no Origin header.
        if (!origin) return callback(null, true);
        if (env.allowedOrigins.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Idempotency-Key', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id'],
      maxAge: 600,
    })
  );
  app.use(checkOrigin);
  app.use(loadSession);

  app.get('/api/v1/health', async (req, res) => {
    let database = 'ok';
    try {
      await checkConnection();
    } catch {
      database = 'unavailable';
    }
    res.status(database === 'ok' ? 200 : 503).json({
      status: database === 'ok' ? 'ok' : 'degraded',
      database,
      time: new Date().toISOString(),
    });
  });

  app.use('/api/v1/auth', authRouter());
  app.use('/api/v1/public', publicRouter());
  app.use(
    '/api/v1/public',
    publicOrdersRouter({
      orderRateLimit: options.orderRateLimit,
      pushService: options.pushService,
    })
  );
  app.use('/api/v1', membersRouter());
  app.use('/api/v1', menuRouter());
  app.use('/api/v1', optionsRouter());
  app.use('/api/v1', imagesRouter());
  // The stream router must come first: "/orders/stream" would otherwise match "/orders/:id".
  app.use('/api/v1', ordersStreamRouter({ heartbeatMs: options.streamHeartbeatMs }));
  app.use('/api/v1', staffOrdersRouter());
  app.use('/api/v1', settingsRouter());
  app.use('/api/v1', adminRouter());
  app.use('/api/v1', reportsRouter());

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
