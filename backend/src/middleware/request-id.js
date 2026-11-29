/**
 * Assigns a safe correlation requestId to each incoming request and response header.
 */

const crypto = require('crypto');
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

function attachRequestId(req, res) {
  const incoming = req.headers?.['x-request-id'];
  const requestId = (typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming))
    ? incoming
    : crypto.randomUUID();
  req.requestId = requestId;
  if (res && typeof res.setHeader === 'function') {
    res.setHeader('X-Request-Id', requestId);
  }
  return requestId;
}

module.exports = { attachRequestId };
