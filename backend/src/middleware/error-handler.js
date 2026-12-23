/**
 * Centralized error-to-HTTP serializer with secret-safe structured logging.
 */

const { AppError, RateLimitError } = require('../errors/app-errors');

function sendJsonError(res, err, options = {}) {
  const requestId = options.requestId;
  const logger = options.logger;

  const appErr = err instanceof AppError
    ? err
    : new AppError(err?.message || 'Internal server error', {
        code: 'INTERNAL_ERROR',
        statusCode: 500,
        expose: false,
        cause: err
      });

  if (logger) {
    const level = appErr.statusCode >= 500 ? 'error' : 'warn';
    logger[level]('Request failed', {
      requestId,
      code: appErr.code,
      statusCode: appErr.statusCode,
      err: appErr
    });
  }

  if (res.destroyed || res.headersSent || res.writableEnded) return;

  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff'
  };
  if (appErr instanceof RateLimitError) {
    headers['Retry-After'] = String(appErr.retryAfterSeconds || 60);
  }

  res.writeHead(appErr.statusCode, headers);
  res.end(JSON.stringify(appErr.toJSON(requestId)));
}

module.exports = { sendJsonError };
