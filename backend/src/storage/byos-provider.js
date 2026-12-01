/**
 * Gana Captions Studio — BYOS (Bring Your Own Storage) Provider Manager
 *
 * Implements user-authorized cloud storage integrations (Google Drive, OneDrive, Dropbox)
 * alongside default local-first storage.
 *
 * Security & Design Rules:
 *   1. Local files remain local by default (IndexedDB / browser memory).
 *   2. No permanent video archiving in Gana-owned R2 or Supabase Storage.
 *   3. Truthful connection status: NOT_CONFIGURED when OAuth is unconfigured,
 *      CONNECT_REQUIRED when user authorization is pending,
 *      BYOS_OAUTH_DEFERRED_PENDING_AUTH while Gana identity ownership & encrypted vaults are deferred.
 *      Never fake a CONNECTED state.
 *   4. Zero arbitrary access token injection: direct token submission is rejected.
 *   5. Genuine server-side CSRF state registry (single-use, TTL-bound); never compares caller-supplied expectedState.
 *   6. Zero provider secrets or refresh tokens in frontend localStorage.
 */

'use strict';

const crypto = require('crypto');
const { ValidationError, AppError } = require('../errors/app-errors');

const SUPPORTED_BYOS_PROVIDERS = ['google-drive', 'onedrive', 'dropbox'];
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

class ByosProviderManager {
  constructor(options = {}) {
    this.config = options.config || {};
    this.userConnections = new Map(); // Keyed by `${userId}:${provider}`
    this.pendingStates = new Map(); // Server-issued OAuth CSRF states keyed by state nonce
  }

  _normalizeProvider(providerName) {
    const norm = (providerName || '').toLowerCase().replace(/_/g, '-').trim();
    if (!SUPPORTED_BYOS_PROVIDERS.includes(norm)) {
      throw new ValidationError(`Unsupported BYOS provider "${providerName}". Supported: ${SUPPORTED_BYOS_PROVIDERS.join(', ')}`);
    }
    return norm;
  }

  _isServerConfigured(norm) {
    if (norm === 'google-drive') {
      return Boolean(this.config.googleDrive?.configured && this.config.googleDrive?.clientId);
    }
    if (norm === 'onedrive') {
      return Boolean(this.config.oneDrive?.configured && this.config.oneDrive?.clientId);
    }
    if (norm === 'dropbox') {
      return Boolean(this.config.dropbox?.configured && this.config.dropbox?.appKey);
    }
    return false;
  }

  /**
   * Returns honest provider status for a specific user.
   */
  getProviderStatus(userId, providerName) {
    const norm = this._normalizeProvider(providerName);

    let isServerConfigured = false;
    if (norm === 'google-drive') {
      isServerConfigured = Boolean(this.config.googleDrive?.configured || this.config.googleDrive?.clientId);
    } else if (norm === 'onedrive') {
      isServerConfigured = Boolean(this.config.oneDrive?.configured || this.config.oneDrive?.clientId);
    } else if (norm === 'dropbox') {
      isServerConfigured = Boolean(this.config.dropbox?.configured || this.config.dropbox?.appKey);
    }

    if (!isServerConfigured) {
      return {
        provider: norm,
        configured: false,
        connected: false,
        status: 'NOT_CONFIGURED',
        message: `${providerName} integration is not configured on this server.`
      };
    }

    const key = `${userId}:${norm}`;
    const connection = this.userConnections.get(key);
    if (!connection || !connection.accessToken) {
      return {
        provider: norm,
        configured: true,
        connected: false,
        status: 'CONNECT_REQUIRED',
        message: `User authorization required. Connect your personal ${providerName} account.`
      };
    }

    if (connection.expiresAt && connection.expiresAt < Date.now()) {
      return {
        provider: norm,
        configured: true,
        connected: false,
        status: 'AUTHORIZATION_EXPIRED',
        message: 'Your authorization has expired. Please re-authorize.'
      };
    }

    return {
      provider: norm,
      configured: true,
      connected: true,
      status: 'CONNECTED',
      accountEmail: connection.accountEmail || null
    };
  }

  /**
   * Returns summary status for all supported BYOS providers.
   */
  listUserProviders(userId) {
    const result = {};
    for (const p of SUPPORTED_BYOS_PROVIDERS) {
      result[p] = this.getProviderStatus(userId, p);
    }
    return result;
  }

  _pruneExpiredStates() {
    const now = Date.now();
    for (const [k, entry] of this.pendingStates.entries()) {
      if (entry.expiresAt < now) {
        this.pendingStates.delete(k);
      }
    }
  }

  /**
   * Generates a standard OAuth 2.0 authorization URL with a server-issued CSRF state token.
   */
  getAuthorizationUrl(providerName, { redirectUri, userId = 'anonymous' } = {}) {
    const norm = this._normalizeProvider(providerName);

    if (!redirectUri || typeof redirectUri !== 'string') {
      throw new ValidationError('redirectUri is required to construct authorization URL.');
    }
    let parsedRedirect;
    try {
      parsedRedirect = new URL(redirectUri);
    } catch (_) {
      throw new ValidationError('redirectUri must be a valid URL.');
    }
    if (!['http:', 'https:'].includes(parsedRedirect.protocol)) {
      throw new ValidationError('redirectUri must use http or https.');
    }

    const status = this.getProviderStatus(userId, norm);
    if (!status.configured) {
      throw new AppError(`${norm} OAuth integration is not configured on this server.`, {
        code: 'NOT_CONFIGURED',
        statusCode: 501,
        expose: true
      });
    }

    this._pruneExpiredStates();
    const state = crypto.randomBytes(24).toString('base64url');
    this.pendingStates.set(state, {
      userId,
      provider: norm,
      redirectUri,
      expiresAt: Date.now() + OAUTH_STATE_TTL_MS
    });

    let url;
    if (norm === 'google-drive') {
      const clientId = this.config.googleDrive?.clientId;
      if (!clientId) {
        throw new AppError('Google Drive OAuth client is not configured on this server.', {
          code: 'NOT_CONFIGURED',
          statusCode: 501,
          expose: true
        });
      }
      url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email');
      url.searchParams.set('access_type', 'offline');
      url.searchParams.set('prompt', 'consent');
      url.searchParams.set('state', state);
    } else if (norm === 'onedrive') {
      const clientId = this.config.oneDrive?.clientId;
      if (!clientId) {
        throw new AppError('OneDrive OAuth client is not configured on this server.', {
          code: 'NOT_CONFIGURED',
          statusCode: 501,
          expose: true
        });
      }
      url = new URL('https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
      url.searchParams.set('client_id', clientId);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', 'Files.ReadWrite.AppFolder User.Read offline_access');
      url.searchParams.set('state', state);
    } else if (norm === 'dropbox') {
      const appKey = this.config.dropbox?.appKey;
      if (!appKey) {
        throw new AppError('Dropbox OAuth client is not configured on this server.', {
          code: 'NOT_CONFIGURED',
          statusCode: 501,
          expose: true
        });
      }
      url = new URL('https://www.dropbox.com/oauth2/authorize');
      url.searchParams.set('client_id', appKey);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('token_access_type', 'offline');
      url.searchParams.set('state', state);
    }

    return {
      provider: norm,
      status: 'AUTHORIZATION_URL_READY',
      oauthOperational: false,
      state,
      authorizationUrl: url.toString()
    };
  }

  /**
   * Validates a BYOS OAuth callback using server-stored single-use CSRF state.
   * Because Gana user identity ownership and encrypted backend credential vaults are deferred,
   * this method validates state/code and rejects fake connection completion honestly with HTTP 501
   * BYOS_OAUTH_DEFERRED_PENDING_AUTH rather than exchanging or storing credentials without an owner vault.
   */
  async exchangeAuthorizationCode(userId, providerName, payload = {}) {
    // Support legacy 2-arg signature (providerName, payload) cleanly if called internally
    let actorId = userId;
    let pName = providerName;
    let body = payload;
    if (typeof providerName === 'object' && providerName !== null) {
      actorId = 'anonymous';
      pName = userId;
      body = providerName;
    }

    const norm = this._normalizeProvider(pName);

    if (body.accessToken || body.refreshToken || body.token) {
      throw new ValidationError('Direct access-token submission is rejected. Server-side OAuth authorization-code exchange is required.');
    }

    const providerStatus = this.getProviderStatus(actorId, norm);
    if (!providerStatus.configured) {
      throw new AppError(`${norm} is not configured on this server.`, {
        code: 'NOT_CONFIGURED',
        statusCode: 501,
        expose: true
      });
    }

    if (!body.state || typeof body.state !== 'string') {
      throw new ValidationError('Missing server-issued OAuth state parameter.');
    }

    this._pruneExpiredStates();
    const pending = this.pendingStates.get(body.state);
    if (!pending || pending.provider !== norm || pending.userId !== (actorId || 'anonymous') || pending.expiresAt < Date.now()) {
      throw new ValidationError('Invalid, mismatched, or expired server OAuth state parameter (CSRF check failed).');
    }
    this.pendingStates.delete(body.state);

    if (!body.code || typeof body.code !== 'string' || !body.code.trim()) {
      throw new ValidationError('Valid authorization code is required for exchange.');
    }

    return {
      success: false,
      connected: false,
      provider: norm,
      code: 'BYOS_OAUTH_DEFERRED_PENDING_AUTH',
      status: 'BYOS_OAUTH_DEFERRED_PENDING_AUTH',
      statusCode: 501,
      message: `BYOS OAuth connection for ${norm} is not yet operational. Server-side credential exchange and vault persistence are intentionally deferred pending Gana user identity ownership. Continue using local-first browser storage.`
    };
  }

  /**
   * Direct access-token submission is strictly rejected.
   */
  authorizeUser() {
    throw new ValidationError('Direct access-token submission is rejected. OAuth authorization-code exchange with provider verification is required.');
  }

  /**
   * Revokes user authorization grant.
   */
  disconnectUser(userId, providerName) {
    const norm = this._normalizeProvider(providerName);
    const key = `${userId}:${norm}`;
    this.userConnections.delete(key);
    return { provider: norm, disconnected: true, status: 'CONNECT_REQUIRED' };
  }
}

module.exports = {
  SUPPORTED_BYOS_PROVIDERS,
  ByosProviderManager
};
