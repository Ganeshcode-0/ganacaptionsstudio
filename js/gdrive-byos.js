/**
 * Gana Captions Studio — User-Authorized Google Drive BYOS Client
 * Runs 100% browser-to-Google-Drive using the signed-in user's own OAuth provider_token
 * with narrow `https://www.googleapis.com/auth/drive.file` consent (creates and manages ONLY
 * files opened or saved by Gana Captions Studio in the user's personal Google Drive).
 * Zero Gana-owned video buckets or server-stored refresh tokens.
 */

(function initGanaDriveBYOS(globalScope) {
  const DRIVE_FOLDER_NAME = 'Gana Captions Studio';

  class GanaDriveBYOS {
    constructor(options = {}) {
      this.authManager = options.authManager || null;
      this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalScope) : null);
      this.folderIdCache = null;
    }

    _getAuthManager() {
      return this.authManager || globalScope.ganaAuth || null;
    }

    _getToken() {
      const auth = this._getAuthManager();
      return auth?.getProviderToken?.() || null;
    }

    isAuthorized() {
      return Boolean(this._getToken());
    }

    getStatusSummary() {
      const auth = this._getAuthManager();
      const state = auth?.getState?.() || {};
      if (!state.isAuthenticated) {
        return {
          connected: false,
          code: 'SIGN_IN_REQUIRED',
          message: 'Sign in with Google and allow Drive access to store backups and exports in your own Google Drive.'
        };
      }
      if (!this._getToken()) {
        return {
          connected: false,
          code: 'DRIVE_SCOPE_REQUIRED',
          message: 'Signed in without an active Google Drive token. Click "Authorize Google Drive" to grant drive.file storage access.'
        };
      }
      return {
        connected: true,
        code: 'CONNECTED',
        email: state.user?.email || '',
        message: `Connected to your Google Drive (${state.user?.email || 'Google account'})`
      };
    }

    async _request(url, init = {}) {
      const token = this._getToken();
      if (!token) {
        throw new Error('Google Drive authorization is required. Sign in with Google and enable Drive permission.');
      }
      if (!this.fetchImpl) {
        throw new Error('Fetch implementation unavailable for Google Drive.');
      }
      const headers = new Headers(init.headers || {});
      headers.set('Authorization', `Bearer ${token}`);
      const res = await this.fetchImpl(url, { ...init, headers });
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch (_) {}
      if (!res.ok) {
        const msg = json?.error?.message || `Google Drive API error (${res.status})`;
        const err = new Error(msg);
        err.status = res.status;
        throw err;
      }
      return json;
    }

    async ensureAppFolder() {
      if (this.folderIdCache) return this.folderIdCache;
      const q = encodeURIComponent(
        `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
      );
      const existing = await this._request(
        `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=5`
      );
      if (Array.isArray(existing?.files) && existing.files.length > 0) {
        this.folderIdCache = existing.files[0].id;
        return this.folderIdCache;
      }
      const created = await this._request('https://www.googleapis.com/drive/v3/files?fields=id,name', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: DRIVE_FOLDER_NAME,
          mimeType: 'application/vnd.google-apps.folder'
        })
      });
      this.folderIdCache = created?.id || null;
      return this.folderIdCache;
    }

    async uploadFile({ name, blob, mimeType = 'application/octet-stream' }) {
      if (!blob) throw new Error('No file payload provided to upload to Google Drive.');
      const folderId = await this.ensureAppFolder();
      const boundary = `GanaDriveBoundary_${Date.now().toString(16)}`;
      const metadata = JSON.stringify({
        name: name || `gana_export_${Date.now()}`,
        parents: folderId ? [folderId] : undefined
      });
      const multipartBlob = new Blob(
        [
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
          `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
          blob,
          `\r\n--${boundary}--`
        ],
        { type: `multipart/related; boundary=${boundary}` }
      );
      return await this._request(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,modifiedTime',
        {
          method: 'POST',
          headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
          body: multipartBlob
        }
      );
    }

    async saveProjectBackup(project) {
      if (!project) throw new Error('No active project to save to Google Drive.');
      const safeCopy = { ...project };
      delete safeCopy.videoFile;
      delete safeCopy.videoBlob;
      delete safeCopy.audioFile;
      delete safeCopy.audioBlob;
      delete safeCopy.videoHandle;
      const safeTitle = String(project.title || 'gana_project').replace(/[^a-zA-Z0-9_-]/g, '_');
      const payload = new Blob([JSON.stringify(safeCopy, null, 2)], { type: 'application/json' });
      return await this.uploadFile({
        name: `${safeTitle}.gana.json`,
        blob: payload,
        mimeType: 'application/json'
      });
    }

    async listAppFiles() {
      const folderId = await this.ensureAppFolder();
      const query = folderId
        ? `'${folderId}' in parents and trashed = false`
        : `name contains '.gana.json' and trashed = false`;
      const data = await this._request(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&orderBy=modifiedTime desc&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)&pageSize=25`
      );
      return Array.isArray(data?.files) ? data.files : [];
    }

    async downloadProjectJson(fileId) {
      if (!fileId) throw new Error('Missing Drive file ID.');
      const data = await this._request(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`);
      return data;
    }
  }

  globalScope.GanaDriveBYOS = GanaDriveBYOS;
  if (typeof window !== 'undefined' && !globalScope.ganaDriveBYOS) {
    globalScope.ganaDriveBYOS = new GanaDriveBYOS();
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GanaDriveBYOS, DRIVE_FOLDER_NAME };
  }
})(typeof window !== 'undefined' ? window : globalThis);
