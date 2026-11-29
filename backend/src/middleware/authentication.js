/**
 * Supabase-compatible JWT authentication middleware & verifier using Node crypto
 * (supports HS256 shared secret, RS256/ES256 public keys, or Supabase /auth/v1/user remote check).
 * NEVER trusts client-supplied x-user-id headers or unverified JWT payloads.
 */

const crypto = require('crypto');
const { AuthenticationError } = require('../errors/app-errors');

function decodeBase64UrlJson(segment) {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((segment.length + 3) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
}

function base64UrlToBuffer(segment) {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((segment.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function verifyJwtToken(token, options = {}) {
  if (!token || typeof token !== 'string') {
    throw new AuthenticationError('Missing bearer token.');
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new AuthenticationError('Malformed JWT.');
  }
  const [rawHeader, rawPayload, rawSig] = parts;
  let header;
  let payload;
  try {
    header = decodeBase64UrlJson(rawHeader);
    payload = decodeBase64UrlJson(rawPayload);
  } catch (_) {
    throw new AuthenticationError('Malformed JWT JSON encoding.');
  }

  const signingInput = `${rawHeader}.${rawPayload}`;
  const sigBuf = base64UrlToBuffer(rawSig);

  if (header.alg === 'HS256') {
    if (!options.jwtSecret) {
      throw new AuthenticationError('HS256 verifier is not configured.');
    }
    const expected = crypto.createHmac('sha256', options.jwtSecret).update(signingInput).digest();
    if (sigBuf.length !== expected.length || !crypto.timingSafeEqual(sigBuf, expected)) {
      throw new AuthenticationError('Invalid JWT signature.');
    }
  } else if (header.alg === 'RS256' || header.alg === 'ES256') {
    if (!options.publicKey) {
      throw new AuthenticationError(`${header.alg} public key is not configured.`);
    }
    const keyObj = typeof options.publicKey === 'string' || options.publicKey instanceof crypto.KeyObject
      ? options.publicKey
      : crypto.createPublicKey({ key: options.publicKey, format: 'jwk' });

    const verifyOpts = header.alg === 'ES256' ? { key: keyObj, dsaEncoding: 'ieee-p1363' } : keyObj;
    const valid = crypto.verify('sha256', Buffer.from(signingInput, 'utf8'), verifyOpts, sigBuf);
    if (!valid) {
      throw new AuthenticationError('Invalid asymmetric JWT signature.');
    }
  } else {
    throw new AuthenticationError(`Unsupported JWT algorithm "${header.alg}".`);
  }

  const nowSec = Math.floor((options.nowMs || Date.now()) / 1000);
  if (typeof payload.exp === 'number' && payload.exp <= nowSec) {
    throw new AuthenticationError('Token has expired.');
  }
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 5) {
    throw new AuthenticationError('Token is not valid yet.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new AuthenticationError('Token missing subject (sub).');
  }

  return {
    id: payload.sub,
    email: payload.email || '',
    role: payload.app_metadata?.role || payload.user_role || 'user',
    claims: payload
  };
}

function createAuthMiddleware(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  async function authenticateRequest(req) {
    const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
    const match = typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null;
    if (!match) {
      throw new AuthenticationError('Missing Authorization Bearer token.');
    }
    const token = match[1].trim();

    if (options.jwtSecret || options.publicKey) {
      const user = verifyJwtToken(token, {
        jwtSecret: options.jwtSecret,
        publicKey: options.publicKey,
        nowMs: options.nowMs
      });
      req.user = user;
      return user;
    }

    if (options.supabaseUrl && options.supabaseAnonKey && fetchImpl) {
      const res = await fetchImpl(`${options.supabaseUrl}/auth/v1/user`, {
        method: 'GET',
        headers: {
          apikey: options.supabaseAnonKey,
          Authorization: `Bearer ${token}`
        }
      });
      if (!res.ok) {
        throw new AuthenticationError('Invalid or expired session token.');
      }
      const data = await res.json();
      if (!data?.id) {
        throw new AuthenticationError('Supabase user response missing user id.');
      }
      const user = {
        id: data.id,
        email: data.email || '',
        role: data.app_metadata?.role || 'user',
        claims: data
      };
      req.user = user;
      return user;
    }

    throw new AuthenticationError('Authentication backend is not configured.');
  }

  return { authenticateRequest };
}

module.exports = {
  verifyJwtToken,
  createAuthMiddleware
};
