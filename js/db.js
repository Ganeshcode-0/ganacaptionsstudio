/**
 * Gana Captions Studio - IndexedDB Media & Project Storage
 * Safely awaits tx.oncomplete/onabort for binary video/audio Blobs.
 */

const DB_NAME = 'GanaStudioDB';
const DB_VERSION = 2;

class LocalDatabase {
  constructor() {
    this.db = null;
    this.readyPromise = typeof indexedDB !== 'undefined' ? this.init() : Promise.resolve(null);
  }

  init() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('projects')) {
          db.createObjectStore('projects', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('media')) {
          db.createObjectStore('media', { keyPath: 'projectId' });
        }
        if (!db.objectStoreNames.contains('audio')) {
          db.createObjectStore('audio', { keyPath: 'projectId' });
        }
      };

      request.onsuccess = (e) => {
        this.db = e.target.result;
        resolve(this.db);
      };

      request.onerror = (e) => {
        reject(e?.target?.error || new Error('IndexedDB open error'));
      };
    });
  }

  _isValidBlob(payload) {
    return typeof Blob !== 'undefined' ? payload instanceof Blob : Boolean(payload && typeof payload.size === 'number');
  }

  async _putStoreBlob(storeName, projectId, blob) {
    if (!projectId || !this._isValidBlob(blob)) {
      throw new Error(`Invalid projectId or Blob payload for store "${storeName}".`);
    }
    await this.readyPromise;
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put({ projectId, blob, updatedAt: Date.now() });
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB write transaction aborted'));
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write transaction failed'));
    });
  }

  async _getStoreBlob(storeName, projectId) {
    if (!projectId) return null;
    await this.readyPromise;
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(projectId);
      let result = null;
      req.onsuccess = (e) => {
        result = e?.target?.result?.blob || null;
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB read transaction aborted'));
      tx.onerror = () => reject(tx.error || new Error('IndexedDB read transaction failed'));
    });
  }

  async _deleteStoreBlob(storeName, projectId) {
    if (!projectId) return true;
    await this.readyPromise;
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.delete(projectId);
      tx.oncomplete = () => resolve(true);
      tx.onabort = () => reject(tx.error || new Error('IndexedDB delete transaction aborted'));
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete transaction failed'));
    });
  }

  saveVideoBlob(projectId, blob) {
    return this._putStoreBlob('media', projectId, blob);
  }

  getVideoBlob(projectId) {
    return this._getStoreBlob('media', projectId);
  }

  deleteVideoBlob(projectId) {
    return this._deleteStoreBlob('media', projectId);
  }

  saveAudioBlob(projectId, blob) {
    return this._putStoreBlob('audio', projectId, blob);
  }

  getAudioBlob(projectId) {
    return this._getStoreBlob('audio', projectId);
  }

  deleteAudioBlob(projectId) {
    return this._deleteStoreBlob('audio', projectId);
  }

  async duplicateMediaBlobs(sourceProjectId, targetProjectId) {
    const vid = await this.getVideoBlob(sourceProjectId).catch(() => null);
    if (vid) await this.saveVideoBlob(targetProjectId, vid);
    const aud = await this.getAudioBlob(sourceProjectId).catch(() => null);
    if (aud) await this.saveAudioBlob(targetProjectId, aud);
    return { copiedVideo: Boolean(vid), copiedAudio: Boolean(aud) };
  }

  async saveVideoHandle(projectId, handle) {
    if (!projectId || !handle) return false;
    await this.readyPromise;
    if (!this.db || !this.db.objectStoreNames?.contains?.('projects')) return false;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction('projects', 'readwrite');
        tx.objectStore('projects').put({ id: `handle:${projectId}`, handle, updatedAt: Date.now() });
        tx.oncomplete = () => resolve(true);
        tx.onabort = () => resolve(false);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }

  async getVideoHandle(projectId) {
    if (!projectId) return null;
    await this.readyPromise;
    if (!this.db || !this.db.objectStoreNames?.contains?.('projects')) return null;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction('projects', 'readonly');
        const req = tx.objectStore('projects').get(`handle:${projectId}`);
        let handle = null;
        req.onsuccess = (e) => {
          handle = e?.target?.result?.handle || null;
        };
        tx.oncomplete = () => resolve(handle);
        tx.onerror = () => resolve(null);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async deleteVideoHandle(projectId) {
    if (!projectId) return true;
    await this.readyPromise;
    if (!this.db || !this.db.objectStoreNames?.contains?.('projects')) return true;
    return new Promise((resolve) => {
      try {
        const tx = this.db.transaction('projects', 'readwrite');
        tx.objectStore('projects').delete(`handle:${projectId}`);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_) {
        resolve(false);
      }
    });
  }
}

if (typeof window !== 'undefined') {
  window.LocalDatabase = LocalDatabase;
  window.localDatabase = new LocalDatabase();
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { LocalDatabase, DB_NAME, DB_VERSION };
}
