/**
 * Gana Caption Studio - Store & State Management
 * Separates serializable project metadata (localStorage + undo/redo history)
 * from binary media Blobs (IndexedDB) and runtime object URLs.
 */

const STORAGE_KEY = 'gana_caption_studio_projects';
const NON_SERIALIZABLE_PROJECT_KEYS = new Set([
  'videoFile',
  'videoBlob',
  'videoSrc',
  'audioFile',
  'audioBlob',
  'audioSrc',
  'mediaLoadError'
]);

function isValidBlob(value) {
  return typeof Blob !== 'undefined' && value instanceof Blob && typeof value.size === 'number' && value.size > 0;
}

class ProjectStore {
  constructor(options = {}) {
    this.storage = options.storage !== undefined
      ? options.storage
      : (typeof localStorage !== 'undefined' ? localStorage : null);
    this.database = options.database !== undefined
      ? options.database
      : (typeof window !== 'undefined' ? window.localDatabase : null);
    this.urlApi = options.urlApi !== undefined
      ? options.urlApi
      : (typeof URL !== 'undefined' ? URL : null);
    this.onError = typeof options.onError === 'function' ? options.onError : null;

    this.currentProject = null;
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.projects = [];
    this.mediaRegistry = new Map();
    this.loadFromStorage();
  }

  _reportError(err) {
    if (this.onError) {
      try { this.onError(err); } catch (_) {}
    } else if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
      window.showToast(err && err.message ? err.message : 'Storage operation failed', 'error');
    }
  }

  toSerializableProject(project) {
    if (!project || typeof project !== 'object') return null;

    const clean = {};
    for (const [key, val] of Object.entries(project)) {
      if (NON_SERIALIZABLE_PROJECT_KEYS.has(key)) continue;
      if (key === 'captions') continue;
      if (typeof Blob !== 'undefined' && val instanceof Blob) continue;
      if (typeof val === 'function' || val === undefined) continue;
      clean[key] = val;
    }

    clean.captions = Array.isArray(project.captions)
      ? JSON.parse(JSON.stringify(project.captions))
      : [];

    if (clean.hasVideoMedia === undefined) {
      const entry = clean.id ? this.mediaRegistry.get(clean.id) : null;
      clean.hasVideoMedia = Boolean(
        (entry && entry.videoBlob) ||
        isValidBlob(project.videoFile) ||
        isValidBlob(project.videoBlob) ||
        (clean.videoFileSize && clean.videoFileSize > 0)
      );
    }

    if (clean.hasAudioMedia === undefined) {
      const entry = clean.id ? this.mediaRegistry.get(clean.id) : null;
      clean.hasAudioMedia = Boolean(
        (entry && entry.audioBlob) ||
        isValidBlob(project.audioFile) ||
        isValidBlob(project.audioBlob) ||
        (clean.audioFileSize && clean.audioFileSize > 0)
      );
    }

    return clean;
  }

  _revokeUrl(url) {
    if (typeof url === 'string' && url.startsWith('blob:') && this.urlApi && typeof this.urlApi.revokeObjectURL === 'function') {
      try {
        this.urlApi.revokeObjectURL(url);
      } catch (e) {
        console.warn('Failed to revoke object URL:', e);
      }
    }
  }

  _createObjectUrl(blob) {
    if (!isValidBlob(blob)) return null;
    if (!this.urlApi || typeof this.urlApi.createObjectURL !== 'function') return null;
    return this.urlApi.createObjectURL(blob);
  }

  _setVideoMediaEntry(projectId, blob) {
    if (!projectId) return null;
    const prev = this.mediaRegistry.get(projectId) || {
      videoBlob: null,
      videoUrl: null,
      audioBlob: null,
      audioUrl: null
    };

    if (prev.videoUrl) {
      this._revokeUrl(prev.videoUrl);
    }

    const nextEntry = {
      ...prev,
      videoBlob: isValidBlob(blob) ? blob : null,
      videoUrl: isValidBlob(blob) ? this._createObjectUrl(blob) : null
    };
    this.mediaRegistry.set(projectId, nextEntry);
    return nextEntry;
  }

  _setAudioMediaEntry(projectId, blob) {
    if (!projectId) return null;
    const prev = this.mediaRegistry.get(projectId) || {
      videoBlob: null,
      videoUrl: null,
      audioBlob: null,
      audioUrl: null
    };

    if (prev.audioUrl) {
      this._revokeUrl(prev.audioUrl);
    }

    const nextEntry = {
      ...prev,
      audioBlob: isValidBlob(blob) ? blob : null,
      audioUrl: isValidBlob(blob) ? this._createObjectUrl(blob) : null
    };
    this.mediaRegistry.set(projectId, nextEntry);
    return nextEntry;
  }

  revokeProjectMedia(projectId) {
    if (!projectId) return;
    const entry = this.mediaRegistry.get(projectId);
    if (!entry) return;
    if (entry.videoUrl) this._revokeUrl(entry.videoUrl);
    if (entry.audioUrl) this._revokeUrl(entry.audioUrl);
    this.mediaRegistry.delete(projectId);
  }

  _attachRuntimeMedia(project) {
    if (!project) return project;
    const entry = this.mediaRegistry.get(project.id);
    project.videoFile = entry && isValidBlob(entry.videoBlob) ? entry.videoBlob : null;
    project.videoBlob = project.videoFile;
    project.videoSrc = entry && entry.videoUrl ? entry.videoUrl : null;
    project.audioFile = entry && isValidBlob(entry.audioBlob) ? entry.audioBlob : null;
    project.audioSrc = entry && entry.audioUrl ? entry.audioUrl : null;
    return project;
  }

  loadFromStorage() {
    try {
      if (!this.storage) {
        this.projects = [];
        return;
      }
      const data = this.storage.getItem(STORAGE_KEY);
      const parsed = data ? JSON.parse(data) : [];
      this.projects = Array.isArray(parsed)
        ? parsed.map(p => this.toSerializableProject(p)).filter(Boolean)
        : [];
    } catch (e) {
      console.warn('Could not read projects from localStorage:', e);
      this.projects = [];
    }
  }

  saveToStorage({ throwOnError = false } = {}) {
    if (!this.storage) return true;
    try {
      const sanitized = this.projects.map(p => this.toSerializableProject(p)).filter(Boolean);
      this.storage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
      return true;
    } catch (e) {
      const errMsg = e && e.name === 'QuotaExceededError'
        ? 'Local storage quota exceeded. Project changes could not be saved.'
        : `Failed to persist project metadata: ${e && e.message ? e.message : 'Storage error'}`;
      const wrapped = new Error(errMsg);
      if (e && e.name) wrapped.name = e.name;
      if (e) wrapped.cause = e;
      console.error('Could not save to localStorage:', wrapped);
      this._reportError(wrapped);
      if (throwOnError) throw wrapped;
      return false;
    }
  }

  getAllProjects() {
    return this.projects;
  }

  getProject(id) {
    return this.projects.find(p => p.id === id);
  }

  async getProjectMediaBlob(projectId, { preferAudio = false } = {}) {
    if (!projectId) return null;
    let entry = this.mediaRegistry.get(projectId);

    if (preferAudio) {
      if (entry && isValidBlob(entry.audioBlob)) return entry.audioBlob;
      if (this.database) {
        const audioBlob = await this.database.getVideoBlob(`${projectId}__audio`);
        if (isValidBlob(audioBlob)) {
          entry = this._setAudioMediaEntry(projectId, audioBlob);
          return entry.audioBlob;
        }
      }
    }

    if (entry && isValidBlob(entry.videoBlob)) return entry.videoBlob;
    if (this.database) {
      const videoBlob = await this.database.getVideoBlob(projectId);
      if (isValidBlob(videoBlob)) {
        entry = this._setVideoMediaEntry(projectId, videoBlob);
        return entry.videoBlob;
      }
    }

    return null;
  }

  async setCurrentProject(projectOrId) {
    const rawProject = typeof projectOrId === 'string'
      ? this.getProject(projectOrId)
      : projectOrId;

    if (!rawProject) {
      this.currentProject = null;
      this.undoStack = [];
      this.redoStack = [];
      this.notify();
      return null;
    }

    const hydrated = this.toSerializableProject(rawProject);
    this.undoStack = [];
    this.redoStack = [];

    let mediaLoadError = null;
    const id = hydrated.id;

    // Ensure durable IndexedDB media is loaded into mediaRegistry whenever missing in memory
    let entry = this.mediaRegistry.get(id);
    if ((!entry || !isValidBlob(entry.videoBlob)) && this.database) {
      try {
        const blob = await this.database.getVideoBlob(id);
        if (isValidBlob(blob)) {
          entry = this._setVideoMediaEntry(id, blob);
        } else if (hydrated.hasVideoMedia) {
          mediaLoadError = new Error(
            `Saved video "${hydrated.videoFileName || id}" was not found in browser storage.`
          );
        }
      } catch (err) {
        mediaLoadError = err instanceof Error ? err : new Error('Failed to load video media from IndexedDB.');
      }
    }

    if (hydrated.hasAudioMedia && (!entry || !isValidBlob(entry.audioBlob)) && this.database) {
      try {
        const audioBlob = await this.database.getVideoBlob(`${id}__audio`);
        if (isValidBlob(audioBlob)) {
          entry = this._setAudioMediaEntry(id, audioBlob);
        }
      } catch (audioErr) {
        if (!mediaLoadError) {
          mediaLoadError = audioErr instanceof Error ? audioErr : new Error('Failed to load audio track from IndexedDB.');
        }
      }
    }

    this._attachRuntimeMedia(hydrated);
    if (mediaLoadError) {
      hydrated.mediaLoadError = mediaLoadError.message;
      this._reportError(mediaLoadError);
    }

    this.currentProject = hydrated;
    this.notify();
    return this.currentProject;
  }

  async createProject({ title, aspectRatio, videoFile, duration, language }) {
    const projectId = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const hasVideo = videoFile !== undefined && videoFile !== null;

    if (hasVideo) {
      if (!isValidBlob(videoFile)) {
        throw new Error('Cannot create project: invalid or empty video file.');
      }
      if (!this.database) {
        throw new Error('Local media database (IndexedDB) is unavailable.');
      }
      await this.database.saveVideoBlob(projectId, videoFile);
      this._setVideoMediaEntry(projectId, videoFile);
    }

    const now = new Date().toISOString();
    const newProjectMeta = {
      id: projectId,
      title: title || 'Untitled Caption Project',
      aspectRatio: aspectRatio || '9:16',
      videoFileName: hasVideo ? (videoFile.name || 'uploaded_video.mp4') : null,
      videoFileSize: hasVideo ? videoFile.size : null,
      videoMimeType: hasVideo ? (videoFile.type || null) : null,
      duration: duration || 0,
      language: language || 'telugu',
      hasVideoMedia: hasVideo,
      hasAudioMedia: false,
      createdAt: now,
      updatedAt: now,
      scriptMode: 'original',
      captions: []
    };

    this.projects.unshift(newProjectMeta);
    try {
      this.saveToStorage({ throwOnError: true });
    } catch (err) {
      // Roll back metadata and IndexedDB record so no orphan media remains
      this.projects = this.projects.filter(p => p.id !== projectId);
      this.revokeProjectMedia(projectId);
      if (hasVideo && this.database) {
        try { await this.database.deleteVideoBlob(projectId); } catch (_) {}
      }
      throw err;
    }

    return await this.setCurrentProject(newProjectMeta);
  }

  async replaceProjectMedia(projectId, file, metadata = {}) {
    if (!projectId) {
      throw new Error('No active project selected to replace video.');
    }
    if (!isValidBlob(file)) {
      throw new Error('Invalid or empty media file selected for replacement.');
    }
    if (!this.database) {
      throw new Error('Local media database (IndexedDB) is unavailable.');
    }

    // Wait for durable IndexedDB commit before mutating memory or revoking previous URL
    await this.database.saveVideoBlob(projectId, file);

    this._setVideoMediaEntry(projectId, file);

    const updatedMeta = {
      videoFileName: file.name || metadata.videoFileName || 'replaced_video.mp4',
      videoFileSize: file.size,
      videoMimeType: file.type || metadata.videoMimeType || null,
      hasVideoMedia: true,
      updatedAt: new Date().toISOString()
    };
    if (typeof metadata.duration === 'number' && Number.isFinite(metadata.duration) && metadata.duration > 0) {
      updatedMeta.duration = metadata.duration;
    }

    const idx = this.projects.findIndex(p => p.id === projectId);
    if (idx !== -1) {
      this.projects[idx] = this.toSerializableProject({
        ...this.projects[idx],
        ...updatedMeta
      });
    }

    if (this.currentProject && this.currentProject.id === projectId) {
      Object.assign(this.currentProject, updatedMeta);
      delete this.currentProject.mediaLoadError;
      this._attachRuntimeMedia(this.currentProject);
    }

    this.saveToStorage({ throwOnError: true });
    this.notify();
    return this.currentProject;
  }

  async replaceProjectAudio(projectId, audioFile) {
    if (!projectId) {
      throw new Error('No active project selected to attach audio.');
    }
    if (!isValidBlob(audioFile)) {
      throw new Error('Invalid or empty audio file.');
    }
    if (!this.database) {
      throw new Error('Local media database (IndexedDB) is unavailable.');
    }

    await this.database.saveVideoBlob(`${projectId}__audio`, audioFile);
    this._setAudioMediaEntry(projectId, audioFile);

    const updatedMeta = {
      audioFileName: audioFile.name || 'attached_audio.mp3',
      audioFileSize: audioFile.size,
      audioMimeType: audioFile.type || null,
      hasAudioMedia: true,
      updatedAt: new Date().toISOString()
    };

    const idx = this.projects.findIndex(p => p.id === projectId);
    if (idx !== -1) {
      this.projects[idx] = this.toSerializableProject({
        ...this.projects[idx],
        ...updatedMeta
      });
    }

    if (this.currentProject && this.currentProject.id === projectId) {
      Object.assign(this.currentProject, updatedMeta);
      this._attachRuntimeMedia(this.currentProject);
    }

    this.saveToStorage({ throwOnError: true });
    this.notify();
    return this.currentProject;
  }

  updateCurrentProject(updates, recordUndo = true) {
    if (!this.currentProject) return;

    if (recordUndo) {
      const snapshot = this.toSerializableProject(this.currentProject);
      this.undoStack.push(JSON.stringify(snapshot));
      this.redoStack = [];
      if (this.undoStack.length > 30) this.undoStack.shift();
    }

    const safeUpdates = {};
    if (updates && typeof updates === 'object') {
      for (const [key, val] of Object.entries(updates)) {
        if (NON_SERIALIZABLE_PROJECT_KEYS.has(key)) continue;
        if (typeof Blob !== 'undefined' && val instanceof Blob) continue;
        safeUpdates[key] = val;
      }
    }

    Object.assign(this.currentProject, safeUpdates);
    this.currentProject.updatedAt = new Date().toISOString();
    this._attachRuntimeMedia(this.currentProject);

    const idx = this.projects.findIndex(p => p.id === this.currentProject.id);
    if (idx !== -1) {
      this.projects[idx] = this.toSerializableProject(this.currentProject);
      this.saveToStorage();
    }

    this.notify();
  }

  _restoreHistorySnapshot(snapshotJson) {
    const restoredMeta = this.toSerializableProject(JSON.parse(snapshotJson));
    if (!restoredMeta) return null;

    this._attachRuntimeMedia(restoredMeta);
    this.currentProject = restoredMeta;

    const idx = this.projects.findIndex(p => p.id === restoredMeta.id);
    if (idx !== -1) {
      this.projects[idx] = this.toSerializableProject(restoredMeta);
      this.saveToStorage();
    }

    this.notify();
    return this.currentProject;
  }

  undo() {
    if (this.undoStack.length === 0 || !this.currentProject) return false;
    const currentSnapshot = this.toSerializableProject(this.currentProject);
    this.redoStack.push(JSON.stringify(currentSnapshot));
    this._restoreHistorySnapshot(this.undoStack.pop());
    return true;
  }

  redo() {
    if (this.redoStack.length === 0 || !this.currentProject) return false;
    const currentSnapshot = this.toSerializableProject(this.currentProject);
    this.undoStack.push(JSON.stringify(currentSnapshot));
    this._restoreHistorySnapshot(this.redoStack.pop());
    return true;
  }

  async deleteProject(id) {
    if (!id) return false;

    if (this.database) {
      if (typeof this.database.deleteProjectMedia === 'function') {
        await this.database.deleteProjectMedia(id);
      } else {
        await this.database.deleteVideoBlob(id);
        await this.database.deleteVideoBlob(`${id}__audio`);
      }
    }

    this.revokeProjectMedia(id);
    this.projects = this.projects.filter(p => p.id !== id);
    this.saveToStorage({ throwOnError: true });

    if (this.currentProject && this.currentProject.id === id) {
      this.currentProject = null;
      this.undoStack = [];
      this.redoStack = [];
    }

    this.notify();
    return true;
  }

  subscribe(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  notify() {
    for (const listener of this.listeners) {
      listener(this.currentProject);
    }
  }
}

if (typeof window !== 'undefined') {
  window.appStore = new ProjectStore();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ProjectStore, STORAGE_KEY, NON_SERIALIZABLE_PROJECT_KEYS, isValidBlob };
}
