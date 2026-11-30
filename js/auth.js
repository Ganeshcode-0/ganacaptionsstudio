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
      this.session = this._readSession();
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
        user: this.session?.user || null
      };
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
