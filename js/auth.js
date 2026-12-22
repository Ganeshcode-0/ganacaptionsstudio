/**
 * Gana Captions Studio — Frontend Authentication & Account Session Controller
 * Connects cleanly to backend /api/auth/* routes or Supabase Auth REST endpoints
 * using ONLY the public publishable key. Never caches or expects privileged keys.
 */

(function initGanaAuth(globalScope) {
  const SESSION_STORAGE_KEY = 'gana_auth_session_v1';
  const PKCE_VERIFIER_KEY = 'gana_pkce_verifier_v1';

  function base64UrlEncode(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  class AuthManager {
    constructor(options = {}) {
      this.apiClient = options.apiClient || globalScope.ganaApiClient;
      this.config = options.config || globalScope.GANA_CONFIG || {};
      this.storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
      this.sessionStorage = options.sessionStorage || (typeof sessionStorage !== 'undefined' ? sessionStorage : this.storage);
      this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalScope) : null);
      this.session = this._readSession();
      this.status = this.session?.accessToken ? 'authenticated' : 'signed_out';
      this.listeners = new Set();
      this.refreshTimer = null;
      this.refreshInProgress = null;
      this._scheduleSessionRefresh();

      if (this.apiClient) {
        this.apiClient.getAccessToken = () => this.getAccessToken();
        this.apiClient.onUnauthorized = async () => {
          try {
            await this.refreshSession();
            return true;
          } catch (_) {
            this._clearSession('expired');
            return false;
          }
        };
      }
    }

    _getSupabaseCreds() {
      const cfg = globalScope.GANA_CONFIG || this.config || {};
      return {
        url: String(cfg.supabaseUrl || '').replace(/\/+$/, ''),
        anonKey: String(cfg.supabasePublishableKey || '')
      };
    }

    async _supabaseAuthRequest(path, { method = 'POST', body, accessToken } = {}) {
      const { url, anonKey } = this._getSupabaseCreds();
      if (!url || !anonKey || !this.fetchImpl) {
        throw new Error('Supabase URL and publishable key are not configured.');
      }
      const res = await this.fetchImpl(`${url}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          apikey: anonKey,
          Authorization: `Bearer ${accessToken || anonKey}`
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : {};
      if (!res.ok) {
        throw new Error(data?.error_description || data?.msg || data?.error || `Supabase auth failed (${res.status})`);
      }
      return data;
    }

    async buildGoogleOAuthUrl({ redirectTo, requestDriveScope = false } = {}) {
      const { url } = this._getSupabaseCreds();
      if (!url) {
        throw new Error('Supabase URL is required for Google Sign-In.');
      }
      const finalRedirect = redirectTo || (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : 'http://127.0.0.1:3000/');
      let cryptoObj = (globalScope && globalScope.crypto && globalScope.crypto.subtle) ? globalScope.crypto : (typeof crypto !== 'undefined' && crypto.subtle ? crypto : null);
      if (!cryptoObj && typeof require === 'function') {
        try { cryptoObj = require('crypto').webcrypto; } catch (_) {}
      }
      const params = new URLSearchParams({
        provider: 'google',
        redirect_to: finalRedirect
      });

      if (requestDriveScope) {
        params.set('scopes', 'https://www.googleapis.com/auth/drive.file');
        params.set('query_params', JSON.stringify({ access_type: 'offline', prompt: 'consent' }));
      }

      if (cryptoObj?.getRandomValues && cryptoObj?.subtle?.digest) {
        const raw = new Uint8Array(32);
        cryptoObj.getRandomValues(raw);
        const verifier = base64UrlEncode(raw);
        const digest = await cryptoObj.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
        const challenge = base64UrlEncode(new Uint8Array(digest));
        try { this.sessionStorage?.setItem(PKCE_VERIFIER_KEY, verifier); } catch (_) {}
        params.set('code_challenge', challenge);
        params.set('code_challenge_method', 's256');
      }

      return `${url}/auth/v1/authorize?${params.toString()}`;
    }

    async signInWithGoogle(options = {}) {
      const authUrl = await this.buildGoogleOAuthUrl(options);
      if (typeof window !== 'undefined' && window.location && !options.dryRun) {
        window.location.assign(authUrl);
      }
      return authUrl;
    }

    async handleAuthCallbackFromUrl(href = (typeof window !== 'undefined' ? window.location.href : '')) {
      if (!href) return null;
      let parsed;
      try {
        parsed = new URL(href);
      } catch (_) {
        return null;
      }

      const errCode = parsed.searchParams.get('error_code') || '';
      const errMsg = parsed.searchParams.get('error_description') || parsed.searchParams.get('error');
      if (errMsg) {
        if (typeof window !== 'undefined' && window.history?.replaceState) {
          window.history.replaceState(null, '', parsed.pathname + (parsed.hash || ''));
        }
        if (errCode === 'flow_state_already_used' && this.isAuthenticated()) {
          return this.getState();
        }
        throw new Error(errMsg);
      }

      // 1. PKCE authorization code exchange via Supabase /auth/v1/token?grant_type=pkce
      const code = parsed.searchParams.get('code');
      if (code) {
        const verifier = this.sessionStorage?.getItem?.(PKCE_VERIFIER_KEY) || '';
        const payload = await this._supabaseAuthRequest('/auth/v1/token?grant_type=pkce', {
          body: { auth_code: code, code_verifier: verifier }
        });
        try { this.sessionStorage?.removeItem?.(PKCE_VERIFIER_KEY); } catch (_) {}
        if (payload?.access_token) {
          this._saveSession({
            accessToken: payload.access_token,
            refreshToken: payload.refresh_token || '',
            providerToken: payload.provider_token || '',
            providerRefreshToken: payload.provider_refresh_token || '',
            expiresAt: this._getSessionExpiryMs(payload),
            user: payload.user || null
          });
          if (typeof window !== 'undefined' && window.history?.replaceState) {
            window.history.replaceState(null, '', parsed.pathname + (parsed.hash || ''));
          }
          return this.getState();
        }
      }

      // 2. Implicit hash fragment (#access_token=...&provider_token=...)
      if (parsed.hash && parsed.hash.includes('access_token=')) {
        const frag = new URLSearchParams(parsed.hash.replace(/^#/, ''));
        const accessToken = frag.get('access_token');
        const refreshToken = frag.get('refresh_token') || '';
        const providerToken = frag.get('provider_token') || '';
        const expiresIn = Number(frag.get('expires_in') || 0);
        const expiresAt = Number(frag.get('expires_at') || 0);
        if (accessToken) {
          let user = null;
          try {
            user = await this._supabaseAuthRequest('/auth/v1/user', { method: 'GET', accessToken });
          } catch (_) {}
          this._saveSession({
            accessToken,
            refreshToken,
            providerToken,
            expiresAt: expiresAt > 0 ? (expiresAt > 1e12 ? expiresAt : expiresAt * 1000) : Date.now() + (expiresIn > 0 ? expiresIn * 1000 : 60_000),
            user
          });
          if (typeof window !== 'undefined' && window.history?.replaceState) {
            window.history.replaceState(null, '', parsed.pathname);
          }
          return this.getState();
        }
      }

      return null;
    }

    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    _notify() {
      for (const fn of this.listeners) {
        try { fn(this.getState()); } catch (_) {}
      }
    }

    getState() {
      return {
        status: this.status,
        isAuthenticated: Boolean(this.session?.accessToken),
        hasDriveToken: Boolean(this.session?.providerToken),
        user: this.session?.user || null
      };
    }

    getAccessToken() {
      return this.session?.accessToken || null;
    }

    getProviderToken() {
      return this.session?.providerToken || null;
    }

    hasGoogleDriveAccess() {
      return Boolean(this.session?.providerToken);
    }

    _readSession() {
      if (!this.storage) return null;
      try {
        const raw = this.storage.getItem(SESSION_STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    }

    _getSessionExpiryMs(payload = {}) {
      const absolute = Number(payload.expires_at);
      if (Number.isFinite(absolute) && absolute > 0) {
        return absolute > 1e12 ? absolute : absolute * 1000;
      }
      const seconds = Number(payload.expires_in);
      return Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 60_000);
    }

    _scheduleSessionRefresh(delayOverrideMs = null) {
      if (this.refreshTimer) {
        clearTimeout(this.refreshTimer);
        this.refreshTimer = null;
      }
      if (!this.session?.accessToken || !this.session?.refreshToken) return;

      const expiresAt = Number(this.session.expiresAt) || (Date.now() + 60_000);
      const delay = delayOverrideMs === null
        ? Math.max(5_000, expiresAt - Date.now() - 60_000)
        : Math.max(5_000, delayOverrideMs);

      this.refreshTimer = setTimeout(async () => {
        this.refreshTimer = null;
        try {
          await this.refreshSession();
        } catch (_) {
          if (!this.session?.refreshToken) return;
          const remaining = expiresAt - Date.now();
          if (remaining <= 0) {
            this._clearSession('expired');
          } else {
            this._scheduleSessionRefresh(Math.min(30_000, remaining));
          }
        }
      }, delay);
      this.refreshTimer?.unref?.();
    }

    _saveSession(session) {
      const nextSession = session?.accessToken
        ? { ...session, expiresAt: Number(session.expiresAt) || (Date.now() + 60_000) }
        : null;
      this.session = nextSession;
      this.status = nextSession?.accessToken ? 'authenticated' : 'signed_out';
      if (this.storage) {
        if (nextSession) this.storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(nextSession));
        else this.storage.removeItem(SESSION_STORAGE_KEY);
      }
      this._scheduleSessionRefresh();
      this._notify();
    }

    _clearSession(status = 'signed_out') {
      if (this.refreshTimer) clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
      this.session = null;
      this.status = status;
      if (this.storage) this.storage.removeItem(SESSION_STORAGE_KEY);
      this._notify();
    }

    async signUp({ email, password, displayName = '' }) {
      let payload;
      try {
        const res = await this.apiClient.request('/api/auth/register', {
          method: 'POST',
          body: { email, password, displayName }
        });
        payload = res.data || res;
      } catch (apiErr) {
        const { url, anonKey } = this._getSupabaseCreds();
        if (!url || !anonKey) throw apiErr;
        payload = await this._supabaseAuthRequest('/auth/v1/signup', {
          body: { email, password, data: { display_name: displayName } }
        });
      }
      if (payload.access_token) {
        this._saveSession({
          accessToken: payload.access_token,
          refreshToken: payload.refresh_token || '',
          expiresAt: this._getSessionExpiryMs(payload),
          user: payload.user || { email, displayName }
        });
        return { verificationRequired: false, user: payload.user };
      }
      // Supabase returns user without access_token when email confirmation is enabled
      return { verificationRequired: true, user: payload.user || { email, displayName } };
    }

    async signIn({ email, password }) {
      let payload;
      try {
        const res = await this.apiClient.request('/api/auth/login', {
          method: 'POST',
          body: { email, password }
        });
        payload = res.data || res;
      } catch (apiErr) {
        const { url, anonKey } = this._getSupabaseCreds();
        if (!url || !anonKey) throw apiErr;
        payload = await this._supabaseAuthRequest('/auth/v1/token?grant_type=password', {
          body: { email, password }
        });
      }
      if (!payload?.access_token) {
        throw new Error('Backend did not return a valid session token.');
      }
      this._saveSession({
        accessToken: payload.access_token,
        refreshToken: payload.refresh_token || '',
        expiresAt: this._getSessionExpiryMs(payload),
        user: payload.user || { email }
      });
      return this.getState();
    }

    async refreshSession() {
      if (!this.session?.refreshToken) {
        throw new Error('No refresh token stored.');
      }
      if (this.refreshInProgress) return this.refreshInProgress;

      const currentSession = this.session;
      this.refreshInProgress = (async () => {
        const payload = await this._supabaseAuthRequest('/auth/v1/token?grant_type=refresh_token', {
          body: { refresh_token: currentSession.refreshToken }
        });
        if (!payload?.access_token) throw new Error('Supabase did not return a refreshed access token.');
        this._saveSession({
          accessToken: payload.access_token,
          refreshToken: payload.refresh_token || currentSession.refreshToken,
          providerToken: payload.provider_token || currentSession.providerToken || '',
          providerRefreshToken: payload.provider_refresh_token || currentSession.providerRefreshToken || '',
          expiresAt: this._getSessionExpiryMs(payload),
          user: payload.user || currentSession.user
        });
        return this.getState();
      })();

      try {
        return await this.refreshInProgress;
      } finally {
        this.refreshInProgress = null;
      }
    }

    async requestPasswordReset(email, redirectTo) {
      return this.apiClient.request('/api/auth/forgot-password', {
        method: 'POST',
        body: { email, ...(redirectTo ? { redirectTo } : {}) }
      });
    }

    async updatePassword(newPassword) {
      return this.apiClient.request('/api/auth/reset-password', {
        method: 'POST',
        auth: true,
        body: { newPassword }
      });
    }

    async updateProfile({ displayName }) {
      const res = await this.apiClient.request('/api/users/me', {
        method: 'PATCH',
        auth: true,
        body: { displayName }
      });
      if (this.session) {
        this._saveSession({
          ...this.session,
          user: { ...(this.session.user || {}), displayName }
        });
      }
      return res;
    }

    async signOut() {
      try {
        if (this.session?.accessToken) {
          await this.apiClient.request('/api/auth/logout', { method: 'POST', auth: true });
        }
      } catch (_) {
        // Always clear client session locally even if offline
      } finally {
        this._clearSession('signed_out');
      }
    }
  }

  const authManager = new AuthManager();
  globalScope.AuthManager = AuthManager;
  globalScope.ganaAuth = authManager;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { AuthManager, SESSION_STORAGE_KEY };
  }
})(typeof window !== 'undefined' ? window : globalThis);
