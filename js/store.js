/**
 * Gana Captions Studio - Store & State Management
 * Separates metadata (localStorage) cleanly from live media Blobs (IndexedDB)
 * so undo/redo, reloads, renames, duplicates, and deletion never lose or leak Blobs.
 */

const STORAGE_KEY = 'gana_caption_studio_projects';

function stripMediaFields(project) {
  if (!project) return null;
  const copy = { ...project };
  delete copy.videoFile;
  delete copy.videoBlob;
  delete copy.audioFile;
  delete copy.audioBlob;
  copy.videoSrc = null;
  copy.audioSrc = null;
  return JSON.parse(JSON.stringify(copy));
}

class ProjectStore {
  constructor(options = {}) {
    this.db = options.db || (typeof window !== 'undefined' ? window.localDatabase : null);
    this.storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    this.currentProject = null;
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.projects = [];
    this.loadFromStorage();
  }

  loadFromStorage() {
    try {
      const data = this.storage ? this.storage.getItem(STORAGE_KEY) : null;
      this.projects = data ? JSON.parse(data) : [];
    } catch (e) {
      console.warn('Could not read from localStorage', e);
      this.projects = [];
    }
  }

  saveToStorage() {
    if (!this.storage) return;
    const sanitized = this.projects.map(stripMediaFields);
    this.storage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
  }

  getAllProjects() {
    return this.projects;
  }

  getProject(id) {
    return this.projects.find(p => p.id === id);
  }

  async setCurrentProject(projectOrId) {
    const project = typeof projectOrId === 'string' ? this.getProject(projectOrId) : projectOrId;
    if (!project) return null;
    const meta = stripMediaFields(project);
    meta.videoFile = project.videoFile || project.videoBlob || null;
    meta.videoBlob = meta.videoFile;
    meta.videoSrc = project.videoSrc || null;
    meta.audioFile = project.audioFile || project.audioBlob || null;
    meta.audioBlob = meta.audioFile;
    meta.audioSrc = project.audioSrc || null;

    if (!meta.videoSrc && !meta.videoBlob && this.db && typeof this.db.getVideoBlob === 'function') {
      try {
        const blob = await this.db.getVideoBlob(meta.id);
        if (blob) {
          meta.videoFile = blob;
          meta.videoBlob = blob;
          if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            meta.videoSrc = URL.createObjectURL(blob);
          }
        }
      } catch (err) {
        console.warn('Error hydrating video blob from IndexedDB:', err);
      }
    }

    if (!meta.audioSrc && !meta.audioBlob && this.db && typeof this.db.getAudioBlob === 'function') {
      try {
        const aud = await this.db.getAudioBlob(meta.id);
        if (aud) {
          meta.audioFile = aud;
          meta.audioBlob = aud;
          if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            meta.audioSrc = URL.createObjectURL(aud);
          }
        }
      } catch (_) {}
    }

    this.currentProject = meta;
    this.undoStack = [];
    this.redoStack = [];
    this.notify();
    return this.currentProject;
  }

  async createProject({ title, aspectRatio, videoFile, videoSrc, duration, language, captions }) {
    const projectId = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    if (videoFile && this.db && typeof this.db.saveVideoBlob === 'function') {
      await this.db.saveVideoBlob(projectId, videoFile);
    }

    const newProject = {
      id: projectId,
      title: title || 'Untitled Caption Project',
      aspectRatio: aspectRatio || '9:16',
      videoFile: videoFile || null,
      videoBlob: videoFile || null,
      videoSrc: videoSrc || null,
      videoFileName: videoFile ? videoFile.name : null,
      videoFileSize: videoFile ? videoFile.size : null,
      duration: duration || 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      scriptMode: language || 'original',
      cloudSyncStatus: 'local_draft',
      captions: Array.isArray(captions) ? captions : []
    };

    this.projects.unshift(stripMediaFields(newProject));
    this.saveToStorage();
    await this.setCurrentProject(newProject);
    return this.currentProject;
  }

  async replaceProjectMedia(videoFile, videoSrc, duration) {
    if (!this.currentProject || !videoFile) return null;
    if (this.db && typeof this.db.saveVideoBlob === 'function') {
      await this.db.saveVideoBlob(this.currentProject.id, videoFile);
    }
    this.updateCurrentProject({
      videoFile,
      videoBlob: videoFile,
      videoSrc,
      videoFileName: videoFile.name || 'video.mp4',
      videoFileSize: videoFile.size || 0,
      ...(Number.isFinite(duration) && duration > 0 ? { duration } : {})
    }, false);
    return this.currentProject;
  }

  renameProject(id, newTitle) {
    const cleanTitle = String(newTitle || '').trim() || 'Untitled Caption Project';
    const target = this.projects.find(p => p.id === id);
    if (!target) return null;
    target.title = cleanTitle;
    target.updatedAt = new Date().toISOString();
    if (this.currentProject && this.currentProject.id === id) {
      this.currentProject.title = cleanTitle;
      this.currentProject.updatedAt = target.updatedAt;
    }
    this.saveToStorage();
    this.notify();
    return target;
  }

  async duplicateProject(id) {
    const source = this.getProject(id);
    if (!source) return null;
    const newId = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    if (this.db && typeof this.db.duplicateMediaBlobs === 'function') {
      await this.db.duplicateMediaBlobs(id, newId);
    }
    const copy = stripMediaFields(source);
    copy.id = newId;
    copy.cloudId = null;
    copy.cloudSyncStatus = 'local_draft';
    copy.title = `${source.title || 'Project'} (Copy)`;
    copy.createdAt = new Date().toISOString();
    copy.updatedAt = copy.createdAt;
    this.projects.unshift(copy);
    this.saveToStorage();
    this.notify();
    return copy;
  }

  updateCurrentProject(updates, recordUndo = true) {
    if (!this.currentProject) return;

    if (recordUndo) {
      this.undoStack.push(JSON.stringify(stripMediaFields(this.currentProject)));
      this.redoStack = [];
      if (this.undoStack.length > 30) this.undoStack.shift();
    }

    Object.assign(this.currentProject, updates);
    this.currentProject.updatedAt = new Date().toISOString();

    const idx = this.projects.findIndex(p => p.id === this.currentProject.id);
    if (idx !== -1) {
      this.projects[idx] = stripMediaFields(this.currentProject);
      this.saveToStorage();
    }

    this.notify();
  }

  undo() {
    if (this.undoStack.length === 0 || !this.currentProject) return false;
    const liveMedia = {
      videoFile: this.currentProject.videoFile,
      videoBlob: this.currentProject.videoBlob,
      videoSrc: this.currentProject.videoSrc,
      audioFile: this.currentProject.audioFile,
      audioBlob: this.currentProject.audioBlob,
      audioSrc: this.currentProject.audioSrc
    };
    this.redoStack.push(JSON.stringify(stripMediaFields(this.currentProject)));
    const prevState = JSON.parse(this.undoStack.pop());
    this.currentProject = { ...prevState, ...liveMedia };
    const idx = this.projects.findIndex(p => p.id === this.currentProject.id);
    if (idx !== -1) {
      this.projects[idx] = stripMediaFields(this.currentProject);
      this.saveToStorage();
    }
    this.notify();
    return true;
  }

  redo() {
    if (this.redoStack.length === 0 || !this.currentProject) return false;
    const liveMedia = {
      videoFile: this.currentProject.videoFile,
      videoBlob: this.currentProject.videoBlob,
      videoSrc: this.currentProject.videoSrc,
      audioFile: this.currentProject.audioFile,
      audioBlob: this.currentProject.audioBlob,
      audioSrc: this.currentProject.audioSrc
    };
    this.undoStack.push(JSON.stringify(stripMediaFields(this.currentProject)));
    const nextState = JSON.parse(this.redoStack.pop());
    this.currentProject = { ...nextState, ...liveMedia };
    const idx = this.projects.findIndex(p => p.id === this.currentProject.id);
    if (idx !== -1) {
      this.projects[idx] = stripMediaFields(this.currentProject);
      this.saveToStorage();
    }
    this.notify();
    return true;
  }

  async deleteProject(id) {
    if (this.db && typeof this.db.deleteVideoBlob === 'function') {
      await this.db.deleteVideoBlob(id);
    }
    if (this.db && typeof this.db.deleteAudioBlob === 'function') {
      await this.db.deleteAudioBlob(id);
    }

    this.projects = this.projects.filter(p => p.id !== id);
    this.saveToStorage();

    if (this.currentProject && this.currentProject.id === id) {
      this.currentProject = null;
    }

    this.notify();
  }

  subscribe(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  notify() {
    this.listeners.forEach(cb => cb(this.currentProject));
  }
}

if (typeof window !== 'undefined') {
  window.ProjectStore = ProjectStore;
  window.appStore = new ProjectStore();
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ProjectStore, stripMediaFields, STORAGE_KEY };
}
