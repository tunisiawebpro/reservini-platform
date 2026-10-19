export function notFound(req, res) {
  res.status(404).json({ error: { code: 'not_found', message: 'Route not found' } });
}

export function errorHandler(err, req, res, next) {
  const status = err.status ?? 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    error: {
      code: err.code ?? 'internal_error',
      message: status >= 500 ? 'Internal server error' : err.message,
      details: status >= 500 ? undefined : err.details,
    },
  });
}
