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

function createAuthMiddleware(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const clientKey = options.supabasePublishableKey || options.supabaseAnonKey || '';
  const supabaseUrl = String(options.supabaseUrl || '').replace(/\/+$/, '');
  const emailVerificationCache = new Map();
  const emailVerificationCacheTtlMs = Math.max(0, Number(options.emailVerificationCacheTtlMs ?? 30_000));

  async function enrichEmailVerification(user, token) {
    if (user.emailVerified || !user.email || !supabaseUrl || !clientKey || !fetchImpl) {
      return user;
    }

    const cacheKey = `${user.id}:${String(user.email).trim().toLowerCase()}`;
    const cached = emailVerificationCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { ...user, email: cached.email || user.email, emailVerified: cached.emailVerified,
        claims: { ...(user.claims || {}), email_confirmed_at: cached.emailConfirmedAt || null } };
    }

    // Supabase's standard JWT includes the email claim but does not guarantee an
    // email_verified claim. Ask GoTrue for the authoritative email_confirmed_at
    // field before granting owner-only permissions.
    try {
      const res = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
        method: 'GET',
        headers: { apikey: clientKey, Authorization: `Bearer ${token}` }
      });
      if (!res.ok) return { ...user, emailVerified: false };
      const data = await res.json();
      if (!data?.id || data.id !== user.id) return { ...user, emailVerified: false };

      const canonicalEmail = String(data.email || user.email).trim().toLowerCase();
      const emailConfirmedAt = data.email_confirmed_at || null;
      const emailVerified = data.email_verified === true || Boolean(emailConfirmedAt);
      const now = Date.now();
      const value = { email: canonicalEmail, emailVerified, emailConfirmedAt,
        expiresAt: now + emailVerificationCacheTtlMs };
      if (emailVerificationCacheTtlMs > 0) {
        if (emailVerificationCache.size >= 1_000) {
          for (const [key, entry] of emailVerificationCache) {
            if (entry.expiresAt <= now) emailVerificationCache.delete(key);
          }
          while (emailVerificationCache.size >= 1_000) {
            const oldestKey = emailVerificationCache.keys().next().value;
            if (!oldestKey) break;
            emailVerificationCache.delete(oldestKey);
          }
        }
        emailVerificationCache.set(cacheKey, value);
      }

      return {
        ...user,
        email: canonicalEmail,
        emailVerified,
        claims: { ...(user.claims || {}), email_confirmed_at: emailConfirmedAt }
      };
    } catch (_) {
      // A transient userinfo failure must never grant owner access.
      return { ...user, emailVerified: false };
    }
  }

  const jwksResolver = options.jwksUrl || options.supabaseUrl
    ? createJwksResolver({
        jwksUrl: options.jwksUrl || `${options.supabaseUrl}/auth/v1/.well-known/jwks.json`,
        fetchImpl
      })
    : null;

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
      const enrichedUser = await enrichEmailVerification(user, token);
      req.user = enrichedUser;
      return enrichedUser;
    }

    // Try JWKS asymmetric signature verification first for Supabase ES256/RS256 tokens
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
        const user = verifyJwtToken(token, { publicKey: jwk, nowMs: options.nowMs });
        const enrichedUser = await enrichEmailVerification(user, token);
        req.user = enrichedUser;
        return enrichedUser;
      }
    }

    if (options.supabaseUrl && clientKey && fetchImpl) {
      const res = await fetchImpl(`${options.supabaseUrl}/auth/v1/user`, {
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
      const user = {
        id: data.id,
        email: data.email || '',
        emailVerified: data.email_verified === true || Boolean(data.email_confirmed_at),
        role: data.app_metadata?.role === 'admin' ? 'admin' : 'user',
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
  createJwksResolver,
  verifyJwtToken,
  createAuthMiddleware
};
