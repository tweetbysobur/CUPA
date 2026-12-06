// One structured log line per request. Only method, path (no query string),
// status and timing are logged: query strings and bodies may hold user data.
export function requestLogger(logger) {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    req.log = logger.child({ requestId: req.id });
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
      const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
      req.log[level](
        {
          module: 'http',
          method: req.method,
          path: req.baseUrl + req.path,
          status: res.statusCode,
          durationMs: Math.round(durationMs * 10) / 10,
        },
        'request completed',
      );
    });
    next();
  };
}
