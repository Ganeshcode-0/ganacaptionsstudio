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
 *   4. Zero provider secrets or refresh tokens in frontend localStorage.
 */

'use strict';

const { ValidationError, ForbiddenError, AppError } = require('../errors/app-errors');

const SUPPORTED_BYOS_PROVIDERS = ['google-drive', 'onedrive', 'dropbox'];

class ByosProviderManager {
  constructor(options = {}) {
    this.config = options.config || {};
    this.userConnections = new Map(); // In-memory / DB user token grants (keyed by `${userId}:${provider}`)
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
   * Records a user authorization grant (called upon OAuth redirect completion).
   */
  authorizeUser(userId, providerName, grant = {}) {
    const norm = (providerName || '').toLowerCase().replace(/_/g, '-');
    if (!SUPPORTED_BYOS_PROVIDERS.includes(norm)) {
      throw new ValidationError(`Unsupported provider: ${providerName}`);
    }
    if (!grant.accessToken) {
      throw new ValidationError('Access token is required to establish user BYOS authorization.');
    }
    const key = `${userId}:${norm}`;
    this.userConnections.set(key, {
      provider: norm,
      accessToken: grant.accessToken,
      accountEmail: grant.accountEmail || null,
      expiresAt: grant.expiresInSec ? Date.now() + grant.expiresInSec * 1000 : null,
      updatedAt: new Date().toISOString()
    });
    return this.getProviderStatus(userId, norm);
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
