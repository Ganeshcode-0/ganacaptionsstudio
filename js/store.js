/**
 * Gana Caption Studio - Store & State Management
 * Handles real user project state, metadata persistence in LocalStorage,
 * media binary persistence via IndexedDB, and Undo/Redo history.
 */

const STORAGE_KEY = 'gana_caption_studio_projects';

class ProjectStore {
  constructor() {
    this.currentProject = null;
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.projects = [];
    this.loadFromStorage();
  }

  loadFromStorage() {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      this.projects = data ? JSON.parse(data) : [];
    } catch (e) {
      console.warn('Could not read from localStorage', e);
      this.projects = [];
    }
  }

  saveToStorage() {
    try {
      // Don't store large blob URLs or media in localStorage
      const sanitized = this.projects.map(p => ({
        ...p,
        videoSrc: null // Blob URLs expire across sessions, media is stored in IndexedDB
      }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized));
    } catch (e) {
      console.warn('Could not save to localStorage', e);
    }
  }

  getAllProjects() {
    return this.projects;
  }

  getProject(id) {
    return this.projects.find(p => p.id === id);
  }

  async setCurrentProject(project) {
    this.currentProject = JSON.parse(JSON.stringify(project));
    this.undoStack = [];
    this.redoStack = [];

    // If project has no active videoSrc in memory, attempt to retrieve blob from IndexedDB
    if (!this.currentProject.videoSrc && window.localDatabase) {
      try {
        const blob = await window.localDatabase.getVideoBlob(this.currentProject.id);
        if (blob) {
          this.currentProject.videoSrc = URL.createObjectURL(blob);
          this.currentProject.videoFile = blob;
          this.currentProject.videoBlob = blob;
        }
      } catch (err) {
        console.warn('Error loading video blob from IndexedDB:', err);
      }
    }

    this.notify();
  }

  async createProject({ title, aspectRatio, videoFile, videoSrc, duration, language }) {
    const projectId = 'proj_' + Date.now();

    // If a real video file was uploaded, save it in IndexedDB
    if (videoFile && window.localDatabase) {
      try {
        await window.localDatabase.saveVideoBlob(projectId, videoFile);
      } catch (e) {
        console.warn('Could not save video blob to IndexedDB:', e);
      }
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
      scriptMode: 'original',
      captions: [] // Starts empty for real user editing
    };

    this.projects.unshift(newProject);
    this.saveToStorage();
    await this.setCurrentProject(newProject);
    return newProject;
  }

  updateCurrentProject(updates, recordUndo = true) {
    if (!this.currentProject) return;

    if (recordUndo) {
      this.undoStack.push(JSON.stringify(this.currentProject));
      this.redoStack = []; // Clear redo on new action
      if (this.undoStack.length > 30) this.undoStack.shift();
    }

    Object.assign(this.currentProject, updates);
    this.currentProject.updatedAt = new Date().toISOString();

    // Update in projects list
    const idx = this.projects.findIndex(p => p.id === this.currentProject.id);
    if (idx !== -1) {
      this.projects[idx] = JSON.parse(JSON.stringify(this.currentProject));
      this.saveToStorage();
    }

    this.notify();
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    const currentState = JSON.stringify(this.currentProject);
    this.redoStack.push(currentState);
    const prevState = JSON.parse(this.undoStack.pop());
    this.currentProject = prevState;
    this.saveToStorage();
    this.notify();
    return true;
  }

  redo() {
    if (this.redoStack.length === 0) return false;
    const currentState = JSON.stringify(this.currentProject);
    this.undoStack.push(currentState);
    const nextState = JSON.parse(this.redoStack.pop());
    this.currentProject = nextState;
    this.saveToStorage();
    this.notify();
    return true;
  }

  async deleteProject(id) {
    this.projects = this.projects.filter(p => p.id !== id);
    this.saveToStorage();

    if (window.localDatabase) {
      try {
        await window.localDatabase.deleteVideoBlob(id);
      } catch (e) {
        console.warn('Failed to delete media blob:', e);
      }
    }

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
    for (const listener of this.listeners) {
      listener(this.currentProject);
    }
  }
}

window.appStore = new ProjectStore();
