/**
 * Gana Captions Studio — IndexedDB Local-First Persistence, Outbox & Central Drive Sync
 *
 * - Immediately persists every edit and media blob to IndexedDB (never large blobs in localStorage).
 * - Requests persistent storage (`navigator.storage.persist()`) & monitors `navigator.storage.estimate()`.
 * - Batches cloud writes to `/api/drive/projects/:id/manifest` (3.5s debounce, 30s max interval).
 * - Preserves pending edits in a durable IndexedDB outbox when offline; replays on reconnect/startup.
 * - Never clears outbox before backend confirms Google Drive saved the revision.
 * - Truthful statuses: "Saved on this device", "Waiting for internet", "Syncing to Drive",
 *   "Saved to Drive", "Sync failed".
 */

(function initGanaIdbSync(globalScope) {
  const IDB_NAME = 'GanaCentralStudioIDB';
  const IDB_VERSION = 1;
  const DEFAULT_DEBOUNCE_MS = 3500;
  const DEFAULT_MAX_INTERVAL_MS = 30000;

  class LocalProjectIdb {
    constructor(options = {}) {
      this.idbFactory = options.indexedDB || (typeof indexedDB !== 'undefined' ? indexedDB : null);
      this.db = null;
      this.memFallback = { projects: new Map(), media: new Map(), outbox: new Map() };
      this.readyPromise = this.idbFactory ? this._open() : Promise.resolve(null);
    }

    _open() {
      return new Promise((resolve, reject) => {
        const req = this.idbFactory.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'key' });
          if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'projectId' });
        };
        req.onsuccess = (e) => {
          this.db = e.target.result;
          resolve(this.db);
        };
        req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
      });
    }

    async _tx(storeName, mode, fn) {
      await this.readyPromise;
      if (!this.db) {
        return fn(null, this.memFallback[storeName]);
      }
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let result;
        const req = fn(store, null);
        if (req && typeof req === 'object' && 'onsuccess' in req) {
          req.onsuccess = (ev) => { result = ev?.target?.result; };
        }
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
        tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
      });
    }

    async putProject(project) {
      const clean = { ...project };
      delete clean.videoBlob;
      delete clean.audioBlob;
      delete clean.videoFile;
      delete clean.audioFile;
      return this._tx('projects', 'readwrite', (store, mem) => {
        if (mem) { mem.set(clean.id, clean); return clean; }
        return store.put(clean);
      });
    }

    async getProject(projectId) {
      return this._tx('projects', 'readonly', (store, mem) => {
        if (mem) return mem.get(projectId) || null;
        return store.get(projectId);
      });
    }

    async listProjects() {
      return this._tx('projects', 'readonly', (store, mem) => {
        if (mem) return Array.from(mem.values());
        return store.getAll();
      });
    }

    async deleteProject(projectId) {
      await this._tx('projects', 'readwrite', (store, mem) => {
        if (mem) { mem.delete(projectId); return true; }
        return store.delete(projectId);
      });
      await this.removeOutbox(projectId);
    }

    async putMediaBlob(projectId, role, blob) {
      const key = `${projectId}:${role}`;
      return this._tx('media', 'readwrite', (store, mem) => {
        const rec = { key, projectId, role, blob, updatedAt: Date.now() };
        if (mem) { mem.set(key, rec); return true; }
        return store.put(rec);
      });
    }

    async getMediaBlob(projectId, role = 'source') {
      const key = `${projectId}:${role}`;
      const rec = await this._tx('media', 'readonly', (store, mem) => {
        if (mem) return mem.get(key) || null;
        return store.get(key);
      });
      return rec?.blob || null;
    }

    async enqueueOutbox(entry) {
      return this._tx('outbox', 'readwrite', (store, mem) => {
        if (mem) { mem.set(entry.projectId, entry); return entry; }
        return store.put(entry);
      });
    }

    async listOutbox() {
      return this._tx('outbox', 'readonly', (store, mem) => {
        if (mem) return Array.from(mem.values());
        return store.getAll();
      });
    }

    async removeOutbox(projectId) {
      return this._tx('outbox', 'readwrite', (store, mem) => {
        if (mem) { mem.delete(projectId); return true; }
        return store.delete(projectId);
      });
    }

    /**
     * Atomically writes project snapshot + outbox entry in a single IndexedDB transaction.
     */
    async saveProjectAndOutboxAtomic(project, outboxEntry) {
      const clean = { ...project };
      delete clean.videoBlob;
      delete clean.audioBlob;
      delete clean.videoFile;
      delete clean.audioFile;
      await this.readyPromise;
      if (!this.db) {
        this.memFallback.projects.set(clean.id, clean);
        this.memFallback.outbox.set(outboxEntry.projectId, outboxEntry);
        return true;
      }
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(['projects', 'outbox'], 'readwrite');
        tx.objectStore('projects').put(clean);
        tx.objectStore('outbox').put(outboxEntry);
        tx.oncomplete = () => resolve(true);
        tx.onabort = () => reject(tx.error || new Error('Atomic IDB transaction aborted'));
        tx.onerror = () => reject(tx.error || new Error('Atomic IDB transaction failed'));
      });
    }
  }

  class CentralDriveSyncClient {
    constructor(options = {}) {
      this.idb = options.idb || new LocalProjectIdb(options);
      this.apiBaseUrl = String(options.apiBaseUrl || globalScope.GANA_CONFIG?.apiBaseUrl || '').replace(/\/+$/, '');
      this.getToken = options.getToken || (() => globalScope.ganaAuth?.getAccessToken?.() || null);
      this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalScope) : null);
      this.debounceMs = Number(options.debounceMs || DEFAULT_DEBOUNCE_MS);
      this.maxIntervalMs = Number(options.maxIntervalMs || DEFAULT_MAX_INTERVAL_MS);
      this.isOnlineFn = options.isOnlineFn || (() => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true));
      this.onStatusChange = typeof options.onStatusChange === 'function' ? options.onStatusChange : null;

      this.debounceTimers = new Map();
      this.firstDirtyAt = new Map();
      this.latestSeq = new Map();
      this.status = { state: 'idle', label: 'Saved on this device', detail: '', projectId: null };
    }

    _emit(state, label, detail = '', projectId = null) {
      this.status = { state, label, detail, projectId, updatedAt: new Date().toISOString() };
      if (this.onStatusChange) {
        try { this.onStatusChange({ ...this.status }); } catch (_) {}
      }
      return this.status;
    }

    async requestPersistentStorage() {
      const out = { persisted: false, supported: false, quota: null, usage: null };
      try {
        if (typeof navigator !== 'undefined' && navigator.storage) {
          out.supported = true;
          if (typeof navigator.storage.persisted === 'function') {
            out.persisted = await navigator.storage.persisted();
          }
          if (!out.persisted && typeof navigator.storage.persist === 'function') {
            out.persisted = await navigator.storage.persist();
          }
          if (typeof navigator.storage.estimate === 'function') {
            const est = await navigator.storage.estimate();
            out.quota = est?.quota ?? null;
            out.usage = est?.usage ?? null;
          }
        }
      } catch (_) {}
      return out;
    }

    async _apiJson(path, init = {}) {
      const token = this.getToken();
      if (!token) {
        const err = new Error('Sign in required for cloud sync.');
        err.code = 'UNAUTHENTICATED';
        throw err;
      }
      const headers = new Headers(init.headers || {});
      headers.set('Authorization', `Bearer ${token}`);
      if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await this.fetchImpl(`${this.apiBaseUrl}${path}`, { ...init, headers });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(json?.error?.message || `HTTP ${res.status}`);
        err.status = res.status;
        err.code = json?.error?.code || 'CLOUD_SYNC_ERROR';
        err.payload = json;
        throw err;
      }
      return json;
    }

    /**
     * Immediately saves project locally to IndexedDB and queues cloud sync.
     * Never loses edits if offline or if browser refreshes.
     */
    async saveEditLocallyAndQueue(project) {
      if (!project?.id) return null;
      const nextSeq = Math.max(Number(project.saveSequence || 0), (this.latestSeq.get(project.id) || 0)) + 1;
      this.latestSeq.set(project.id, nextSeq);

      const snapshot = {
        ...project,
        saveSequence: nextSeq,
        pendingCloudSync: true,
        localSavedAt: new Date().toISOString()
      };

      try {
        await this.idb.saveProjectAndOutboxAtomic(snapshot, {
          projectId: snapshot.id,
          saveSequence: nextSeq,
          queuedAt: Date.now(),
          retries: 0,
          manifest: snapshot
        });
      } catch (err) {
        if (err?.name === 'QuotaExceededError') {
          this._emit('quota_exceeded', 'Device storage full', 'Free browser storage space to prevent data loss.', snapshot.id);
        }
        throw err;
      }

      if (!this.isOnlineFn()) {
        this._emit('offline', 'Waiting for internet', 'Saved on this device; will sync when online.', snapshot.id);
        return { localSaved: true, queued: true, online: false, saveSequence: nextSeq };
      }

      this._emit('local_saved', 'Saved on this device', 'Queued for Drive sync…', snapshot.id);
      this._scheduleBatchSync(snapshot.id);
      return { localSaved: true, queued: true, online: true, saveSequence: nextSeq };
    }

    _scheduleBatchSync(projectId) {
      const existing = this.debounceTimers.get(projectId);
      if (existing) clearTimeout(existing);

      const now = Date.now();
      const firstDirty = this.firstDirtyAt.get(projectId) || now;
      this.firstDirtyAt.set(projectId, firstDirty);

      const elapsed = now - firstDirty;
      const delay = elapsed >= this.maxIntervalMs ? 0 : Math.min(this.debounceMs, this.maxIntervalMs - elapsed);

      const timer = setTimeout(() => {
        this.debounceTimers.delete(projectId);
        this.firstDirtyAt.delete(projectId);
        this.flushProject(projectId).catch(() => {});
      }, delay);
      this.debounceTimers.set(projectId, timer);
    }

    async flushProject(projectId) {
      if (!this.isOnlineFn()) {
        this._emit('offline', 'Waiting for internet', 'Changes remain safely stored on this device.', projectId);
        return { flushed: false, reason: 'offline' };
      }
      const token = this.getToken();
      if (!token) {
        this._emit('local_saved', 'Saved on this device', 'Sign in to sync to cloud.', projectId);
        return { flushed: false, reason: 'unauthenticated' };
      }

      const localProj = await this.idb.getProject(projectId);
      const outboxList = await this.idb.listOutbox();
      const outboxEntry = outboxList.find(x => x.projectId === projectId);
      const payload = localProj || outboxEntry?.manifest;
      if (!payload) return { flushed: false, reason: 'nothing_to_flush' };

      this._emit('syncing', 'Syncing to Drive', 'Uploading latest project manifest…', projectId);
      try {
        const res = await this._apiJson(`/api/drive/projects/${encodeURIComponent(projectId)}/manifest`, {
          method: 'PUT',
          body: JSON.stringify({
            manifest: payload,
            expectedSequence: payload.cloudSequence || payload.saveSequence || 0
          })
        });
        const cloudMeta = {
          cloudSequence: res?.manifest?.saveSequence || payload.saveSequence,
          driveFolderId: res?.driveFolderId || payload.driveFolderId,
          manifestFileId: res?.manifestFileId || payload.manifestFileId,
          lastSyncedAt: res?.driveModifiedTime || new Date().toISOString()
        };

        // Race-safe check BEFORE writing to IndexedDB:
        // Never overwrite a newer local revision created while the upload was in flight!
        const currentLocal = await this.idb.getProject(projectId);
        if (currentLocal && Number(currentLocal.saveSequence || 0) > Number(payload.saveSequence || 0)) {
          const preserved = { ...currentLocal, ...cloudMeta, pendingCloudSync: true };
          await this.idb.putProject(preserved);
          this._scheduleBatchSync(projectId);
          this._emit('local_saved', 'Saved on this device', 'Newer edit queued for Drive sync…', projectId);
          return { flushed: true, supersededByNewerLocalEdit: true, synced: preserved };
        }

        const synced = {
          ...(currentLocal || payload),
          ...cloudMeta,
          pendingCloudSync: false
        };
        await this.idb.putProject(synced);
        await this.idb.removeOutbox(projectId);
        this._emit('synced', 'Saved to Drive', `Synced at ${new Date().toLocaleTimeString()}`, projectId);
        return { flushed: true, synced };
      } catch (err) {
        if (err?.status === 409 && err?.payload?.serverManifest) {
          // Conflict: preserve both local unsynced copy & cloud revision
          const conflictProj = {
            ...payload,
            hasConflict: true,
            conflictServerManifest: err.payload.serverManifest,
            conflictDetectedAt: new Date().toISOString()
          };
          await this.idb.putProject(conflictProj);
          this._emit('conflict', 'Sync conflict detected', 'Both local edits and Drive changes preserved.', projectId);
          return { flushed: false, conflict: true, serverManifest: err.payload.serverManifest };
        }
        this._emit('failed', 'Sync failed', err?.message || 'Retrying later; local copy is safe.', projectId);
        throw err;
      }
    }

    async replayPendingOutbox() {
      if (!this.isOnlineFn() || !this.getToken()) return { replayed: 0, remaining: (await this.idb.listOutbox()).length };
      const entries = await this.idb.listOutbox();
      let replayed = 0;
      for (const entry of entries) {
        try {
          const out = await this.flushProject(entry.projectId);
          if (out?.flushed) replayed += 1;
        } catch (_) {}
      }
      const remaining = (await this.idb.listOutbox()).length;
      return { replayed, remaining };
    }

    /**
     * Polls /api/drive/sync/poll for external Drive edits and reconciles them
     * safely into IndexedDB without overwriting unsynced local edits.
     */
    async pollAndReconcileExternalChanges(onReconciled = null) {
      if (!this.isOnlineFn() || !this.getToken()) return { updates: [] };
      const res = await this._apiJson('/api/drive/sync/poll', { method: 'GET' });
      const updates = Array.isArray(res?.updates) ? res.updates : [];
      const reconciled = [];

      for (const upd of updates) {
        if (!upd.projectId || !upd.manifest) continue;
        const localProj = await this.idb.getProject(upd.projectId);
        const driveManifest = upd.manifest;
        const localSeq = Number(localProj?.saveSequence || 0);
        const driveSeq = Number(driveManifest.saveSequence || 0);

        if (localProj?.pendingCloudSync && driveSeq > localSeq) {
          const conflictProj = {
            ...localProj,
            hasConflict: true,
            conflictServerManifest: driveManifest,
            conflictDetectedAt: new Date().toISOString()
          };
          await this.idb.putProject(conflictProj);
          reconciled.push({ projectId: upd.projectId, action: 'conflict_preserved', project: conflictProj });
          this._emit('conflict', 'Sync conflict detected', 'External Drive edit conflicts with local unsynced changes.', upd.projectId);
        } else if (!localProj || (!localProj.pendingCloudSync && driveSeq >= localSeq)) {
          const merged = {
            ...driveManifest,
            pendingCloudSync: false,
            cloudSequence: driveSeq,
            syncStatus: 'synced'
          };
          await this.idb.putProject(merged);
          reconciled.push({ projectId: upd.projectId, action: 'accepted_drive', project: merged });
        }

        await this._apiJson('/api/drive/sync/ack', {
          method: 'POST',
          body: JSON.stringify({ projectId: upd.projectId })
        }).catch(() => {});
      }

      if (typeof onReconciled === 'function' && reconciled.length > 0) {
        try { onReconciled(reconciled); } catch (_) {}
      }
      return { updates, reconciled };
    }

    async uploadAssetToCentralDrive(projectId, file, { role = 'source', onProgress = null, chunkSize = 4 * 1024 * 1024 } = {}) {
      if (!file) throw new Error('File is required for Drive upload.');
      await this.idb.putMediaBlob(projectId, role, file);
      if (!this.isOnlineFn() || !this.getToken()) {
        this._emit('offline', 'Waiting for internet', 'Video saved locally on this device.', projectId);
        return { localOnly: true };
      }

      this._emit('syncing', 'Uploading to Drive…', file.name || role, projectId);
      const init = await this._apiJson(`/api/drive/projects/${encodeURIComponent(projectId)}/assets/resumable-init`, {
        method: 'POST',
        body: JSON.stringify({
          role,
          filename: file.name || `${role}.mp4`,
          mimeType: file.type || 'video/mp4',
          sizeBytes: file.size
        })
      });

      const totalBytes = file.size;
      let offset = 0;
      let uploadedFile = null;
      const step = Math.max(256 * 1024, chunkSize);

      while (offset < totalBytes) {
        const end = Math.min(offset + step, totalBytes);
        const chunk = file.slice(offset, end);
        const token = this.getToken();
        const res = await this.fetchImpl(`${this.apiBaseUrl}/api/drive/projects/${encodeURIComponent(projectId)}/assets/chunk`, {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': file.type || 'application/octet-stream',
            'Content-Range': `bytes ${offset}-${end - 1}/${totalBytes}`,
            'X-Drive-Upload-Url': init.sessionUrl
          },
          body: chunk
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error?.message || `Chunk upload failed (${res.status})`);
        offset = end;
        if (typeof onProgress === 'function') {
          onProgress({ uploadedBytes: offset, totalBytes, percent: Math.round((offset / totalBytes) * 100) });
        }
        if (json.completed && json.file) {
          uploadedFile = json.file;
          break;
        }
      }
      return { localOnly: false, file: uploadedFile, expiresAt: init.expiresAt, planAtUpload: init.planAtUpload };
    }
  }

  globalScope.GanaCentralIdbSync = {
    LocalProjectIdb,
    CentralDriveSyncClient,
    DEFAULT_DEBOUNCE_MS,
    DEFAULT_MAX_INTERVAL_MS
  };
  if (typeof window !== 'undefined' && !globalScope.ganaIdbSync) {
    globalScope.ganaIdbSync = new CentralDriveSyncClient();
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      LocalProjectIdb,
      CentralDriveSyncClient,
      DEFAULT_DEBOUNCE_MS,
      DEFAULT_MAX_INTERVAL_MS
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
