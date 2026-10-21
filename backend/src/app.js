import express from 'express';
import helmet from 'helmet';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { checkOrigin, loadSession } from './middleware/auth.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { membersRouter } from './modules/members/members.routes.js';
import { menuRouter } from './modules/menu/menu.routes.js';
import { optionsRouter } from './modules/menu/options.routes.js';
import { publicRouter } from './modules/public/public.routes.js';
import { publicOrdersRouter } from './modules/orders/orders.public.routes.js';
import { checkConnection } from './db/pool.js';

export function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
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

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
