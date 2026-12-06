import crypto from 'node:crypto';
import { logger } from '../config/logger.js';

const REQUEST_ID_HEADER = 'x-request-id';

export function sanitizeRequestPath(requestUrl) {
  return requestUrl
    .replace(/(\/api\/v1\/public\/orders\/)[A-Za-z0-9_-]{32,100}(?=\/|[?#]|$)/g, '$1[redacted]')
    .replace(
      /(\/api\/v1\/public\/restaurants\/[a-z0-9-]+\/tables\/)[A-Za-z0-9_-]{32,100}(?=\/|[?#]|$)/gi,
      '$1[redacted]'
    )
    .replace(/([?&](?:token|table)=)[^&]*/gi, '$1[redacted]');
}

// Attaches a request id (honouring an inbound one) and logs one structured
// line per request. The id is echoed back so a client can quote it in a
// support request, and it is attached to the response for the error handler.
export function requestLogger(req, res, next) {
  const inbound = req.get(REQUEST_ID_HEADER);
  req.id = inbound && inbound.length <= 100 ? inbound : crypto.randomUUID();
  res.setHeader(REQUEST_ID_HEADER, req.id);

  const start = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    logger.info(
      {
        reqId: req.id,
        method: req.method,
        path: sanitizeRequestPath(req.originalUrl),
        status: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
        userId: req.user?.id,
        tenantId: req.tenant?.id,
        role: req.tenant?.role,
      },
      'request completed'
    );
  });

  next();
}
