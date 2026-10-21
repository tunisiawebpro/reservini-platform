import { logger } from '../config/logger.js';

export function notFound(req, res) {
  res.status(404).json({ error: { code: 'not_found', message: 'Route not found' } });
}

export function errorHandler(err, req, res, next) {
  const status = err.status ?? 500;
  const payload = {
    reqId: req.id,
    method: req.method,
    path: req.originalUrl,
    status,
    code: err.code ?? 'internal_error',
    userId: req.user?.id,
    tenantId: req.tenant?.id,
    err: { message: err.message, stack: err.stack },
  };

  if (status >= 500) {
    logger.error(payload, 'request failed');
  } else {
    logger.warn({ ...payload, err: { message: err.message } }, 'request rejected');
  }

  // The body stays identical for every error of a given kind so that a
  // cross-tenant 404 cannot be told apart from a "does not exist" 404. The
  // request id is therefore only exposed through the X-Request-Id header.
  res.status(status).json({
    error: {
      code: err.code ?? 'internal_error',
      message: status >= 500 ? 'Internal server error' : err.message,
      details: status >= 500 ? undefined : err.details,
    },
  });
}
