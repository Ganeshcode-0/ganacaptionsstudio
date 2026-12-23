/**
 * Supabase-compatible JWT authentication middleware & verifier using Node crypto
 * (supports ES256/RS256 dynamic JWKS by kid, static publicKey, HS256 secret, or /auth/v1/user remote check).
 * NEVER trusts client-supplied x-user-id headers, user-editable metadata roles, or unverified JWT payloads.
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

function createJwksResolver({ jwksUrl, fetchImpl = globalThis.fetch, cacheTtlMs = 300_000 }) {
  let cachedKeys = [];
  let cachedAt = 0;

  async function resolveKey(kid) {
    const now = Date.now();
    if (cachedKeys.length > 0 && now - cachedAt < cacheTtlMs) {
      const hit = kid ? cachedKeys.find(k => k.kid === kid) : cachedKeys[0];
      if (hit) return hit;
    }
    const res = await fetchImpl(jwksUrl, { method: 'GET' });
    if (!res.ok) {
      throw new AuthenticationError(`Failed to fetch Supabase JWKS (HTTP ${res.status}).`);
    }
    const data = await res.json();
    cachedKeys = Array.isArray(data?.keys) ? data.keys : [];
    cachedAt = now;
    const match = kid ? cachedKeys.find(k => k.kid === kid) : cachedKeys[0];
    if (!match) {
      throw new AuthenticationError('Matching JWKS signing key not found.');
    }
    return match;
  }

  return { resolveKey };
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

  // Only trust app_metadata.role (never user_metadata)
  const role = payload.app_metadata?.role === 'admin' ? 'admin' : 'user';
  const emailVerified = payload.email_verified === true;

  return {
    id: payload.sub,
    email: payload.email || '',
    emailVerified,
    role,
    claims: payload
  };
}

const DEFAULT_OWNER_ADMIN_EMAIL = 'ganacaptionsstudio@gmail.com';

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

async function resolveOwnerEmailVerification(token, user, options, fetchImpl, clientKey) {
  const ownerEmail = normalizeEmail(options.ownerAdminEmail || DEFAULT_OWNER_ADMIN_EMAIL);
  if (normalizeEmail(user?.email) !== ownerEmail) return user;
  if (user.emailVerified === true || user.claims?.email_verified === true) return user;

  // Supabase Auth JWTs do not guarantee an email_verified claim. For the fixed
  // owner identity, ask Supabase Auth itself and verify both identity fields
  // before trusting the returned email_confirmed_at / confirmed_at timestamp.
  if (!options.supabaseUrl || !clientKey || !fetchImpl) {
    return { ...user, emailVerified: false };
  }

  try {
    const baseUrl = String(options.supabaseUrl).replace(/\/+$/, '');
    const res = await fetchImpl(`${baseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: clientKey,
        Authorization: `Bearer ${token}`
      }
    });
    if (!res.ok) return { ...user, emailVerified: false };

    const authUser = await res.json();
    const sameIdentity =
      authUser?.id === user.id &&
      normalizeEmail(authUser?.email) === ownerEmail;
    const verified = Boolean(sameIdentity && (authUser.email_confirmed_at || authUser.confirmed_at));
    return {
      ...user,
      emailVerified: verified,
      claims: { ...(user.claims || {}), email_verified: verified }
    };
  } catch (_) {
    return { ...user, emailVerified: false };
  }
}

function createAuthMiddleware(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const clientKey = options.supabasePublishableKey || options.supabaseAnonKey || '';
  const jwksResolver = options.jwksUrl || options.supabaseUrl
    ? createJwksResolver({
        jwksUrl: options.jwksUrl || `${options.supabaseUrl}/auth/v1/.well-known/jwks.json`,
        fetchImpl
      })
    : null;

  async function authenticateRequest(req) {
    const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
    const match = typeof authHeader === 'string' ? authHeader.match(/^Bearer\\s+(.+)$/i) : null;
    if (!match) {
      throw new AuthenticationError('Missing Authorization Bearer token.');
    }
    const token = match[1].trim();

    if (options.jwtSecret || options.publicKey) {
      const verifiedJwtUser = verifyJwtToken(token, {
        jwtSecret: options.jwtSecret,
        publicKey: options.publicKey,
        nowMs: options.nowMs
      });
      const user = await resolveOwnerEmailVerification(token, verifiedJwtUser, options, fetchImpl, clientKey);
      req.user = user;
      return user;
    }

    // Verify asymmetric Supabase tokens with the project's JWKS first.
    if (jwksResolver) {
      const parts = token.split('.');
      if (parts.length !== 3) throw new AuthenticationError('Malformed JWT.');
      let header;
      try {
        header = decodeBase64UrlJson(parts[0]);
      } catch (_) {
        throw new AuthenticationError('Malformed JWT header.');
      }
      if (header.alg === 'ES256' || header.alg === 'RS256') {
        const jwk = await jwksResolver.resolveKey(header.kid);
        const verifiedJwtUser = verifyJwtToken(token, { publicKey: jwk, nowMs: options.nowMs });
        const user = await resolveOwnerEmailVerification(token, verifiedJwtUser, options, fetchImpl, clientKey);
        req.user = user;
        return user;
      }
    }

    // Supabase's authenticated-user response contains email_confirmed_at /
    // confirmed_at; do not expect a non-standard email_verified JWT claim.
    if (options.supabaseUrl && clientKey && fetchImpl) {
      const baseUrl = String(options.supabaseUrl).replace(/\/+$/, '');
      const res = await fetchImpl(`${baseUrl}/auth/v1/user`, {
        method: 'GET',
        headers: {
          apikey: clientKey,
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
      const emailVerified = Boolean(data.email_confirmed_at || data.confirmed_at);
      const user = {
        id: data.id,
        email: data.email || '',
        emailVerified,
        role: data.app_metadata?.role === 'admin' ? 'admin' : 'user',
        claims: { ...data, email_verified: emailVerified }
      };
      req.user = user;
      return user;
    }

    throw new AuthenticationError('Authentication backend is not configured.');
  }

  return { authenticateRequest };
}

module.exports = {
  createJwksResolver,
  verifyJwtToken,
  createAuthMiddleware
};
