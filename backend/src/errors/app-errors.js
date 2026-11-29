/**
 * Standardized application error classes for HTTP APIs, workers, storage, and billing.
 */

class AppError extends Error {
  /**
   * @param {string} message
   * @param {object} [options]
   * @param {string} [options.code]
   * @param {number} [options.statusCode]
   * @param {unknown} [options.details]
   * @param {boolean} [options.expose]
   * @param {Error} [options.cause]
   */
  constructor(message, options = {}) {
    super(message, options.cause ? { cause: options.cause } : undefined);
    this.name = this.constructor.name;
    this.code = options.code || 'INTERNAL_ERROR';
    this.statusCode = Number.isInteger(options.statusCode) ? options.statusCode : 500;
    this.details = options.details;
    this.expose = typeof options.expose === 'boolean' ? options.expose : this.statusCode < 500;
  }

  /**
   * Formats error payload safely for HTTP/API JSON responses without leaking stack traces or internals.
   * @param {string} [requestId]
   */
  toJSON(requestId) {
    const body = {
      success: false,
      error: {
        code: this.code,
        message: this.expose ? this.message : 'Internal server error',
        ...(requestId ? { requestId } : {})
      }
    };
    if (this.expose && this.details !== undefined) {
      body.error.details = this.details;
    }
    return body;
  }
}

class ValidationError extends AppError {
  constructor(message = 'Validation failed', details) {
    super(message, { code: 'VALIDATION_ERROR', statusCode: 400, details, expose: true });
  }
}

class AuthenticationError extends AppError {
  constructor(message = 'Authentication required') {
    super(message, { code: 'AUTHENTICATION_REQUIRED', statusCode: 401, expose: true });
  }
}

class ForbiddenError extends AppError {
  constructor(message = 'Access forbidden') {
    super(message, { code: 'FORBIDDEN', statusCode: 403, expose: true });
  }
}

class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(message, { code: 'NOT_FOUND', statusCode: 404, expose: true });
  }
}

class ConflictError extends AppError {
  constructor(message = 'Resource conflict', details) {
    super(message, { code: 'CONFLICT', statusCode: 409, details, expose: true });
  }
}

class PayloadTooLargeError extends AppError {
  constructor(message = 'Payload exceeds maximum allowed size', details) {
    super(message, { code: 'PAYLOAD_TOO_LARGE', statusCode: 413, details, expose: true });
  }
}

class RateLimitError extends AppError {
  constructor(message = 'Too many requests', retryAfterSeconds = 60) {
    super(message, {
      code: 'RATE_LIMITED',
      statusCode: 429,
      details: { retryAfterSeconds },
      expose: true
    });
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

class QuotaExceededError extends AppError {
  constructor(message = 'Plan quota exceeded', details) {
    super(message, { code: 'QUOTA_EXCEEDED', statusCode: 402, details, expose: true });
  }
}

class ProviderError extends AppError {
  constructor(message, options = {}) {
    const statusCode = options.statusCode || 502;
    super(message, {
      code: options.code || 'PROVIDER_ERROR',
      statusCode,
      details: options.details,
      expose: options.expose !== undefined ? options.expose : true,
      cause: options.cause
    });
    this.provider = options.provider || 'unknown';
    this.upstreamStatus = options.upstreamStatus || null;
    this.retryable = Boolean(options.retryable);
  }
}

class StorageError extends AppError {
  constructor(message, options = {}) {
    super(message, {
      code: options.code || 'STORAGE_ERROR',
      statusCode: options.statusCode || 502,
      details: options.details,
      expose: options.expose !== undefined ? options.expose : false,
      cause: options.cause
    });
  }
}

class DatabaseError extends AppError {
  constructor(message = 'Database operation failed', options = {}) {
    super(message, {
      code: options.code || 'DATABASE_ERROR',
      statusCode: options.statusCode || 500,
      expose: false,
      cause: options.cause
    });
  }
}

class WebhookSignatureError extends AppError {
  constructor(message = 'Invalid webhook signature') {
    super(message, { code: 'INVALID_WEBHOOK_SIGNATURE', statusCode: 401, expose: true });
  }
}

class TimeoutError extends AppError {
  constructor(message = 'Operation timed out', options = {}) {
    super(message, {
      code: options.code || 'TIMEOUT',
      statusCode: options.statusCode || 504,
      details: options.details,
      expose: true,
      cause: options.cause
    });
  }
}

module.exports = {
  AppError,
  ValidationError,
  AuthenticationError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  PayloadTooLargeError,
  RateLimitError,
  QuotaExceededError,
  ProviderError,
  StorageError,
  DatabaseError,
  WebhookSignatureError,
  TimeoutError
};
