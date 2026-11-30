/**
 * Gana Captions Studio - Additive Frontend Cloud & Supabase Session Client
 *
 * Bridges Supabase Auth, cloud project sync, signed direct media uploads, job polling,
 * and export history cleanly WITHOUT breaking existing local IndexedDB persistence (`localDB`/`appStore`).
 * Never contains or expects backend service keys in browser memory or storage.
 */

(function initGanaCloudClient(globalScope) {
  const SESSION_STORAGE_KEY = 'gana_cloud_session_v1';

  class GanaCloudClient {
    constructor(options = {}) {
      this.apiBaseUrl = (options.apiBaseUrl || '').replace(/\/+$/, '');
      this.supabaseUrl = (options.supabaseUrl || '').replace(/\/+$/, '');
      this.supabasePublishableKey = options.supabasePublishableKey || '';
      this.fetchImpl = options.fetchImpl || (typeof fetch !== 'undefined' ? fetch.bind(globalScope) : null);
      this.storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
      this.session = this._loadSession();
    }

    _loadSession() {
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
      if (!this.storage) return;
      if (session) {
        this.storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      } else {
        this.storage.removeItem(SESSION_STORAGE_KEY);
      }
    }

    async loadPublicConfig() {
      const res = await this.fetchImpl(`${this.apiBaseUrl}/api/public-config`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || 'Failed to load public backend config.');
      if (data.supabaseUrl) this.supabaseUrl = data.supabaseUrl.replace(/\/+$/, '');
      if (data.supabasePublishableKey) this.supabasePublishableKey = data.supabasePublishableKey;
      return data;
    }

    isAuthenticated() {
      return Boolean(this.session?.accessToken);
    }

    async _apiJson(path, { method = 'GET', body, auth = true } = {}) {
      const headers = { 'Content-Type': 'application/json' };
      if (auth) {
        if (!this.session?.accessToken) throw new Error('Not signed in.');
        headers.Authorization = `Bearer ${this.session.accessToken}`;
      }
      const res = await this.fetchImpl(`${this.apiBaseUrl}${path}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      });

      // Attempt one token refresh cleanly on 401 when refreshToken exists
      if (res.status === 401 && auth && this.session?.refreshToken && !path.startsWith('/api/auth/')) {
        await this.refreshSession();
        return this._apiJson(path, { method, body, auth: true });
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error?.message || `API request failed (${res.status}).`);
      }
      return data;
    }

    async signup({ email, password, displayName = '' }) {
      const res = await this._apiJson('/api/auth/register', {
        method: 'POST',
        auth: false,
        body: { email, password, displayName }
      });
      const authData = res.data || res;
      if (authData.access_token) {
        this._saveSession({
          accessToken: authData.access_token,
          refreshToken: authData.refresh_token,
          user: authData.user || null
        });
      }
      return authData;
    }

    async login({ email, password }) {
      const res = await this._apiJson('/api/auth/login', {
        method: 'POST',
        auth: false,
        body: { email, password }
      });
      const authData = res.data || res;
      this._saveSession({
        accessToken: authData.access_token,
        refreshToken: authData.refresh_token,
        user: authData.user || null
      });
      return authData;
    }

    async refreshSession() {
      if (!this.session?.refreshToken) throw new Error('No refresh token available.');
      const res = await this._apiJson('/api/auth/refresh', {
        method: 'POST',
        auth: false,
        body: { refresh_token: this.session.refreshToken }
      });
      const authData = res.data || res;
      this._saveSession({
        accessToken: authData.access_token,
        refreshToken: authData.refresh_token || this.session.refreshToken,
        user: authData.user || this.session.user
      });
      return this.session;
    }

    async logout() {
      try {
        if (this.session?.accessToken) {
          await this._apiJson('/api/auth/logout', { method: 'POST' });
        }
      } finally {
        this._saveSession(null);
      }
    }

    async requestPasswordReset(email, redirectTo) {
      return this._apiJson('/api/auth/forgot-password', {
        method: 'POST',
        auth: false,
        body: { email, redirectTo }
      });
    }

    async getCurrentUser() {
      return this._apiJson('/api/auth/me', { method: 'GET' });
    }

    async listCloudProjects({ limit = 20, offset = 0 } = {}) {
      return this._apiJson(`/api/projects?limit=${limit}&offset=${offset}`, { method: 'GET' });
    }

    async createCloudProject({ title, language = 'auto', templateId = null }) {
      return this._apiJson('/api/projects', {
        method: 'POST',
        body: { title, language, ...(templateId ? { templateId } : {}) }
      });
    }

    async uploadMediaToSignedUrl({ projectId, file, assetRole = 'source_video' }) {
      const init = await this._apiJson('/api/media/upload-url', {
        method: 'POST',
        body: {
          projectId,
          fileName: file.name || 'media.mp4',
          mimeType: file.type || 'video/mp4',
          sizeBytes: file.size,
          assetRole
        }
      });

      const putRes = await this.fetchImpl(init.upload.url, {
        method: 'PUT',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file
      });
      if (!putRes.ok) {
        throw new Error(`Direct object upload failed with HTTP ${putRes.status}.`);
      }

      return this._apiJson('/api/media/complete-upload', {
        method: 'POST',
        body: { assetId: init.asset.id }
      });
    }

    async startTranscriptionJob({ projectId, mediaAssetId, provider = 'gemini', language = 'auto' }) {
      return this._apiJson('/api/transcription', {
        method: 'POST',
        body: { projectId, mediaAssetId, provider, language }
      });
    }

    async getJobStatus(jobId) {
      return this._apiJson(`/api/jobs/${encodeURIComponent(jobId)}`, { method: 'GET' });
    }

    async pollJobUntilSettled(jobId, { intervalMs = 1000, maxAttempts = 60, onProgress } = {}) {
      for (let i = 0; i < maxAttempts; i++) {
        const res = await this.getJobStatus(jobId);
        const job = res.job;
        if (typeof onProgress === 'function') onProgress(job);
        if (['completed', 'failed', 'cancelled'].includes(job.status)) {
          return job;
        }
        await new Promise(r => setTimeout(r, intervalMs));
      }
      throw new Error(`Timed out polling job ${jobId}`);
    }

    async getBillingUsage() {
      return this._apiJson('/api/billing/usage', { method: 'GET' });
    }

    /**
     * Merges cloud project list cleanly with IndexedDB/localStorage project list
     * so offline/local projects are never overwritten or lost.
     */
    mergeCloudAndLocalProjects(localProjects = [], cloudProjects = []) {
      const byId = new Map();
      for (const local of localProjects) {
        byId.set(local.id, { ...local, source: local.source || 'local_indexeddb' });
      }
      for (const cloud of cloudProjects) {
        const existing = byId.get(cloud.id);
        byId.set(cloud.id, existing
          ? { ...cloud, ...existing, cloudSynced: true }
          : { ...cloud, cloudSynced: true, source: 'cloud' });
      }
      return [...byId.values()];
    }
  }

  globalScope.GanaCloudClient = GanaCloudClient;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GanaCloudClient, SESSION_STORAGE_KEY };
  }
})(typeof window !== 'undefined' ? window : globalThis);
