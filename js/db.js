/**
 * Gana Caption Studio - IndexedDB Media & Project Storage
 * Safely persists large video files and project metadata locally.
 */

const DB_NAME = 'GanaStudioDB';
const DB_VERSION = 1;

class LocalDatabase {
  constructor() {
    this.db = null;
    this.readyPromise = this.init();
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
      };

      request.onsuccess = (e) => {
        this.db = e.target.result;
        resolve(this.db);
      };

      request.onerror = (e) => {
        console.error('IndexedDB open error:', e);
        reject(e);
      };
    });
  }

  async saveVideoBlob(projectId, blob) {
    await this.readyPromise;
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('media', 'readwrite');
      const store = tx.objectStore('media');
      const req = store.put({ projectId, blob, updatedAt: Date.now() });
      req.onsuccess = () => resolve(true);
      req.onerror = (e) => reject(e);
    });
  }

  async getVideoBlob(projectId) {
    await this.readyPromise;
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('media', 'readonly');
      const store = tx.objectStore('media');
      const req = store.get(projectId);
      req.onsuccess = (e) => {
        if (e.target.result && e.target.result.blob) {
          resolve(e.target.result.blob);
        } else {
          resolve(null);
        }
      };
      req.onerror = (e) => reject(e);
    });
  }

  async deleteVideoBlob(projectId) {
    await this.readyPromise;
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('media', 'readwrite');
      const store = tx.objectStore('media');
      const req = store.delete(projectId);
      req.onsuccess = () => resolve(true);
      req.onerror = (e) => reject(e);
    });
  }
}

window.localDatabase = new LocalDatabase();
