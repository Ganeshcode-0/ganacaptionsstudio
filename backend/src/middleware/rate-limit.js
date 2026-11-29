/**
 * Configurable sliding-window in-memory rate limiter for API endpoints.
 */

const { RateLimitError } = require('../errors/app-errors');

function createRateLimiter(options = {}) {
  const windowMs = options.windowMs || 60_000;
  const maxRequests = options.maxRequests || 60;
  const nowFn = options.nowFn || (() => Date.now());
  const buckets = new Map();

  function check(key) {
    const now = nowFn();
    const cutoff = now - windowMs;
    const timestamps = (buckets.get(key) || []).filter(ts => ts > cutoff);
    if (timestamps.length >= maxRequests) {
      const oldest = timestamps[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      buckets.set(key, timestamps);
      throw new RateLimitError('Rate limit exceeded', retryAfterSeconds);
    }
    timestamps.push(now);
    buckets.set(key, timestamps);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - timestamps.length),
      limit: maxRequests
    };
  }

  function reset(key) {
    if (key) buckets.delete(key);
    else buckets.clear();
  }

  return { check, reset };
}

module.exports = { createRateLimiter };
