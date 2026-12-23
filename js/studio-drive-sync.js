/**
 * Gana Captions Studio — Studio V2 Google Drive Workflow Controller
 * Handles automatic project folder setup, debounced autosave with monotonic
 * race-condition protection, saved-project management (list/open/rename/archive/delete),
 * and full manifest serialization/restoration across browser refreshes.
 */

(function initStudioDriveSync(globalScope) {
  const MANIFEST_VERSION = '2.0';

  function buildFullManifest(project, meta = {}) {
    const p = project || {};
    const captions = Array.isArray(p.captions) ? p.captions.map((c) => ({ ...c })) : [];
    return {
      manifestVersion: MANIFEST_VERSION,
      schemaVersion: MANIFEST_VERSION,
      id: p.id || meta.projectId || `proj_${Date.now()}`,
      name: p.name || p.title || 'Untitled Project',
      originalVideoDriveId: meta.sourceVideoDriveId || p.sourceVideoDriveId || null,
      manifestDriveId: meta.manifestDriveId || p.manifestDriveId || null,
      driveFolderId: meta.driveFolderId || p.driveFolderId || null,
      filename: p.filename || p.videoName || null,
      durationSec: Number(p.durationSec || p.duration || 0),
      resolution: p.resolution || null,
      frameRate: p.frameRate || p.fps || null,
      aspectRatio: p.aspect || p.aspectRatio || '9:16',
      originalWidth: Number(p.originalWidth) || null,
      originalHeight: Number(p.originalHeight) || null,
      canvasWidth: Number(p.canvasWidth) || null,
      canvasHeight: Number(p.canvasHeight) || null,
      audioInfo: p.audioInfo || null,
      language: p.language || 'auto',
      scriptFormat: p.scriptFormat || 'tenglish',
      originalTranscript: p.originalTranscript || '',
      teluguCaptions: p.teluguCaptions || '',
      tenglishCaptions: p.tenglishCaptions || '',
      translatedText: p.translatedText || '',
      captions,
      selectedTemplateId: p.templateId || p.selectedTemplateId || null,
      typography: p.typography || null,
      colors: p.colors || null,
      animation: p.animation || null,
      positions: p.positions || null,
      tracks: Array.isArray(p.tracks) ? p.tracks : [],
      timelineTracks: Array.isArray(p.timelineTracks) ? p.timelineTracks : [],
      textLayers: Array.isArray(p.textLayers) ? p.textLayers : [],
      maskingSettings: p.maskingSettings || null,
      exportRecords: Array.isArray(p.exportRecords) ? p.exportRecords : [],
      archived: Boolean(p.archived),
      syncStatus: meta.syncStatus || p.syncStatus || 'local',
      lastSavedAt: new Date().toISOString()
    };
  }

  /**
   * Migrates older v1/legacy manifests cleanly into the Studio V2 project shape.
   */
  function applyManifestToProject(manifest, extra = {}) {
    const m = manifest || {};
    const captions = Array.isArray(m.captions) ? m.captions : [];
    const durationSec = Number(m.durationSec || m.duration || 10);
    return {
      id: m.id || `proj_${Date.now()}`,
      name: m.name || m.title || 'Untitled Project',
      aspect: m.aspectRatio || m.aspect || '9:16',
      originalWidth: Number(m.originalWidth) || null,
      originalHeight: Number(m.originalHeight) || null,
      canvasWidth: Number(m.canvasWidth) || Number(m.originalWidth) || null,
      canvasHeight: Number(m.canvasHeight) || Number(m.originalHeight) || null,
      durationSec,
      durationLabel: extra.durationLabel || `${Math.floor(durationSec / 60)}:${String(Math.floor(durationSec % 60)).padStart(2, '0')}`,
      sizeLabel: extra.sizeLabel || 'Saved',
      filename: m.filename || m.originalVideoFilename || null,
      resolution: m.resolution || null,
      frameRate: m.frameRate || null,
      language: m.language || 'auto',
      scriptFormat: m.scriptFormat || 'tenglish',
      originalTranscript: m.originalTranscript || '',
      teluguCaptions: m.teluguCaptions || '',
      tenglishCaptions: m.tenglishCaptions || '',
      translatedText: m.translatedText || '',
      captions,
      templateId: m.selectedTemplateId || m.templateId || null,
      typography: m.typography || null,
      colors: m.colors || null,
      animation: m.animation || null,
      positions: m.positions || null,
      tracks: Array.isArray(m.tracks) ? m.tracks : [],
      timelineTracks: Array.isArray(m.timelineTracks) ? m.timelineTracks : [],
      textLayers: Array.isArray(m.textLayers) ? m.textLayers : [],
      maskingSettings: m.maskingSettings || null,
      exportRecords: Array.isArray(m.exportRecords) ? m.exportRecords : [],
      archived: Boolean(m.archived),
      driveFolderId: extra.driveFolderId || m.driveFolderId || null,
      manifestDriveId: extra.manifestFileId || m.manifestDriveId || null,
      sourceVideoDriveId: m.originalVideoDriveId || m.sourceVideoDriveId || null,
      syncStatus: 'synced',
      lastSavedAt: m.lastSavedAt || m.lastModifiedAt || new Date().toISOString(),
      manifestVersion: m.manifestVersion || m.schemaVersion || '1.0',
      restoredFromDrive: true
    };
  }

  class StudioDriveSyncController {
    constructor(options = {}) {
      this.drive = options.drive || globalScope.ganaDriveBYOS || null;
      this.debounceMs = Number(options.debounceMs || 1500);
      this.onStatusChange = typeof options.onStatusChange === 'function' ? options.onStatusChange : null;
      this.timers = new Map();
      this.latestSeqByProject = new Map();
      this.inFlightFolders = new Map();
      this.status = { state: 'idle', message: '', projectId: null, updatedAt: null };
    }

    _emit(state, message, projectId = null) {
      this.status = { state, message, projectId, updatedAt: new Date().toISOString() };
      if (this.onStatusChange) {
        try { this.onStatusChange({ ...this.status }); } catch (_) {}
      }
      return this.status;
    }

    getStatus() {
      return { ...this.status };
    }

    isReady() {
      return Boolean(this.drive && this.drive.isAuthorized && this.drive.isAuthorized());
    }

    async _ensureFoldersOnce(projectId) {
      if (this.inFlightFolders.has(projectId)) {
        return await this.inFlightFolders.get(projectId);
      }
      const promise = this.drive.ensureProjectFolders(projectId).finally(() => {
        this.inFlightFolders.delete(projectId);
      });
      this.inFlightFolders.set(projectId, promise);
      return await promise;
    }

    async createAndSyncProject(project, { videoBlob = null, onProgress = null } = {}) {
      if (!this.isReady()) {
        this._emit('failed', 'Sign in with Google & grant Drive access to sync.', project?.id);
        throw new Error('Google Drive is not connected.');
      }
      const projectId = project.id || `proj_${Date.now()}`;
      project.id = projectId;

      this._emit('uploading', 'Creating Drive project folder…', projectId);
      try {
        const folders = project.driveFolderId
          ? { projectFolderId: project.driveFolderId }
          : await this._ensureFoldersOnce(projectId);

        let sourceVideoMeta = null;
        if (videoBlob && !project.sourceVideoDriveId) {
          this._emit('uploading', 'Uploading source video to Google Drive…', projectId);
          sourceVideoMeta = await this.drive.resumableUpload({
            name: project.filename || 'source_video.mp4',
            blob: videoBlob,
            mimeType: videoBlob.type || 'video/mp4',
            parentId: folders.projectFolderId,
            onProgress
          });
          project.sourceVideoDriveId = sourceVideoMeta.id;
        }

        const res = await this.saveNow(project, { folders });
        return { ...res, sourceVideo: sourceVideoMeta };
      } catch (err) {
        project.syncStatus = 'failed';
        this._emit('failed', err?.userMessage || err?.message || 'Drive upload failed.', projectId);
        throw err;
      }
    }

    async saveNow(project, options = {}) {
      if (!project?.id) throw new Error('Project ID is required to save.');
      if (!this.isReady()) {
        project.syncStatus = 'failed';
        this._emit('failed', 'Google Drive not connected.', project.id);
        throw new Error('Google Drive is not connected.');
      }

      const seq = (this.latestSeqByProject.get(project.id) || 0) + 1;
      this.latestSeqByProject.set(project.id, seq);

      this._emit('saving', 'Saving to Google Drive…', project.id);
      try {
        const folders = options.folders || (project.driveFolderId ? { projectFolderId: project.driveFolderId } : await this._ensureFoldersOnce(project.id));
        const manifest = buildFullManifest(project, {
          projectId: project.id,
          driveFolderId: folders.projectFolderId,
          sourceVideoDriveId: project.sourceVideoDriveId,
          manifestDriveId: project.manifestDriveId,
          syncStatus: 'synced'
        });

        const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
        const fileMeta = project.manifestDriveId
          ? await this.drive.replaceFile({
              fileId: project.manifestDriveId,
              blob,
              mimeType: 'application/json',
              name: 'project.json'
            })
          : await this.drive.uploadFile({
              name: 'project.json',
              blob,
              mimeType: 'application/json',
              parentId: folders.projectFolderId
            });

        // Race guard: only commit state/badge if this is still the latest save
        if (this.latestSeqByProject.get(project.id) !== seq) {
          return { stale: true, seq, fileMeta };
        }

        project.driveFolderId = folders.projectFolderId;
        project.manifestDriveId = fileMeta?.id || project.manifestDriveId;
        project.syncStatus = 'synced';
        project.lastSavedAt = manifest.lastSavedAt;
        this._emit('synced', 'Saved to Google Drive', project.id);
        return { stale: false, seq, fileMeta, manifest };
      } catch (err) {
        if (this.latestSeqByProject.get(project.id) === seq) {
          project.syncStatus = 'failed';
          const state = err?.code === 'DRIVE_TOKEN_EXPIRED' ? 'reconnecting' : 'failed';
          this._emit(state, err?.userMessage || err?.message || 'Drive sync failed.', project.id);
        }
        throw err;
      }
    }

    scheduleAutosave(project, delayMs = this.debounceMs) {
      if (!project?.id || !this.isReady()) return false;
      const existing = this.timers.get(project.id);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        this.timers.delete(project.id);
        this.saveNow(project).catch(() => {});
      }, delayMs);
      this.timers.set(project.id, timer);
      return true;
    }

    cancelAutosave(projectId) {
      const existing = this.timers.get(projectId);
      if (existing) {
        clearTimeout(existing);
        this.timers.delete(projectId);
      }
    }

    async listSavedProjects() {
      if (!this.isReady()) return [];
      return await this.drive.listProjects();
    }

    async reopenProject(projectFolderId, { includeVideoBlob = true } = {}) {
      if (!this.isReady()) throw new Error('Google Drive is not connected.');
      this._emit('saving', 'Opening project from Google Drive…');
      const opened = await this.drive.openProjectFromDrive(projectFolderId, { includeVideoBlob });
      const project = applyManifestToProject(opened.manifest, {
        driveFolderId: projectFolderId,
        manifestFileId: opened.manifestFileId
      });
      this._emit('synced', 'Opened from Google Drive', project.id);
      return { project, videoObjectUrl: opened.videoObjectUrl || null };
    }

    async renameProject(project, newName) {
      const trimmed = String(newName || '').trim();
      if (!trimmed) throw new Error('Project name cannot be empty.');
      project.name = trimmed;
      return await this.saveNow(project);
    }

    async archiveProject(project) {
      project.archived = true;
      return await this.saveNow(project);
    }

    async deleteProject(project) {
      if (!this.isReady()) throw new Error('Google Drive is not connected.');
      const targetId = project?.driveFolderId || project?.manifestDriveId;
      if (!targetId) throw new Error('No Google Drive ID found for this project.');
      this.cancelAutosave(project.id);
      return await this.drive.deleteFile(targetId, { permanent: false });
    }
  }

  globalScope.StudioDriveSync = {
    MANIFEST_VERSION,
    buildFullManifest,
    applyManifestToProject,
    StudioDriveSyncController
  };
  if (typeof window !== 'undefined' && !globalScope.ganaStudioDriveSync) {
    globalScope.ganaStudioDriveSync = new StudioDriveSyncController();
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      MANIFEST_VERSION,
      buildFullManifest,
      applyManifestToProject,
      StudioDriveSyncController
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
