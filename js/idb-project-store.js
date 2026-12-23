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
  const IDB_VERSION = 2;
  const DEFAULT_DEBOUNCE_MS = 3500;
  const DEFAULT_MAX_INTERVAL_MS = 30000;

  function generateAssetId(projectId, role = 'source') {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${projectId}_${role}_${crypto.randomUUID()}`;
    }
    return `${projectId}_${role}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }

  class LocalProjectIdb {
    constructor(options = {}) {
      this.idbFactory = Object.prototype.hasOwnProperty.call(options, 'indexedDB')
        ? options.indexedDB
        : (typeof indexedDB !== 'undefined' ? indexedDB : null);
      this.db = null;
      this.memFallback = { projects: new Map(), media: new Map(), outbox: new Map(), mediaOutbox: new Map() };
      this.readyPromise = this.idbFactory ? this._open() : Promise.resolve(null);
    }

    _open() {
      return new Promise((resolve, reject) => {
        const req = this.idbFactory.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          const tx = e.target.transaction;
          if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'projectId' });
          if (!db.objectStoreNames.contains('mediaOutbox')) db.createObjectStore('mediaOutbox', { keyPath: 'assetId' });

          if (e.oldVersion < 2 && db.objectStoreNames.contains('media')) {
            const oldMediaStore = tx.objectStore('media');
            if (oldMediaStore.keyPath !== 'assetId') {
              const getAllReq = oldMediaStore.getAll();
              getAllReq.onsuccess = (ev) => {
                const oldRecords = Array.isArray(ev?.target?.result) ? ev.target.result : [];
                db.deleteObjectStore('media');
                const mediaStore = db.createObjectStore('media', { keyPath: 'assetId' });
                mediaStore.createIndex('by_project', 'projectId', { unique: false });
                mediaStore.createIndex('by_project_role', ['projectId', 'role'], { unique: false });
                for (const rec of oldRecords) {
                  const projId = rec.projectId || (typeof rec.key === 'string' ? rec.key.split(':')[0] : 'migrated');
                  const role = rec.role || (typeof rec.key === 'string' ? rec.key.split(':')[1] || 'source' : 'source');
                  mediaStore.put({
                    assetId: rec.assetId || generateAssetId(projId, role),
                    projectId: projId,
                    role,
                    blob: rec.blob,
                    filename: rec.filename || `${role}.mp4`,
                    mimeType: rec.mimeType || rec.blob?.type || 'application/octet-stream',
                    sizeBytes: rec.sizeBytes ?? rec.blob?.size ?? 0,
                    checksum: rec.checksum || null,
                    migratedFromV1Key: rec.key || null,
                    updatedAt: rec.updatedAt || Date.now()
                  });
                }
              };
              getAllReq.onerror = () => {
                try { tx.abort(); } catch (_) {}
              };
              return;
            }
          }
          if (!db.objectStoreNames.contains('media')) {
            const mediaStore = db.createObjectStore('media', { keyPath: 'assetId' });
            mediaStore.createIndex('by_project', 'projectId', { unique: false });
            mediaStore.createIndex('by_project_role', ['projectId', 'role'], { unique: false });
          }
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
      if (!projectId) throw new Error('projectId is required.');
      await this.readyPromise;
      if (!this.db) {
        this.memFallback.projects.delete(projectId);
        this.memFallback.outbox.delete(projectId);
        for (const [assetId, item] of this.memFallback.media.entries()) {
          if (item?.projectId === projectId) this.memFallback.media.delete(assetId);
        }
        for (const [assetId, item] of this.memFallback.mediaOutbox.entries()) {
          if (item?.projectId === projectId) this.memFallback.mediaOutbox.delete(assetId);
        }
        return { deleted: true, projectId };
      }

      // Remove the project snapshot and all local media/upload-outbox entries
      // in one IndexedDB transaction so deleted videos do not leak device quota.
      return await new Promise((resolve, reject) => {
        const tx = this.db.transaction(['projects', 'outbox', 'media', 'mediaOutbox'], 'readwrite');
        tx.objectStore('projects').delete(projectId);
        tx.objectStore('outbox').delete(projectId);

        const mediaStore = tx.objectStore('media');
        const mediaReq = mediaStore.getAll();
        mediaReq.onsuccess = () => {
          for (const item of (mediaReq.result || [])) {
            if (item?.projectId === projectId && item.assetId) mediaStore.delete(item.assetId);
          }
        };

        const mediaOutboxStore = tx.objectStore('mediaOutbox');
        const outboxReq = mediaOutboxStore.getAll();
        outboxReq.onsuccess = () => {
          for (const item of (outboxReq.result || [])) {
            if (item?.projectId === projectId && item.assetId) mediaOutboxStore.delete(item.assetId);
          }
        };

        tx.oncomplete = () => resolve({ deleted: true, projectId });
        tx.onabort = () => reject(tx.error || new Error('IndexedDB project delete aborted'));
        tx.onerror = () => reject(tx.error || new Error('IndexedDB project delete failed'));
      });
    }

    async putMediaBlobByAssetId(assetId, projectId, role, blob, meta = {}) {
      const resolvedId = assetId || generateAssetId(projectId, role);
      return this._tx('media', 'readwrite', (store, mem) => {
        const rec = {
          assetId: resolvedId,
          projectId,
          role,
          blob,
          filename: meta.filename || blob?.name || `${role}.mp4`,
          mimeType: meta.mimeType || blob?.type || 'application/octet-stream',
          sizeBytes: meta.sizeBytes ?? blob?.size ?? 0,
          checksum: meta.checksum || null,
          updatedAt: Date.now()
        };
        if (mem) { mem.set(resolvedId, rec); return resolvedId; }
        return store.put(rec);
      });
    }

    async getMediaBlobByAssetId(assetId) {
      if (!assetId) return null;
      const rec = await this._tx('media', 'readonly', (store, mem) => {
        if (mem) return mem.get(assetId) || null;
        return store.get(assetId);
      });
      return rec?.blob || null;
    }

    async deleteMediaBlobByAssetId(assetId, { removeOutbox = true } = {}) {
      if (!assetId) return { deleted: false };
      await this._tx('media', 'readwrite', (store, mem) => {
        if (mem) return mem.delete(assetId);
        return store.delete(assetId);
      });
      if (removeOutbox) await this.removeMediaOutbox(assetId);
      return { deleted: true, assetId };
    }

    async putMediaBlob(projectId, role, blob, assetId = null) {
      const resolvedId = assetId || generateAssetId(projectId, role);
      await this.putMediaBlobByAssetId(resolvedId, projectId, role, blob);
      return resolvedId;
    }

    async getMediaBlob(projectId, role = 'source') {
      const list = await this._tx('media', 'readonly', (store, mem) => {
        if (mem) {
          return Array.from(mem.values()).filter(r => r.projectId === projectId && r.role === role);
        }
        return store.index('by_project_role').getAll([projectId, role]);
      });
      if (!Array.isArray(list) || list.length === 0) return null;
      list.sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
      return list[0]?.blob || null;
    }

    async putMediaOutbox(entry) {
      return this._tx('mediaOutbox', 'readwrite', (store, mem) => {
        if (mem) { mem.set(entry.assetId, entry); return entry; }
        return store.put(entry);
      });
    }

    async listMediaOutbox() {
      return this._tx('mediaOutbox', 'readonly', (store, mem) => {
        if (mem) return Array.from(mem.values());
        return store.getAll();
      });
    }

    async getMediaOutbox(assetId) {
      return this._tx('mediaOutbox', 'readonly', (store, mem) => {
        if (mem) return mem.get(assetId) || null;
        return store.get(assetId);
      });
    }

    async removeMediaOutbox(assetId) {
      return this._tx('mediaOutbox', 'readwrite', (store, mem) => {
        if (mem) { mem.delete(assetId); return true; }
        return store.delete(assetId);
      });
    }

    async saveMediaAndOutboxAtomic(mediaRecord, outboxEntry) {
      await this.readyPromise;
      if (!this.db) {
        this.memFallback.media.set(mediaRecord.assetId, mediaRecord);
        this.memFallback.mediaOutbox.set(outboxEntry.assetId, outboxEntry);
        return true;
      }
      return new Promise((resolve, reject) => {
        const tx = this.db.transaction(['media', 'mediaOutbox'], 'readwrite');
        tx.objectStore('media').put(mediaRecord);
        tx.objectStore('mediaOutbox').put(outboxEntry);
        tx.oncomplete = () => resolve(true);
        tx.onabort = () => reject(tx.error || new Error('Atomic media IDB transaction aborted'));
        tx.onerror = () => reject(tx.error || new Error('Atomic media IDB transaction failed'));
      });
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
      if (!this.fetchImpl) throw new Error('Cloud sync fetch implementation is unavailable.');
      let res = await this.fetchImpl(`${this.apiBaseUrl}${path}`, { ...init, headers });

      // IndexedDB sync calls fetch directly rather than through the general API
      // client. Recover an expired Supabase session once, then replay the same
      // idempotent request with the new access token.
      if (res.status === 401 && typeof globalScope.ganaAuth?.refreshSession === 'function') {
        try {
          await globalScope.ganaAuth.refreshSession();
          const refreshedToken = this.getToken();
          if (refreshedToken) {
            headers.set('Authorization', `Bearer ${refreshedToken}`);
            res = await this.fetchImpl(`${this.apiBaseUrl}${path}`, { ...init, headers });
          }
        } catch (_) {
          // Preserve the original 401 response; never retry without a new token.
        }
      }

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

    async deleteProject(projectId, { remote = true } = {}) {
      if (!projectId) throw new Error('projectId is required.');
      let remoteResult = null;
      if (remote) {
        remoteResult = await this._apiJson(`/api/drive/projects/${encodeURIComponent(projectId)}`, {
          method: 'DELETE'
        });
      }
      const localResult = await this.idb.deleteProject(projectId);
      return { ...(remoteResult || {}), ...localResult, remoteDeleted: Boolean(remote) };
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

        let reconciledLocally = false;
        if (localProj?.pendingCloudSync && driveSeq > localSeq) {
          const conflictProj = {
            ...localProj,
            hasConflict: true,
            conflictServerManifest: driveManifest,
            conflictDetectedAt: new Date().toISOString()
          };
          await this.idb.putProject(conflictProj);
          reconciledLocally = true;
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
          reconciledLocally = true;
          reconciled.push({ projectId: upd.projectId, action: 'accepted_drive', project: merged });
        }

        if (reconciledLocally) {
          await this._apiJson('/api/drive/sync/ack', {
            method: 'POST',
            body: JSON.stringify({ projectId: upd.projectId })
          }).catch(() => {});
        }
      }

      if (typeof onReconciled === 'function' && reconciled.length > 0) {
        try { onReconciled(reconciled); } catch (_) {}
      }
      return { updates, reconciled };
    }

    async _computeSha256Hex(blob) {
      try {
        if (typeof crypto !== 'undefined' && crypto.subtle && typeof blob?.arrayBuffer === 'function') {
          const buf = await blob.arrayBuffer();
          const hash = await crypto.subtle.digest('SHA-256', buf);
          return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
        }
      } catch (_) {}
      return null;
    }

    async _runMediaUploadEntry(entry, file, { onProgress = null, chunkSize = 4 * 1024 * 1024 } = {}) {
      if (entry.uploadSessionId && (entry.status === 'retry_pending' || Number(entry.uploadedBytes || 0) > 0)) {
        try {
          const st = await this._apiJson(
            `/api/drive/projects/${encodeURIComponent(entry.projectId)}/assets/session/${encodeURIComponent(entry.uploadSessionId)}/status`,
            { method: 'GET' }
          );
          if (st?.completed && st?.file) {
            await this.idb.removeMediaOutbox(entry.assetId);
            this._emit('synced', 'Saved to Drive', `${entry.filename} synced`, entry.projectId);
            return { localOnly: false, assetId: entry.assetId, file: st.file, expiresAt: entry.expiresAt, planAtUpload: entry.planAtUpload };
          }
          if (typeof st?.uploadedBytes === 'number') {
            entry.uploadedBytes = st.uploadedBytes;
            await this.idb.putMediaOutbox(entry);
          }
        } catch (err) {
          if (err?.status === 404 || err?.status === 410) {
            entry.uploadSessionId = null;
            entry.uploadedBytes = 0;
            await this.idb.putMediaOutbox(entry);
          }
        }
      }

      if (!entry.uploadSessionId) {
        this._emit('syncing', 'Uploading to Drive…', entry.filename || entry.role, entry.projectId);
        const init = await this._apiJson(`/api/drive/projects/${encodeURIComponent(entry.projectId)}/assets/resumable-init`, {
          method: 'POST',
          body: JSON.stringify({
            assetId: entry.assetId,
            role: entry.role,
            filename: entry.filename,
            mimeType: entry.mimeType,
            sizeBytes: entry.totalBytes,
            expectedChecksum: entry.checksum || undefined,
            checksumAlgorithm: entry.checksum ? 'sha256' : undefined,
            existingFileId: entry.existingFileId || undefined
          })
        });
        entry.uploadSessionId = init.uploadSessionId;
        entry.expiresAt = init.expiresAt;
        entry.planAtUpload = init.planAtUpload;
        entry.status = 'uploading';
        entry.updatedAt = new Date().toISOString();
        await this.idb.putMediaOutbox(entry);
      }

      const totalBytes = entry.totalBytes;
      let offset = Number(entry.uploadedBytes || 0);
      let uploadedFile = null;
      const step = Math.max(256 * 1024, chunkSize);

      while (offset < totalBytes) {
        const end = Math.min(offset + step, totalBytes);
        const chunk = file.slice(offset, end);
        const token = this.getToken();
        const headers = {
          Authorization: `Bearer ${token}`,
          'Content-Type': entry.mimeType || 'application/octet-stream',
          'Content-Range': `bytes ${offset}-${end - 1}/${totalBytes}`,
          'X-Upload-Session-Id': entry.uploadSessionId
        };
        if (entry.checksum) {
          headers['X-Asset-Checksum'] = entry.checksum;
        }
        const res = await this.fetchImpl(`${this.apiBaseUrl}/api/drive/projects/${encodeURIComponent(entry.projectId)}/assets/chunk`, {
          method: 'PUT',
          headers,
          body: chunk
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (res.status === 404 || res.status === 410) {
            entry.uploadSessionId = null;
            entry.uploadedBytes = 0;
          }
          entry.retries = Number(entry.retries || 0) + 1;
          entry.status = 'retry_pending';
          entry.lastError = json?.error?.message || `Chunk upload failed (${res.status})`;
          entry.updatedAt = new Date().toISOString();
          await this.idb.putMediaOutbox(entry);
          this._emit('failed', 'Upload paused — will retry', entry.lastError, entry.projectId);
          throw new Error(entry.lastError);
        }
        if (json.completed && json.file) {
          offset = totalBytes;
          entry.uploadedBytes = totalBytes;
          uploadedFile = json.file;
          if (typeof onProgress === 'function') {
            onProgress({ assetId: entry.assetId, uploadedBytes: offset, totalBytes, percent: 100 });
          }
          break;
        }
        if (typeof json.uploadedBytes !== 'number') {
          throw new Error('Server did not confirm uploaded byte offset.');
        }
        offset = json.uploadedBytes;
        entry.uploadedBytes = offset;
        entry.updatedAt = new Date().toISOString();
        await this.idb.putMediaOutbox(entry);
        if (typeof onProgress === 'function') {
          onProgress({ assetId: entry.assetId, uploadedBytes: offset, totalBytes, percent: Math.round((offset / totalBytes) * 100) });
        }
      }

      if (!uploadedFile) {
        throw new Error('Upload finished chunks without server completion confirmation.');
      }
      await this.idb.removeMediaOutbox(entry.assetId);
      this._emit('synced', 'Saved to Drive', `${entry.filename} synced`, entry.projectId);
      return {
        localOnly: false,
        assetId: entry.assetId,
        file: uploadedFile,
        expiresAt: entry.expiresAt,
        planAtUpload: entry.planAtUpload
      };
    }

    async uploadAssetToCentralDrive(projectId, file, { assetId = null, role = 'source', existingFileId = null, existingAssetId = null, onProgress = null, chunkSize = 4 * 1024 * 1024 } = {}) {
      if (!file) throw new Error('File is required for Drive upload.');
      const resolvedAssetId = assetId || generateAssetId(projectId, role);
      const checksum = await this._computeSha256Hex(file);
      const outboxEntry = {
        assetId: resolvedAssetId,
        projectId,
        role,
        filename: file.name || `${role}.mp4`,
        mimeType: file.type || 'video/mp4',
        totalBytes: file.size,
        uploadedBytes: 0,
        checksum,
        uploadSessionId: null,
        existingFileId: existingFileId || null,
        existingAssetId: existingAssetId || null,
        retries: 0,
        status: 'queued',
        updatedAt: new Date().toISOString()
      };
      try {
        await this.idb.saveMediaAndOutboxAtomic({
          assetId: resolvedAssetId,
          projectId,
          role,
          blob: file,
          filename: outboxEntry.filename,
          mimeType: outboxEntry.mimeType,
          sizeBytes: file.size,
          checksum,
          updatedAt: Date.now()
        }, outboxEntry);
      } catch (idbErr) {
        this._emit('failed', 'Device storage error', idbErr?.message || 'Unable to store media locally.', projectId);
        throw idbErr;
      }

      if (!this.isOnlineFn() || !this.getToken()) {
        this._emit('offline', 'Waiting for internet', 'Video saved locally on this device.', projectId);
        return { localOnly: true, assetId: resolvedAssetId };
      }
      return this._runMediaUploadEntry(outboxEntry, file, { onProgress, chunkSize });
    }

    async _persistCompletedAssetMetadata(entry, uploadResult) {
      if (!entry?.projectId || !entry?.assetId || !uploadResult?.file?.id) {
        return { updated: false, reason: 'missing_upload_metadata' };
      }
      const project = await this.idb.getProject(entry.projectId);
      if (!project) return { updated: false, reason: 'local_project_missing' };

      const role = String(entry.role || 'source');
      const previousAssetId = entry.existingAssetId || project.assets?.[role]?.assetId || null;
      project.assets = project.assets && typeof project.assets === 'object' ? project.assets : {};
      project.assets[role] = {
        ...(project.assets[role] || {}),
        assetId: entry.assetId,
        fileId: uploadResult.file.id,
        filename: entry.filename || uploadResult.file.name || role,
        sizeBytes: Number(entry.totalBytes || uploadResult.file.size || 0),
        expiresAt: uploadResult.expiresAt || entry.expiresAt || null,
        status: 'active'
      };
      if (role === 'source') {
        project.sourceVideoDriveId = uploadResult.file.id;
        project.filename = entry.filename || project.filename;
      }

      await this.saveEditLocallyAndQueue(project);
      const syncResult = await this.flushProject(entry.projectId);
      if (syncResult?.flushed === true && previousAssetId && previousAssetId !== entry.assetId) {
        await this.idb.deleteMediaBlobByAssetId(previousAssetId).catch(() => {});
      }
      return { updated: true, project, syncResult };
    }

    async resumePendingMediaUploads({ onProgress = null, chunkSize = 4 * 1024 * 1024 } = {}) {
      if (!this.isOnlineFn() || !this.getToken()) {
        return { resumed: 0, remaining: (await this.idb.listMediaOutbox()).length };
      }
      const entries = await this.idb.listMediaOutbox();
      let resumed = 0;
      for (const entry of entries) {
        try {
          const blob = await this.idb.getMediaBlobByAssetId(entry.assetId);
          if (!blob) continue;
          const uploadResult = await this._runMediaUploadEntry({ ...entry }, blob, { onProgress, chunkSize });
          if (!uploadResult?.localOnly && uploadResult?.file?.id) {
            await this._persistCompletedAssetMetadata(entry, uploadResult);
          }
          resumed += 1;
        } catch (_) {}
      }
      return { resumed, remaining: (await this.idb.listMediaOutbox()).length };
    }
  }

  globalScope.GanaCentralIdbSync = {
    LocalProjectIdb,
    CentralDriveSyncClient,
    generateAssetId,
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
