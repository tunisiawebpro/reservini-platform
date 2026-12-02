import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './config/env.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { checkOrigin, loadSession } from './middleware/auth.js';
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
    res.sendFile(path.join(frontendDir, 'customer', 'menu.html'));
  });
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
  app.use('/api/v1/public', publicOrdersRouter({ orderRateLimit: options.orderRateLimit }));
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
