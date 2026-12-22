/**
 * Owner-Only Google Drive OAuth Web-Server Flow.
 * - Strictly restricted to verified owner email (ganacaptionsstudio@gmail.com).
 * - Requests minimal scopes: openid email https://www.googleapis.com/auth/drive.file
 * - Binds single-use cryptographic state + PKCE verifier to the initiating owner session.
 * - Preserves existing refresh_token if Google omits a new one during reauthorization.
 * - Never exposes access/refresh tokens or client secrets to browsers or logs.
 */

'use strict';

const crypto = require('crypto');
const { AuthenticationError, ForbiddenError, ValidationError } = require('../errors/app-errors');

const OWNER_DRIVE_SCOPES = Object.freeze([
  'openid',
  'email',
  'https://www.googleapis.com/auth/drive.file'
]);
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

function decodeJwtPayload(jwt) {
  const parts = String(jwt || '').split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
  } catch (_) {
    return null;
  }
}

class OwnerDriveOAuth {
  constructor(options = {}) {
    this.clientId = options.clientId || '';
    this.clientSecret = options.clientSecret || '';
    this.redirectUri = options.redirectUri || 'https://ganacaptionsstudio.onrender.com/auth/google/callback';
    this.ownerEmail = String(options.ownerEmail || 'ganacaptionsstudio@gmail.com').trim().toLowerCase();
    this.vault = options.vault;
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.pendingStates = new Map();
    this.stateTtlMs = options.stateTtlMs || OAUTH_STATE_TTL_MS;
    this.nowMs = options.nowMs || (() => Date.now());
  }

  isConfigured() {
    return Boolean(this.clientId && this.clientSecret && this.redirectUri);
  }

  _pruneExpiredStates() {
    const now = this.nowMs();
    for (const [k, v] of this.pendingStates.entries()) {
      if (v.expiresAt <= now) this.pendingStates.delete(k);
    }
  }

  startAuthorization({ ownerUser, forceConsent = true } = {}) {
    if (!this.isConfigured()) {
      throw new ValidationError('Google Drive OAuth client credentials are not configured on the server.');
    }
    if (!ownerUser?.id || String(ownerUser.email || '').trim().toLowerCase() !== this.ownerEmail) {
      throw new ForbiddenError('Only the verified Gana Captions Studio owner may authorize Google Drive.');
    }
    this._pruneExpiredStates();

    const state = crypto.randomBytes(24).toString('base64url');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

    this.pendingStates.set(state, {
      ownerUserId: ownerUser.id,
      ownerEmail: this.ownerEmail,
      codeVerifier,
      expiresAt: this.nowMs() + this.stateTtlMs
    });

    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      response_type: 'code',
      scope: OWNER_DRIVE_SCOPES.join(' '),
      access_type: 'offline',
      include_granted_scopes: 'true',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      login_hint: this.ownerEmail
    });
    if (forceConsent) {
      params.set('prompt', 'consent');
    }

    return {
      state,
      authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
    };
  }

  async _verifyGoogleIdentity(tokenPayload) {
    // 1. Prefer verified claims from Google userinfo endpoint using the fresh access_token
    let claims = null;
    if (tokenPayload.access_token && this.fetchImpl) {
      const infoRes = await this.fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', {
        method: 'GET',
        headers: { Authorization: `Bearer ${tokenPayload.access_token}` }
      });
      if (infoRes.ok) {
        claims = await infoRes.json().catch(() => null);
      }
    }

    const idClaims = decodeJwtPayload(tokenPayload.id_token);
    if (idClaims) {
      if (idClaims.aud && idClaims.aud !== this.clientId) {
        throw new ForbiddenError('Google ID token audience mismatch.');
      }
      if (idClaims.iss && !GOOGLE_ISSUERS.has(idClaims.iss)) {
        throw new ForbiddenError('Untrusted Google ID token issuer.');
      }
      if (!claims) claims = idClaims;
    }

    const email = String(claims?.email || '').trim().toLowerCase();
    const emailVerified = claims?.email_verified === true;
    if (!emailVerified || email !== this.ownerEmail) {
      throw new ForbiddenError(
        `Google Drive authorization rejected: expected verified owner "${this.ownerEmail}", got "${email || 'unknown'}".`
      );
    }
    return { email, emailVerified };
  }

  async handleCallback({ code, state, error } = {}) {
    if (error) {
      throw new AuthenticationError(`Google OAuth returned an error: ${error}`);
    }
    if (!code || !state) {
      throw new ValidationError('Missing authorization code or state.');
    }
    const record = this.pendingStates.get(state);
    // Single-use state: delete immediately before any async call
    this.pendingStates.delete(state);

    if (!record) {
      throw new AuthenticationError('Invalid or replayed OAuth state.');
    }
    if (record.expiresAt <= this.nowMs()) {
      throw new AuthenticationError('OAuth state has expired. Please restart Drive connection.');
    }
    if (!this.vault || !this.vault.hasEncryptionKey()) {
      throw new ValidationError('GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY must be configured before saving Drive tokens.');
    }

    const body = new URLSearchParams({
      code,
      client_id: this.clientId,
      client_secret: this.clientSecret,
      redirect_uri: this.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: record.codeVerifier
    });

    const res = await this.fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    const tokenPayload = await res.json().catch(() => ({}));
    if (!res.ok || !tokenPayload.access_token) {
      throw new AuthenticationError(tokenPayload.error_description || tokenPayload.error || 'Failed to exchange Google OAuth code.');
    }

    const identity = await this._verifyGoogleIdentity(tokenPayload);

    // Preserve existing refresh token if Google omits a new one during reauth
    const existing = await this.vault.loadTokens().catch(() => null);
    const refreshToken = tokenPayload.refresh_token || existing?.refreshToken || '';
    if (!refreshToken) {
      throw new AuthenticationError('Google did not issue a refresh token. Re-run with prompt=consent.');
    }

    const expiresAt = this.nowMs() + Math.max(60, Number(tokenPayload.expires_in || 3600)) * 1000;
    const saved = await this.vault.saveTokens({
      refreshToken,
      accessToken: tokenPayload.access_token,
      expiresAt,
      ownerEmail: identity.email,
      scope: tokenPayload.scope || OWNER_DRIVE_SCOPES.join(' ')
    });

    return {
      connected: true,
      ownerEmail: identity.email,
      updatedAt: saved.updatedAt,
      durability: saved.durability
    };
  }

  async getValidAccessToken() {
    if (!this.vault) return null;
    const stored = await this.vault.loadTokens();
    if (!stored || !stored.refreshToken) {
      throw new AuthenticationError('Central owner Google Drive is not connected yet.');
    }
    if (stored.accessToken && stored.expiresAt && stored.expiresAt - 60_000 > this.nowMs()) {
      return stored.accessToken;
    }

    // Refresh via Google OAuth token endpoint
    const body = new URLSearchParams({
      client_id: this.clientId,
      client_secret: this.clientSecret,
      refresh_token: stored.refreshToken,
      grant_type: 'refresh_token'
    });
    const res = await this.fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok || !payload.access_token) {
      throw new AuthenticationError(payload.error_description || 'Failed to refresh owner Google Drive access token.');
    }

    const expiresAt = this.nowMs() + Math.max(60, Number(payload.expires_in || 3600)) * 1000;
    await this.vault.saveTokens({
      refreshToken: payload.refresh_token || stored.refreshToken,
      accessToken: payload.access_token,
      expiresAt,
      ownerEmail: stored.ownerEmail,
      scope: payload.scope || stored.scope
    });
    return payload.access_token;
  }

  async disconnect() {
    const stored = await this.vault?.loadTokens().catch(() => null);
    if (stored?.refreshToken && this.fetchImpl) {
      try {
        await this.fetchImpl(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(stored.refreshToken)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });
      } catch (_) {}
    }
    if (this.vault) await this.vault.clearTokens();
    return { disconnected: true };
  }

  async getStatus() {
    const durability = this.vault ? this.vault.getDurabilityReport() : { durablePersistenceAvailable: false };
    const stored = await this.vault?.loadTokens().catch(() => null);
    return {
      configured: this.isConfigured(),
      connected: Boolean(stored?.refreshToken),
      ownerEmail: stored?.ownerEmail || this.ownerEmail,
      redirectUri: this.redirectUri,
      scopes: [...OWNER_DRIVE_SCOPES],
      lastTokenUpdateAt: stored?.updatedAt || null,
      tokenExpiresAt: stored?.expiresAt || null,
      durability
    };
  }
}

module.exports = {
  OWNER_DRIVE_SCOPES,
  OwnerDriveOAuth
};
