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
      this.refreshPromise = null;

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
        if (accessToken) {
          let user = null;
          try {
            user = await this._supabaseAuthRequest('/auth/v1/user', { method: 'GET', accessToken });
          } catch (_) {}
          this._saveSession({ accessToken, refreshToken, providerToken, user });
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

    _saveSession(session) {
      this.session = session || null;
      this.status = session?.accessToken ? 'authenticated' : 'signed_out';
      if (this.storage) {
        if (session) this.storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
        else this.storage.removeItem(SESSION_STORAGE_KEY);
      }
      this._notify();
    }

    _clearSession(status = 'signed_out') {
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
          refreshToken: payload.refresh_token,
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
        user: payload.user || { email }
      });
      return this.getState();
    }

    async refreshSession() {
      if (this.refreshPromise) return this.refreshPromise;
      if (!this.session?.refreshToken) {
        throw new Error('No refresh token stored.');
      }

      const previousSession = this.session;
      const refresh = (async () => {
        const res = await this.apiClient.request('/api/auth/refresh', {
          method: 'POST',
          body: { refresh_token: previousSession.refreshToken }
        });
        const payload = res.data || res;
        if (!payload?.access_token) throw new Error('Failed to refresh session.');
        if (this.session !== previousSession) return this.getState();
        this._saveSession({
          accessToken: payload.access_token,
          refreshToken: payload.refresh_token || previousSession.refreshToken,
          providerToken: payload.provider_token || previousSession.providerToken || '',
          providerRefreshToken: payload.provider_refresh_token || previousSession.providerRefreshToken || '',
          user: payload.user || previousSession.user
        });
        return this.getState();
      })();

      this.refreshPromise = refresh;
      try {
        return await refresh;
      } finally {
        if (this.refreshPromise === refresh) this.refreshPromise = null;
      }
    }

    async getFreshAccessToken(minValiditySeconds = 60) {
      const token = this.getAccessToken();
      if (!token) return null;

      let expiresAt = null;
      try {
        const payloadPart = token.split('.')[1];
        if (payloadPart) {
          const base64 = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
          const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
          const binary = typeof atob === 'function'
            ? atob(padded)
            : Buffer.from(padded, 'base64').toString('binary');
          const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
          const payload = JSON.parse(new TextDecoder().decode(bytes));
          if (Number.isFinite(Number(payload.exp))) expiresAt = Number(payload.exp);
        }
      } catch (_) {
        // Keep the current token; the backend remains the authority on token validity.
      }

      if (expiresAt !== null && expiresAt <= Math.floor(Date.now() / 1000) + Math.max(0, Number(minValiditySeconds) || 0)) {
        const sessionBeingRefreshed = this.session;
        try {
          await this.refreshSession();
        } catch (_) {
          // A sign-out or a different sign-in may have replaced this session while refresh was in flight.
          if (this.session === sessionBeingRefreshed) this._clearSession('expired');
          return this.getAccessToken();
        }
      }
      return this.getAccessToken();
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
