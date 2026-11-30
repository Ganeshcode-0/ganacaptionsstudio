/**
 * Gana Captions Studio — BYOS (Bring Your Own Storage) Provider Manager
 *
 * Implements user-authorized cloud storage integrations (Google Drive, OneDrive, Dropbox)
 * alongside default local-first storage.
 *
 * Security & Design Rules:
 *   1. Local files remain local by default (IndexedDB / memory).
 *   2. No permanent video archiving in Gana-owned R2 or Supabase Storage.
 *   3. Truthful connection status: NOT_CONFIGURED when OAuth is unconfigured,
 *      CONNECT_REQUIRED when user authorization is pending. Never fake a connection.
 *   4. Zero arbitrary access token injection: direct token submission is rejected.
 *      Legitimate OAuth authorization-code exchange with CSRF state verification is required.
 *   5. Zero provider secrets or refresh tokens in frontend localStorage.
 */

'use strict';

const { ValidationError, ForbiddenError, AppError } = require('../errors/app-errors');

const SUPPORTED_BYOS_PROVIDERS = ['google-drive', 'onedrive', 'dropbox'];

class ByosProviderManager {
  constructor(options = {}) {
    this.config = options.config || {};
    this.userConnections = new Map(); // Keyed by `${userId}:${provider}`
  }

  /**
   * Returns honest provider status for a specific user.
   */
  getProviderStatus(userId, providerName) {
    const norm = (providerName || '').toLowerCase().replace(/_/g, '-');
    if (!SUPPORTED_BYOS_PROVIDERS.includes(norm)) {
      throw new ValidationError(`Unsupported BYOS provider "${providerName}". Supported: ${SUPPORTED_BYOS_PROVIDERS.join(', ')}`);
    }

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

  /**
   * Generates a standard OAuth 2.0 authorization URL for the requested provider.
   */
  getAuthorizationUrl(providerName, { redirectUri, state } = {}) {
    const norm = (providerName || '').toLowerCase().replace(/_/g, '-');
    if (!SUPPORTED_BYOS_PROVIDERS.includes(norm)) {
      throw new ValidationError(`Unsupported BYOS provider "${providerName}". Supported: ${SUPPORTED_BYOS_PROVIDERS.join(', ')}`);
    }

    if (!redirectUri || typeof redirectUri !== 'string') {
      throw new ValidationError('redirectUri is required to construct authorization URL.');
    }
    if (!state || typeof state !== 'string') {
      throw new ValidationError('state parameter is required for CSRF protection.');
    }

    let url;
    if (norm === 'google-drive') {
      const clientId = this.config.googleDrive?.clientId;
      if (!clientId) {
        throw new AppError('Google Drive OAuth client is not configured on this server.', {
          code: 'BYOS_PROVIDER_NOT_CONFIGURED',
          statusCode: 400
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
          code: 'BYOS_PROVIDER_NOT_CONFIGURED',
          statusCode: 400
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
          code: 'BYOS_PROVIDER_NOT_CONFIGURED',
          statusCode: 400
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
      authorizationUrl: url.toString()
    };
  }

  /**
   * Exchanges an authorization code for credentials with CSRF state verification.
   * Because user login and encrypted backend token vaults are deferred,
   * this operation validates the OAuth flow and returns an honest deferred status
   * rather than fabricating persistent connected tokens without user identity ownership.
   */
  async exchangeAuthorizationCode(providerName, { code, redirectUri, state, expectedState } = {}) {
    const norm = (providerName || '').toLowerCase().replace(/_/g, '-');
    if (!SUPPORTED_BYOS_PROVIDERS.includes(norm)) {
      throw new ValidationError(`Unsupported provider: ${providerName}`);
    }

    if (!state || !expectedState || state !== expectedState) {
      throw new ValidationError('Invalid or expired OAuth state parameter (CSRF protection failed).');
    }

    if (!code || typeof code !== 'string' || !code.trim()) {
      throw new ValidationError('Valid authorization code is required for exchange.');
    }

    const providerStatus = this.getProviderStatus('anonymous', norm);
    if (!providerStatus.configured) {
      throw new AppError(`${providerName} is not configured on this server.`, {
        code: 'BYOS_PROVIDER_NOT_CONFIGURED',
        statusCode: 400
      });
    }

    return {
      success: false,
      provider: norm,
      status: 'BYOS_OAUTH_DEFERRED_PENDING_AUTH',
      message: `BYOS OAuth authorization code for ${providerName} received and validated. Long-lived cloud credential storage is safely deferred until Gana user authentication and encrypted secret vaults are configured. Media continues to be processed in local-first browser mode without storing provider credentials.`
    };
  }

  /**
   * Direct access-token submission is strictly rejected.
   * Callers must use getAuthorizationUrl() and exchangeAuthorizationCode().
   */
  authorizeUser(userId, providerName, grant = {}) {
    // Strictly reject arbitrary token injection
    throw new ValidationError('Direct access-token submission is rejected. OAuth authorization-code exchange with provider verification is required.');
  }

  /**
   * Revokes user authorization grant.
   */
  disconnectUser(userId, providerName) {
    const norm = (providerName || '').toLowerCase().replace(/_/g, '-');
    const key = `${userId}:${norm}`;
    this.userConnections.delete(key);
    return { provider: norm, disconnected: true, status: 'CONNECT_REQUIRED' };
  }
}

module.exports = {
  SUPPORTED_BYOS_PROVIDERS,
  ByosProviderManager
};
