/**
 * Gana Caption Studio - IndexedDB Media & Project Storage
 * Safely persists large video/audio Blobs locally using transaction completion
 * guarantees and surfaces quota/abort/transaction errors explicitly.
 */

const DB_NAME = 'GanaStudioDB';
const DB_VERSION = 1;

function extractIdbError(tx, req, event) {
  return (
    (tx && tx.error) ||
    (req && req.error) ||
    (event && event.target && event.target.error) ||
    null
  );
}

function formatStorageError(rawErr, fallbackMsg) {
  const errName = rawErr && rawErr.name ? rawErr.name : '';
  const errMsg = rawErr && rawErr.message ? rawErr.message : '';
  if (errName === 'QuotaExceededError' || /quota/i.test(errMsg)) {
    const quotaErr = new Error(
      'Browser storage quota exceeded while saving media. Please delete unused projects or free disk space.'
    );
    quotaErr.name = 'QuotaExceededError';
    quotaErr.code = 'QUOTA_EXCEEDED';
    quotaErr.cause = rawErr || undefined;
    return quotaErr;
  }

  const out = new Error(errMsg ? `${fallbackMsg}: ${errMsg}` : fallbackMsg);
  if (errName) out.name = errName;
  if (rawErr) out.cause = rawErr;
  return out;
}

class LocalDatabase {
  constructor(idbFactory = (typeof indexedDB !== 'undefined' ? indexedDB : null)) {
    this.idbFactory = idbFactory;
    this.db = null;
    this.readyPromise = null;
    if (this.idbFactory) {
      this.readyPromise = this.init().catch((err) => {
        // Defer rejection to actual storage operations while keeping error visible
        this._initError = err;
        return null;
      });
    }
  }

  init() {
    if (!this.idbFactory) {
      return Promise.reject(new Error('IndexedDB is unavailable in this environment.'));
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      const request = this.idbFactory.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('projects')) {
          db.createObjectStore('projects', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('media')) {
          db.createObjectStore('media', { keyPath: 'projectId' });
        }
      };

      request.onsuccess = (e) => {
        const db = e.target.result;
        this.db = db;
        this._initError = null;
        if (typeof db === 'object' && db !== null) {
          db.onversionchange = () => {
            try { db.close(); } catch (_) {}
            if (this.db === db) this.db = null;
          };
          db.onclose = () => {
            if (this.db === db) this.db = null;
          };
        }
        if (!settled) {
          settled = true;
          resolve(db);
        }
      };

      request.onblocked = () => {
        const err = new Error('IndexedDB open request was blocked by another open tab or connection.');
        err.name = 'BlockedError';
        console.error('IndexedDB open blocked:', err);
        fail(err);
      };

      request.onerror = (e) => {
        const raw = (e && e.target && e.target.error) || request.error;
        const formatted = formatStorageError(raw, 'Failed to open local IndexedDB storage');
        console.error('IndexedDB open error:', formatted);
        fail(formatted);
      };
    });
  }

  async ensureDb() {
    if (this.db) return this.db;
    if (!this.idbFactory) {
      throw new Error('IndexedDB is unavailable in this environment.');
    }
    this.readyPromise = this.init();
    this.db = await this.readyPromise;
    return this.db;
  }

  async _runMediaTx(mode, fallbackErrorMsg, executeRequest) {
    const db = await this.ensureDb();
    return new Promise((resolve, reject) => {
      let settled = false;
      let tx;
      let req = null;
      let resultValue;

      const fail = (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      try {
        tx = db.transaction('media', mode);
      } catch (openTxErr) {
        if (openTxErr && openTxErr.name === 'InvalidStateError') {
          this.db = null;
        }
        fail(formatStorageError(openTxErr, fallbackErrorMsg));
        return;
      }

      tx.oncomplete = () => {
        if (!settled) {
          settled = true;
          resolve(resultValue);
        }
      };

      tx.onabort = (e) => {
        const raw = extractIdbError(tx, req, e);
        fail(formatStorageError(raw, `${fallbackErrorMsg} (transaction aborted)`));
      };

      tx.onerror = (e) => {
        const raw = extractIdbError(tx, req, e);
        fail(formatStorageError(raw, fallbackErrorMsg));
      };

      try {
        const store = tx.objectStore('media');
        req = executeRequest(store, (val) => {
          resultValue = val;
        });

        if (req) {
          req.onerror = (e) => {
            const raw = extractIdbError(tx, req, e);
            fail(formatStorageError(raw, fallbackErrorMsg));
          };
        }
      } catch (execErr) {
        fail(formatStorageError(execErr, fallbackErrorMsg));
      }
    });
  }

  async saveVideoBlob(projectId, blob) {
    if (typeof projectId !== 'string' || !projectId.trim()) {
      throw new Error('Cannot save media: missing valid projectId.');
    }
    if (typeof Blob === 'undefined' || !(blob instanceof Blob) || blob.size <= 0) {
      throw new Error('Cannot save media: expected a non-empty File or Blob.');
    }

    await this._runMediaTx('readwrite', 'Failed to save video media to IndexedDB', (store, setResult) => {
      const req = store.put({ projectId, blob, updatedAt: Date.now() });
      req.onsuccess = () => setResult(true);
      return req;
    });
    return true;
  }

  async getVideoBlob(projectId) {
    if (typeof projectId !== 'string' || !projectId.trim()) {
      return null;
    }

    const recordBlob = await this._runMediaTx('readonly', 'Failed to read video media from IndexedDB', (store, setResult) => {
      const req = store.get(projectId);
      req.onsuccess = (e) => {
        const result = (e && e.target && e.target.result) || req.result;
        setResult(result && result.blob ? result.blob : null);
      };
      return req;
    });

    return recordBlob || null;
  }

  async deleteVideoBlob(projectId) {
    if (typeof projectId !== 'string' || !projectId.trim()) {
      return false;
    }

    await this._runMediaTx('readwrite', 'Failed to delete video media from IndexedDB', (store, setResult) => {
      const req = store.delete(projectId);
      req.onsuccess = () => setResult(true);
      return req;
    });
    return true;
  }

  async deleteProjectMedia(projectId) {
    if (typeof projectId !== 'string' || !projectId.trim()) {
      return false;
    }

    await this._runMediaTx('readwrite', 'Failed to delete project media records from IndexedDB', (store, setResult) => {
      let pending = 2;
      const done = () => {
        pending -= 1;
        if (pending <= 0) setResult(true);
      };
      const reqMain = store.delete(projectId);
      const reqAudio = store.delete(`${projectId}__audio`);
      reqMain.onsuccess = done;
      reqAudio.onsuccess = done;
      reqMain.onerror = (e) => {
        reqAudio.onerror?.(e);
      };
      return reqAudio;
    });
    return true;
  }
}

if (typeof window !== 'undefined') {
  window.localDatabase = new LocalDatabase();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { LocalDatabase, DB_NAME, DB_VERSION, formatStorageError };
}
