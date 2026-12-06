import { AppError } from '../utils/errors.js';
import { sendError } from '../utils/response.js';

// Central error handler. Only errors marked `expose` return their message.
// Everything else returns a generic message, and never a stack trace,
// database error or provider response.
export function errorHandler(logger, { isProduction }) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    let appError = err;
    if (err?.type === 'entity.too.large') {
      appError = new AppError('The request body is too large.', { status: 413, code: 'PAYLOAD_TOO_LARGE', category: 'validation', expose: true });
    } else if (err?.type === 'entity.parse.failed') {
      appError = new AppError('The request body is not valid JSON.', { status: 400, code: 'INVALID_JSON', category: 'validation', expose: true });
    } else if (!(err instanceof AppError)) {
      appError = new AppError('Unexpected error.', { cause: err });
    }

    const log = req.log || logger;
    const context = { module: 'error-handler', errorCategory: appError.category, code: appError.code, status: appError.status };
    if (appError.status >= 500) log.error({ ...context, err }, 'request failed');
    else log.warn(context, 'request rejected');

    const body = {
      code: appError.code,
      message: appError.expose ? appError.message : 'An internal error occurred.',
    };
    if (appError.expose && appError.details !== undefined) body.details = appError.details;
    if (!isProduction && !appError.expose) body.debug = { name: err?.name };

    if (res.headersSent) return next(err);
    if (appError.retryAfterSeconds) res.set('Retry-After', String(appError.retryAfterSeconds));
    return sendError(res, appError.status, body);
  };
}
