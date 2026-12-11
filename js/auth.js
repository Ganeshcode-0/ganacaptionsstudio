/**
 * Gana Captions Studio — Frontend Authentication & Account Session Controller
 * Connects cleanly to backend /api/auth/* routes or Supabase Auth REST endpoints
 * using ONLY the public publishable key. Never caches or expects privileged keys.
 */

(function initGanaAuth(globalScope) {
  const SESSION_STORAGE_KEY = 'gana_auth_session_v1';

  class AuthManager {
    constructor(options = {}) {
      this.apiClient = options.apiClient || globalScope.ganaApiClient;
      this.config = options.config || globalScope.GANA_CONFIG || {};
      this.storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
      this.fetchImpl = options.fetchImpl || this.apiClient?.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
      this.session = this._readSession();
      this.providerAccessToken = null; // In-memory only (never store Google OAuth tokens in localStorage)
      this.status = this.session?.accessToken ? 'authenticated' : 'signed_out';
      this.listeners = new Set();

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
        user: this.session?.user || null,
        driveConnected: Boolean(this.session?.driveScopeGranted && this.providerAccessToken)
      };
    }

    async _generatePkcePair() {
      const bytes = new Uint8Array(32);
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        crypto.getRandomValues(bytes);
      } else {
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
      const base64url = (arr) => btoa(String.fromCharCode(...arr)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const verifier = base64url(bytes);
      let challenge = verifier;
      let method = 'plain';
      if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
        challenge = base64url(new Uint8Array(digest));
        method = 's256';
      }
      return { verifier, challenge, method };
    }

    async checkSupabaseGoogleAvailability() {
      const supaUrl = (this.config?.supabaseUrl || '').replace(/\/+$/, '');
      const anonKey = this.config?.supabasePublishableKey || '';
      if (!supaUrl || !anonKey) {
        return { ready: false, reason: 'Supabase configuration is missing.' };
      }
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 4500) : null;
      try {
        const res = await this.fetchImpl(`${supaUrl}/auth/v1/settings`, {
          headers: { apikey: anonKey },
          ...(ctrl ? { signal: ctrl.signal } : {})
        });
        if (!res.ok) {
          return {
            ready: false,
            status: res.status,
            reason: `Supabase Auth returned HTTP ${res.status}. Your Supabase project (bjclzgplwieezifzvhkl) may be paused — resume it in Supabase Dashboard first.`
          };
        }
        const settings = await res.json();
        const googleEnabled = Boolean(settings?.external?.google);
        if (!googleEnabled) {
          return {
            ready: false,
            reason: 'Google provider is not enabled yet in Supabase Dashboard -> Authentication -> Providers -> Google.'
          };
        }
        return { ready: true, settings };
      } catch (err) {
        return {
          ready: false,
          reason: `Could not reach Supabase Auth (${err?.name === 'AbortError' ? 'timeout — project may be paused' : err.message}). Resume project bjclzgplwieezifzvhkl in Supabase Dashboard.`
        };
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    async signInWithGoogle({ includeDriveScope = true, redirectTo = null } = {}) {
      const check = await this.checkSupabaseGoogleAvailability();
      if (!check.ready) {
        const err = new Error(check.reason);
        err.code = 'SUPABASE_GOOGLE_UNAVAILABLE';
        throw err;
      }
      const supaUrl = (this.config?.supabaseUrl || '').replace(/\/+$/, '');
      const { verifier, challenge, method } = await this._generatePkcePair();
      const targetRedirect = redirectTo || (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '');
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('gana_pkce_state_v1', JSON.stringify({ verifier, includeDriveScope }));
      }
      const params = new URLSearchParams({
        provider: 'google',
        redirect_to: targetRedirect,
        code_challenge: challenge,
        code_challenge_method: method
      });
      if (includeDriveScope) {
        params.set('scopes', 'https://www.googleapis.com/auth/drive.file');
      }
      const authorizeUrl = `${supaUrl}/auth/v1/authorize?${params.toString()}`;
      if (typeof window !== 'undefined' && window.location) {
        window.location.assign(authorizeUrl);
      }
      return { authorizeUrl };
    }

    async completeOAuthCallbackFromUrl(urlStr = null) {
      if (typeof window === 'undefined' && !urlStr) return null;
      const href = urlStr || window.location.href;
      const parsed = new URL(href);
      const code = parsed.searchParams.get('code');
      if (!code) return null;

      let pkceData = null;
      try {
        const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('gana_pkce_state_v1') : null;
        pkceData = raw ? JSON.parse(raw) : null;
        if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem('gana_pkce_state_v1');
      } catch (_) {}

      const supaUrl = (this.config?.supabaseUrl || '').replace(/\/+$/, '');
      const anonKey = this.config?.supabasePublishableKey || '';
      if (!supaUrl || !anonKey || !pkceData?.verifier) return null;

      const res = await this.fetchImpl(`${supaUrl}/auth/v1/token?grant_type=pkce`, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ auth_code: code, code_verifier: pkceData.verifier })
      });
      if (!res.ok) {
        throw new Error(`Google OAuth exchange failed (HTTP ${res.status}).`);
      }
      const payload = await res.json();
      if (payload.provider_token) {
        this.providerAccessToken = payload.provider_token;
      }
      if (payload.access_token) {
        this._saveSession({
          accessToken: payload.access_token,
          refreshToken: payload.refresh_token || '',
          driveScopeGranted: Boolean(pkceData.includeDriveScope && payload.provider_token),
          user: {
            id: payload.user?.id,
            email: payload.user?.email,
            displayName: payload.user?.user_metadata?.full_name || payload.user?.user_metadata?.name || payload.user?.email
          }
        });
      }
      if (!urlStr && typeof window !== 'undefined' && window.history?.replaceState) {
        parsed.searchParams.delete('code');
        window.history.replaceState(null, '', parsed.pathname + parsed.search + parsed.hash);
      }
      return this.getState();
    }

    getAccessToken() {
      return this.session?.accessToken || null;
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

    async signUp({ email, password, displayName }) {
      const res = await this.apiClient.request('/api/auth/register', {
        method: 'POST',
        body: { email, password, displayName }
      });
      const payload = res.data || res;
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
      const res = await this.apiClient.request('/api/auth/login', {
        method: 'POST',
        body: { email, password }
      });
      const payload = res.data || res;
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
      if (!this.session?.refreshToken) {
        throw new Error('No refresh token stored.');
      }
      const res = await this.apiClient.request('/api/auth/refresh', {
        method: 'POST',
        body: { refresh_token: this.session.refreshToken }
      });
      const payload = res.data || res;
      if (!payload?.access_token) throw new Error('Failed to refresh session.');
      this._saveSession({
        accessToken: payload.access_token,
        refreshToken: payload.refresh_token || this.session.refreshToken,
        user: payload.user || this.session.user
      });
      return this.getState();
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
        this.providerAccessToken = null;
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
