/**
 * Gana Captions Studio - Store & State Management
 * Separates metadata (localStorage) cleanly from live media Blobs (IndexedDB)
 * so undo/redo, reloads, renames, duplicates, and deletion never lose or leak Blobs.
 */

const STORAGE_KEY = 'gana_caption_studio_projects';
const ACTIVE_PROJECT_KEY = 'gana_active_project_id_v1';

const DEFAULT_CAPTION_TRACKS = Object.freeze([
  { id: 'V1', kind: 'video', name: 'V1 Video', visible: true, locked: false, muted: false },
  { id: 'A1', kind: 'audio', name: 'A1 Audio', visible: true, locked: false, muted: false },
  { id: 'C1', kind: 'caption', name: 'C1 Captions', visible: true, locked: false },
  { id: 'T1', kind: 'text', name: 'T1 Text 1', visible: true, locked: false },
  { id: 'T2', kind: 'text', name: 'T2 Text 2', visible: true, locked: false }
]);

function normalizeTextLayerItem(layer, index = 0) {
  const start = Math.max(0, Number(layer?.start) || 0);
  const end = Math.max(start + 0.25, Number(layer?.end) || (start + 2.5));
  return {
    id: layer?.id || `txt_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`,
    type: 'text',
    presetKind: layer?.presetKind || 'text',
    trackId: layer?.trackId || 'T1',
    zOrder: Number.isFinite(Number(layer?.zOrder)) ? Number(layer.zOrder) : (10 + index),
    text: layer?.text !== undefined ? String(layer.text) : 'Text Overlay',
    start: Number(start.toFixed(2)),
    end: Number(end.toFixed(2)),
    x: layer?.x !== undefined ? Number(layer.x) : 50,
    y: layer?.y !== undefined ? Number(layer.y) : 30,
    widthPct: Number(layer?.widthPct) || 70,
    scale: Number(layer?.scale) || 1.0,
    rotation: Number(layer?.rotation) || 0,
    opacity: layer?.opacity !== undefined ? Number(layer.opacity) : 1.0,
    behindPerson: Boolean(layer?.behindPerson),
    fontFamily: layer?.fontFamily || "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
    fontSize: Number(layer?.fontSize) || 36,
    fontWeight: String(layer?.fontWeight || '800'),
    fontStyle: layer?.fontStyle || 'normal',
    textAlign: layer?.textAlign || 'center',
    letterSpacing: layer?.letterSpacing || '0em',
    lineHeight: Number(layer?.lineHeight) || 1.2,
    textTransform: layer?.textTransform || 'none',
    color: layer?.color || '#ffffff',
    hasOutline: layer?.hasOutline !== undefined ? Boolean(layer.hasOutline) : (Number(layer?.strokeWidth) > 0),
    strokeColor: layer?.strokeColor || '#000000',
    strokeWidth: layer?.strokeWidth !== undefined ? Number(layer.strokeWidth) : 2,
    hasShadow: layer?.hasShadow !== undefined ? Boolean(layer.hasShadow) : (Number(layer?.shadowBlur) > 0),
    shadowColor: layer?.shadowColor || 'rgba(0,0,0,0.8)',
    shadowBlur: layer?.shadowBlur !== undefined ? Number(layer.shadowBlur) : 8,
    shadowX: Number(layer?.shadowX) || 0,
    shadowY: layer?.shadowY !== undefined ? Number(layer.shadowY) : 2,
    hasBubble: Boolean(layer?.hasBubble),
    bubbleColor: layer?.bubbleColor || 'rgba(0,0,0,0.72)',
    bubbleOpacity: layer?.bubbleOpacity !== undefined ? Number(layer.bubbleOpacity) : 0.85,
    bubbleRadius: Number(layer?.bubbleRadius) || 10,
    bubblePadX: Number(layer?.bubblePadX) || 14,
    bubblePadY: Number(layer?.bubblePadY) || 8,
    animation: layer?.animation || 'none',
    exitAnimation: layer?.exitAnimation || 'none',
    animationSpeed: Number(layer?.animationSpeed) || 1.0,
    ...(layer?.templateId ? { templateId: String(layer.templateId) } : {}),
    ...(layer?.presetVersion ? { presetVersion: String(layer.presetVersion) } : {}),
    ...(layer?.kineticRole ? { kineticRole: String(layer.kineticRole) } : {}),
    ...(layer?.kickerText ? { kickerText: String(layer.kickerText) } : {}),
    ...(layer?.semanticCategory ? { semanticCategory: String(layer.semanticCategory) } : {}),
    ...(layer?.sourceTranscriptText ? { sourceTranscriptText: String(layer.sourceTranscriptText) } : {}),
    ...(layer?.styleLocked !== undefined ? { styleLocked: Boolean(layer.styleLocked) } : {}),
    ...(layer?.needsReview !== undefined ? { needsReview: Boolean(layer.needsReview) } : {}),
    ...(layer?.hasMotionStreak !== undefined ? { hasMotionStreak: Boolean(layer.hasMotionStreak) } : {}),
    ...(Array.isArray(layer?.words) ? { words: layer.words } : {})
  };
}

function normalizeProjectMultiTrack(project) {
  if (!project) return project;
  if (!Array.isArray(project.captions)) {
    project.captions = [];
  } else {
    project.captions.forEach((c) => {
      if (c && !c.trackId) c.trackId = 'C1';
    });
  }
  if (!Array.isArray(project.textLayers)) {
    project.textLayers = [];
  } else {
    for (let i = 0; i < project.textLayers.length; i++) {
      const t = project.textLayers[i];
      if (!t || !t.id || !t.trackId || t.type !== 'text') {
        project.textLayers[i] = normalizeTextLayerItem(t, i);
      }
    }
  }

  const trackMap = new Map();
  const baseTracks = Array.isArray(project.captionTracks) && project.captionTracks.length > 0
    ? project.captionTracks
    : DEFAULT_CAPTION_TRACKS.map(t => ({ ...t }));
  baseTracks.forEach(tr => {
    if (tr && tr.id) trackMap.set(tr.id, { visible: true, locked: false, muted: false, ...tr });
  });
  for (const def of DEFAULT_CAPTION_TRACKS) {
    if (!trackMap.has(def.id)) trackMap.set(def.id, { ...def });
  }
  for (const cap of project.captions) {
    if (cap.trackId && !trackMap.has(cap.trackId)) {
      trackMap.set(cap.trackId, { id: cap.trackId, kind: 'caption', name: `${cap.trackId} Captions`, visible: true, locked: false });
    }
  }
  for (const txt of project.textLayers) {
    if (txt.trackId && !trackMap.has(txt.trackId)) {
      trackMap.set(txt.trackId, { id: txt.trackId, kind: 'text', name: `${txt.trackId} Text`, visible: true, locked: false });
    }
  }

  // Keep consistent desktop track stack: V1 -> A1 -> C* -> T*
  const kindOrder = { video: 0, audio: 1, caption: 2, text: 3 };
  project.captionTracks = Array.from(trackMap.values()).sort((a, b) => {
    const ka = kindOrder[a.kind] ?? 9;
    const kb = kindOrder[b.kind] ?? 9;
    if (ka !== kb) return ka - kb;
    return a.id.localeCompare(b.id, undefined, { numeric: true });
  });
  return project;
}

function stripMediaFields(project) {
  if (!project) return null;
  const copy = { ...project };
  delete copy.videoFile;
  delete copy.videoBlob;
  delete copy.videoHandle;
  delete copy.pendingFileHandle;
  delete copy.needsHandlePermission;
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

  getLastActiveProjectId() {
    try {
      return this.storage ? this.storage.getItem(ACTIVE_PROJECT_KEY) : null;
    } catch (_) {
      return null;
    }
  }

  setLastActiveProjectId(id) {
    try {
      if (!this.storage) return;
      if (id) this.storage.setItem(ACTIVE_PROJECT_KEY, id);
      else this.storage.removeItem(ACTIVE_PROJECT_KEY);
    } catch (_) {}
  }

  getResumeCandidate() {
    if (!Array.isArray(this.projects) || this.projects.length === 0) return null;
    const preferredId = this.getLastActiveProjectId();
    const isRealDraft = (p) => p && (
      (p.id !== 'proj_demo_creator' && p.id !== 'proj_starter_blank') ||
      Number(p.lastPlayheadTime || 0) > 0 ||
      Boolean(p.videoFileName) ||
      (p.captions && p.captions.length > 0 && p.updatedAt !== p.createdAt)
    );
    let candidate = preferredId ? this.projects.find(p => p.id === preferredId) : null;
    if (!candidate || candidate.id === 'proj_demo_creator' || candidate.id === 'proj_starter_blank') {
      const nonDemo = this.projects.find(p => p && p.id !== 'proj_demo_creator' && p.id !== 'proj_starter_blank');
      if (nonDemo) candidate = nonDemo;
    }
    if (!isRealDraft(candidate)) return null;
    return candidate;
  }

  async setCurrentProject(projectOrId) {
    const project = typeof projectOrId === 'string' ? this.getProject(projectOrId) : projectOrId;
    if (!project) return null;
    const meta = stripMediaFields(project);
    meta.videoFile = project.videoFile || project.videoBlob || null;
    meta.videoBlob = meta.videoFile;
    meta.videoSrc = project.videoSrc || null;
    meta.videoHandle = project.videoHandle || null;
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

    // Hydrate zero-copy FileSystemFileHandle when present
    if (!meta.videoSrc && this.db && typeof this.db.getVideoHandle === 'function') {
      try {
        const handle = meta.videoHandle || await this.db.getVideoHandle(meta.id);
        if (handle) {
          meta.pendingFileHandle = handle;
          const perm = typeof handle.queryPermission === 'function'
            ? await handle.queryPermission({ mode: 'read' })
            : 'granted';
          if (perm === 'granted' && typeof handle.getFile === 'function') {
            const file = await handle.getFile();
            meta.videoFile = file;
            meta.videoBlob = file;
            meta.videoHandle = handle;
            meta.needsHandlePermission = false;
            if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
              meta.videoSrc = URL.createObjectURL(file);
            }
          } else {
            meta.needsHandlePermission = true;
          }
        }
      } catch (handleErr) {
        console.warn('Could not re-link disk handle cleanly:', handleErr);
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

    this.currentProject = normalizeProjectMultiTrack(meta);
    this.setLastActiveProjectId(this.currentProject.id);
    this.undoStack = [];
    this.redoStack = [];
    this.notify();
    return this.currentProject;
  }

  async createProject({ title, aspectRatio, videoFile, videoSrc, videoHandle, duration, language, captions, textLayers, captionTracks, activeStylePresetId, personMaskEnabled, scriptMode }) {
    const projectId = `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    if (videoHandle && this.db && typeof this.db.saveVideoHandle === 'function') {
      await this.db.saveVideoHandle(projectId, videoHandle);
    } else if (videoFile && this.db && typeof this.db.saveVideoBlob === 'function') {
      await this.db.saveVideoBlob(projectId, videoFile);
    }

    const newProject = normalizeProjectMultiTrack({
      id: projectId,
      title: title || 'Untitled Caption Project',
      aspectRatio: aspectRatio || '9:16',
      videoFile: videoFile || null,
      videoBlob: videoFile || null,
      videoHandle: videoHandle || null,
      videoSrc: videoSrc || null,
      videoFileName: videoFile ? videoFile.name : null,
      videoFileSize: videoFile ? videoFile.size : null,
      storageSource: videoHandle ? 'local-handle' : (videoFile ? 'indexeddb' : 'virtual'),
      duration: duration || 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lastPlayheadTime: 0,
      scriptMode: scriptMode || language || 'original',
      activeStylePresetId: activeStylePresetId || 'clean_default',
      personMaskEnabled: Boolean(personMaskEnabled),
      cloudSyncStatus: 'local_draft',
      captions: Array.isArray(captions) ? captions : [],
      textLayers: Array.isArray(textLayers) ? textLayers : [],
      captionTracks: Array.isArray(captionTracks) ? captionTracks : DEFAULT_CAPTION_TRACKS.map(t => ({ ...t }))
    });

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
    if (this.db && typeof this.db.deleteVideoHandle === 'function') {
      await this.db.deleteVideoHandle(id);
    }
    if (this.db && typeof this.db.deleteAudioBlob === 'function') {
      await this.db.deleteAudioBlob(id);
    }

    this.projects = this.projects.filter(p => p.id !== id);
    this.saveToStorage();
    if (this.getLastActiveProjectId() === id) {
      this.setLastActiveProjectId(this.projects[0]?.id || null);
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
    this.listeners.forEach(cb => cb(this.currentProject));
  }
}

if (typeof window !== 'undefined') {
  window.ProjectStore = ProjectStore;
  window.appStore = new ProjectStore();
  window.normalizeProjectMultiTrack = normalizeProjectMultiTrack;
  window.normalizeTextLayerItem = normalizeTextLayerItem;
  window.DEFAULT_CAPTION_TRACKS = DEFAULT_CAPTION_TRACKS;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    ProjectStore,
    stripMediaFields,
    normalizeProjectMultiTrack,
    normalizeTextLayerItem,
    DEFAULT_CAPTION_TRACKS,
    STORAGE_KEY
  };
}
