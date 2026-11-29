/**
 * Strict job lifecycle state machine with backoff & lease expiration helpers.
 */

const { ConflictError, ValidationError } = require('../errors/app-errors');

const ALLOWED_TRANSITIONS = Object.freeze({
  queued: new Set(['processing', 'cancelled']),
  processing: new Set(['completed', 'retry_wait', 'failed', 'cancelled']),
  retry_wait: new Set(['queued', 'cancelled']),
  completed: new Set(),
  failed: new Set(),
  cancelled: new Set()
});

function assertJobTransition(fromStatus, toStatus) {
  const allowed = ALLOWED_TRANSITIONS[fromStatus];
  if (!allowed) {
    throw new ValidationError(`Unknown job status "${fromStatus}".`);
  }
  if (!allowed.has(toStatus)) {
    throw new ConflictError(`Invalid job state transition: ${fromStatus} -> ${toStatus}`);
  }
}

function computeRetryDelayMs(attemptNumber, baseDelayMs = 2000, maxDelayMs = 120_000) {
  const exp = Math.max(0, attemptNumber - 1);
  return Math.min(maxDelayMs, baseDelayMs * Math.pow(2, exp));
}

module.exports = {
  ALLOWED_TRANSITIONS,
  assertJobTransition,
  computeRetryDelayMs
};
