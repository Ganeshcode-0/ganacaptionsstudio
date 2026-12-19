/**
 * Gana Captions Studio — User-Authorized Google Drive Primary Storage (BYOS)
 * Runs 100% browser-to-Google-Drive using the signed-in user's own OAuth provider_token
 * with narrow `https://www.googleapis.com/auth/drive.file` consent.
 *
 * Structured project folder tree inside the user's personal Google Drive:
 *   Gana Captions Studio/
 *     Projects/
 *       <projectId>/
 *         source_video.mp4
 *         project.json
 *         captions/   (original_transcript.json, telugu_captions.json, tenglish_captions.json, subtitles.srt, subtitles.ass)
 *         audio/      (extracted audio; temp chunks removed after job)
 *         templates/  (selected_template.json, custom templates)
 *         exports/    (final_video.mp4)
 *
 * Zero Gana-owned video buckets or server-stored refresh tokens.
 */

(function initGanaDriveBYOS(globalScope) {
  const DRIVE_FOLDER_NAME = 'Gana Captions Studio';
  const PROJECTS_FOLDER_NAME = 'Projects';
  const DEFAULT_CHUNK_SIZE = 5 * 1024 * 1024; // 5 MiB (multiple of 256 KiB per Google Drive spec)
  const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
  const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

  function escapeDriveQuery(val) {
    return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  }

  function classifyDriveError(status, json, fallbackMsg) {
    const reason = json?.error?.errors?.[0]?.reason || '';
    const message = json?.error?.message || fallbackMsg || `Google Drive API error (${status})`;
    const err = new Error(message);
    err.status = status;
    err.reason = reason;
    if (status === 401) {
      err.code = 'DRIVE_TOKEN_EXPIRED';
      err.userMessage = 'Your Google Drive session expired. Please reconnect your Google account.';
    } else if (status === 403 && (reason === 'storageQuotaExceeded' || /quota/i.test(message))) {
      err.code = 'DRIVE_QUOTA_EXCEEDED';
      err.userMessage = 'Your Google Drive storage is full. Free up space in Google Drive and try again.';
    } else if (status === 403) {
      err.code = 'DRIVE_PERMISSION_DENIED';
      err.userMessage = 'Google Drive permission denied. Re-authorize Gana Captions Studio with Drive access.';
    } else if (status === 404) {
      err.code = 'DRIVE_FILE_NOT_FOUND';
      err.userMessage = 'The requested file or folder was not found in your Google Drive.';
    } else {
      err.code = 'DRIVE_API_ERROR';
      err.userMessage = message;
    }
    return err;
  }

  class GanaDriveBYOS {
    constructor(options = {}) {
      this.authManager = options.authManager || null;
      this.fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalScope) : null);
      this.folderIdCache = null;
      this.pathCache = new Map();
      this.syncState = { status: 'idle', message: '', updatedAt: null };
      this.onSyncChange = typeof options.onSyncChange === 'function' ? options.onSyncChange : null;
    }

    _setSyncState(status, message = '') {
      this.syncState = { status, message, updatedAt: new Date().toISOString() };
      if (this.onSyncChange) {
        try { this.onSyncChange({ ...this.syncState }); } catch (_) {}
      }
      return this.syncState;
    }

    getSyncState() {
      return { ...this.syncState };
    }

    _getAuthManager() {
      return this.authManager || globalScope.ganaAuth || null;
    }

    _getToken() {
      const auth = this._getAuthManager();
      return auth?.getProviderToken?.() || null;
    }

    isAuthorized() {
      return Boolean(this._getToken());
    }

    getStatusSummary() {
      const auth = this._getAuthManager();
      const state = auth?.getState?.() || {};
      if (!state.isAuthenticated) {
        return {
          connected: false,
          code: 'SIGN_IN_REQUIRED',
          message: 'Sign in with Google and allow Drive access to store projects and videos in your own Google Drive.'
        };
      }
      if (!this._getToken()) {
        return {
          connected: false,
          code: 'DRIVE_SCOPE_REQUIRED',
          message: 'Signed in without an active Google Drive token. Click "Authorize Google Drive" to grant drive.file storage access.'
        };
      }
      return {
        connected: true,
        code: 'CONNECTED',
        email: state.user?.email || '',
        message: `Connected to your Google Drive (${state.user?.email || 'Google account'})`
      };
    }

    async _requestRaw(url, init = {}) {
      const token = this._getToken();
      if (!token) {
        const err = new Error('Google Drive authorization is required. Sign in with Google and enable Drive permission.');
        err.code = 'DRIVE_SCOPE_REQUIRED';
        err.status = 401;
        throw err;
      }
      if (!this.fetchImpl) {
        throw new Error('Fetch implementation unavailable for Google Drive.');
      }
      const headers = new Headers(init.headers || {});
      headers.set('Authorization', `Bearer ${token}`);
      return await this.fetchImpl(url, { ...init, headers });
    }

    async _request(url, init = {}) {
      const res = await this._requestRaw(url, init);
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch (_) {}
      if (!res.ok) {
        throw classifyDriveError(res.status, json, text);
      }
      return json;
    }

    async ensureFolder(name, parentId = null) {
      const cacheKey = `${parentId || 'root'}::${name}`;
      if (this.pathCache.has(cacheKey)) {
        return this.pathCache.get(cacheKey);
      }
      const parentClause = parentId ? ` and '${escapeDriveQuery(parentId)}' in parents` : '';
      const q = encodeURIComponent(
        `name = '${escapeDriveQuery(name)}' and mimeType = 'application/vnd.google-apps.folder'${parentClause} and trashed = false`
      );
      const existing = await this._request(
        `${DRIVE_API_BASE}/files?q=${q}&fields=files(id,name)&pageSize=5`
      );
      if (Array.isArray(existing?.files) && existing.files.length > 0) {
        const id = existing.files[0].id;
        this.pathCache.set(cacheKey, id);
        return id;
      }
      const body = {
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {})
      };
      const created = await this._request(`${DRIVE_API_BASE}/files?fields=id,name`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const id = created?.id || null;
      if (id) this.pathCache.set(cacheKey, id);
      return id;
    }

    async ensureAppFolder() {
      if (this.folderIdCache) return this.folderIdCache;
      const id = await this.ensureFolder(DRIVE_FOLDER_NAME, null);
      this.folderIdCache = id;
      return id;
    }

    async ensureProjectFolders(projectId) {
      const safeId = String(projectId || '').trim();
      if (!safeId) throw new Error('projectId is required to create project Drive folders.');
      const rootId = await this.ensureAppFolder();
      const projectsId = await this.ensureFolder(PROJECTS_FOLDER_NAME, rootId);
      const projectFolderId = await this.ensureFolder(safeId, projectsId);
      const [captionsId, audioId, templatesId, exportsId] = await Promise.all([
        this.ensureFolder('captions', projectFolderId),
        this.ensureFolder('audio', projectFolderId),
        this.ensureFolder('templates', projectFolderId),
        this.ensureFolder('exports', projectFolderId)
      ]);
      return { rootId, projectsId, projectFolderId, captionsId, audioId, templatesId, exportsId };
    }

    /**
     * Multipart upload for small files (JSON manifests, SRT/ASS, small assets).
     */
    async uploadFile({ name, blob, mimeType = 'application/octet-stream', parentId = null }) {
      if (!blob) throw new Error('No file payload provided to upload to Google Drive.');
      const targetParent = parentId || await this.ensureAppFolder();
      const boundary = `GanaDriveBoundary_${Date.now().toString(16)}`;
      const metadata = JSON.stringify({
        name: name || `gana_export_${Date.now()}`,
        parents: targetParent ? [targetParent] : undefined
      });
      const multipartBlob = new Blob(
        [
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
          `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
          blob,
          `\r\n--${boundary}--`
        ],
        { type: `multipart/related; boundary=${boundary}` }
      );
      return await this._request(
        `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink,modifiedTime`,
        {
          method: 'POST',
          headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
          body: multipartBlob
        }
      );
    }

    /**
     * Resumable upload for large videos (>25 MB supported with chunked Content-Range PUTs).
     * Reports progress via onProgress({ uploadedBytes, totalBytes, percent }).
     */
    async resumableUpload({
      name,
      blob,
      mimeType = 'video/mp4',
      parentId = null,
      chunkSize = DEFAULT_CHUNK_SIZE,
      onProgress = null,
      maxRetries = 2
    }) {
      if (!blob) throw new Error('No media payload provided for resumable upload.');
      const totalBytes = Number(blob.size || 0);
      if (totalBytes <= 0) throw new Error('Cannot upload an empty file to Google Drive.');
      const targetParent = parentId || await this.ensureAppFolder();

      this._setSyncState('uploading', `Preparing upload for ${name || 'media'}…`);

      // Step 1: Initiate resumable upload session
      const initRes = await this._requestRaw(
        `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=id,name,mimeType,size,webViewLink,modifiedTime`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=UTF-8',
            'X-Upload-Content-Type': mimeType,
            'X-Upload-Content-Length': String(totalBytes)
          },
          body: JSON.stringify({
            name: name || `source_video_${Date.now()}.mp4`,
            parents: targetParent ? [targetParent] : undefined
          })
        }
      );

      if (!initRes.ok) {
        const errText = await initRes.text();
        let errJson = null;
        try { errJson = errText ? JSON.parse(errText) : null; } catch (_) {}
        this._setSyncState('failed', errJson?.error?.message || 'Failed to initiate upload.');
        throw classifyDriveError(initRes.status, errJson, errText);
      }

      const uploadUrl = initRes.headers?.get?.('Location') || initRes.headers?.get?.('location');
      if (!uploadUrl) {
        this._setSyncState('failed', 'Google Drive did not return a resumable upload URL.');
        throw new Error('Google Drive did not return a resumable upload Location header.');
      }

      // Step 2: Upload chunks sequentially with retry support
      const effectiveChunkSize = Math.max(256 * 1024, chunkSize);
      let offset = 0;

      while (offset < totalBytes) {
        const end = Math.min(offset + effectiveChunkSize, totalBytes);
        const chunk = blob.slice(offset, end);
        const contentRange = `bytes ${offset}-${end - 1}/${totalBytes}`;

        let attempt = 0;
        let chunkRes = null;
        while (attempt <= maxRetries) {
          attempt += 1;
          try {
            chunkRes = await this.fetchImpl(uploadUrl, {
              method: 'PUT',
              headers: {
                'Content-Type': mimeType,
                'Content-Range': contentRange
              },
              body: chunk
            });
            if (chunkRes.ok || chunkRes.status === 308) {
              break;
            }
            if (chunkRes.status >= 500 && attempt <= maxRetries) {
              continue;
            }
            const errText = await chunkRes.text();
            let errJson = null;
            try { errJson = errText ? JSON.parse(errText) : null; } catch (_) {}
            this._setSyncState('failed', errJson?.error?.message || 'Upload interrupted.');
            throw classifyDriveError(chunkRes.status, errJson, errText);
          } catch (err) {
            if (attempt > maxRetries || err.status) {
              this._setSyncState('failed', err.userMessage || err.message);
              throw err;
            }
          }
        }

        if (chunkRes.status === 200 || chunkRes.status === 201) {
          const fileMeta = await chunkRes.json();
          if (typeof onProgress === 'function') {
            onProgress({ uploadedBytes: totalBytes, totalBytes, percent: 100 });
          }
          this._setSyncState('synced', `Uploaded ${name || 'media'} to Google Drive.`);
          return fileMeta;
        }

        // Handle 308 Resume Incomplete — respect Range header when provided
        const rangeHeader = chunkRes.headers?.get?.('Range') || chunkRes.headers?.get?.('range');
        if (rangeHeader && /bytes=0-(\d+)/i.test(rangeHeader)) {
          offset = parseInt(RegExp.$1, 10) + 1;
        } else {
          offset = end;
        }
        if (typeof onProgress === 'function') {
          onProgress({
            uploadedBytes: offset,
            totalBytes,
            percent: Math.min(99, Math.round((offset / totalBytes) * 100))
          });
        }
      }

      this._setSyncState('failed', 'Resumable upload ended without a final file record.');
      throw new Error('Resumable upload ended without completing on Google Drive.');
    }

    async replaceFile({ fileId, blob, mimeType = 'application/json', name = null }) {
      if (!fileId) throw new Error('fileId is required to replace a Drive file.');
      if (!blob) throw new Error('blob is required to replace a Drive file.');
      const url = `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,mimeType,size,webViewLink,modifiedTime`;
      const updated = await this._request(url, {
        method: 'PATCH',
        headers: { 'Content-Type': mimeType },
        body: blob
      });
      if (name) {
        return await this._request(
          `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,webViewLink,modifiedTime`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
          }
        );
      }
      return updated;
    }

    async deleteFile(fileId, { permanent = false } = {}) {
      if (!fileId) throw new Error('fileId is required to delete a Drive file.');
      if (permanent) {
        const res = await this._requestRaw(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, {
          method: 'DELETE'
        });
        if (!res.ok && res.status !== 204) {
          const text = await res.text();
          let json = null;
          try { json = text ? JSON.parse(text) : null; } catch (_) {}
          throw classifyDriveError(res.status, json, text);
        }
        return { deleted: true, permanent: true, id: fileId };
      }
      return await this._request(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=id,name,trashed`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ trashed: true })
        }
      );
    }

    async getFileBlob(fileId) {
      if (!fileId) throw new Error('fileId is required to download media from Drive.');
      const res = await this._requestRaw(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`);
      if (!res.ok) {
        const text = await res.text();
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch (_) {}
        throw classifyDriveError(res.status, json, text);
      }
      return await res.blob();
    }

    /**
     * Builds the canonical project.json manifest preserving all editable state,
     * word-level timings, scripts, typography, colors, animations, tracks, and exports.
     */
    buildProjectManifest(project, meta = {}) {
      const safe = { ...(project || {}) };
      delete safe.videoFile;
      delete safe.videoBlob;
      delete safe.audioFile;
      delete safe.audioBlob;
      delete safe.videoHandle;

      return {
        schemaVersion: '1.0',
        id: safe.id || meta.projectId || `proj_${Date.now()}`,
        name: safe.name || safe.title || 'Untitled Project',
        originalVideoDriveId: meta.sourceVideoDriveId || safe.sourceVideoDriveId || null,
        originalVideoFilename: safe.filename || safe.videoName || null,
        durationSec: Number(safe.duration || safe.durationSec || 0),
        resolution: safe.resolution || null,
        frameRate: safe.frameRate || safe.fps || null,
        aspectRatio: safe.aspectRatio || '9:16',
        language: safe.language || 'auto',
        scriptFormat: safe.scriptFormat || 'tenglish',
        originalTranscript: safe.originalTranscript || '',
        transliteratedText: safe.transliteratedText || '',
        translatedText: safe.translatedText || '',
        captions: Array.isArray(safe.captions) ? safe.captions : [],
        selectedTemplateId: safe.templateId || safe.selectedTemplateId || null,
        typography: safe.typography || null,
        colors: safe.colors || null,
        animation: safe.animation || null,
        positions: safe.positions || null,
        tracks: Array.isArray(safe.tracks) ? safe.tracks : [],
        textLayers: Array.isArray(safe.textLayers) ? safe.textLayers : [],
        maskingSettings: safe.maskingSettings || null,
        exportRecords: Array.isArray(safe.exportRecords) ? safe.exportRecords : [],
        lastModifiedAt: new Date().toISOString(),
        driveFolders: meta.folders || safe.driveFolders || null
      };
    }

    async saveProjectToDrive(project, options = {}) {
      if (!project) throw new Error('No active project to save to Google Drive.');
      const projectId = project.id || options.projectId || `proj_${Date.now()}`;
      this._setSyncState('saving', 'Saving project manifest to Google Drive…');
      try {
        const folders = options.folders || await this.ensureProjectFolders(projectId);
        let sourceVideoMeta = null;
        if (options.videoBlob) {
          sourceVideoMeta = await this.resumableUpload({
            name: project.filename || 'source_video.mp4',
            blob: options.videoBlob,
            mimeType: options.videoBlob.type || 'video/mp4',
            parentId: folders.projectFolderId,
            onProgress: options.onProgress
          });
        }
        const manifest = this.buildProjectManifest(project, {
          projectId,
          sourceVideoDriveId: sourceVideoMeta?.id || project.sourceVideoDriveId || null,
          folders
        });
        const manifestBlob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
        const manifestMeta = project.manifestDriveId
          ? await this.replaceFile({
              fileId: project.manifestDriveId,
              blob: manifestBlob,
              mimeType: 'application/json',
              name: 'project.json'
            })
          : await this.uploadFile({
              name: 'project.json',
              blob: manifestBlob,
              mimeType: 'application/json',
              parentId: folders.projectFolderId
            });

        this._setSyncState('synced', 'Saved to Google Drive');
        return {
          projectId,
          folders,
          sourceVideo: sourceVideoMeta,
          manifestFile: manifestMeta,
          manifest
        };
      } catch (err) {
        this._setSyncState('failed', err.userMessage || err.message);
        throw err;
      }
    }

    async saveProjectBackup(project) {
      if (!project) throw new Error('No active project to save to Google Drive.');
      const manifest = this.buildProjectManifest(project);
      const safeTitle = String(project.title || project.name || 'gana_project').replace(/[^a-zA-Z0-9_-]/g, '_');
      const payload = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
      return await this.uploadFile({
        name: `${safeTitle}.gana.json`,
        blob: payload,
        mimeType: 'application/json'
      });
    }

    async listAppFiles() {
      const folderId = await this.ensureAppFolder();
      const query = folderId
        ? `'${escapeDriveQuery(folderId)}' in parents and trashed = false`
        : `name contains '.gana.json' and trashed = false`;
      const data = await this._request(
        `${DRIVE_API_BASE}/files?q=${encodeURIComponent(query)}&orderBy=modifiedTime desc&fields=files(id,name,mimeType,size,modifiedTime,webViewLink)&pageSize=50`
      );
      return Array.isArray(data?.files) ? data.files : [];
    }

    async listProjects() {
      const rootId = await this.ensureAppFolder();
      const projectsId = await this.ensureFolder(PROJECTS_FOLDER_NAME, rootId);
      const query = `'${escapeDriveQuery(projectsId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
      const data = await this._request(
        `${DRIVE_API_BASE}/files?q=${encodeURIComponent(query)}&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime)&pageSize=50`
      );
      return Array.isArray(data?.files) ? data.files : [];
    }

    async downloadProjectJson(fileId) {
      if (!fileId) throw new Error('Missing Drive file ID.');
      return await this._request(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`);
    }

    async openProjectFromDrive(projectFolderId, { includeVideoBlob = false } = {}) {
      if (!projectFolderId) throw new Error('projectFolderId is required.');
      const q = encodeURIComponent(
        `'${escapeDriveQuery(projectFolderId)}' in parents and name = 'project.json' and trashed = false`
      );
      const list = await this._request(`${DRIVE_API_BASE}/files?q=${q}&fields=files(id,name,modifiedTime)&pageSize=5`);
      const manifestFile = list?.files?.[0];
      if (!manifestFile?.id) {
        const err = new Error('project.json manifest not found in the Drive project folder.');
        err.code = 'DRIVE_MANIFEST_MISSING';
        throw err;
      }
      const manifest = await this.downloadProjectJson(manifestFile.id);
      let videoObjectUrl = null;
      if (includeVideoBlob && manifest?.originalVideoDriveId) {
        const videoBlob = await this.getFileBlob(manifest.originalVideoDriveId);
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          videoObjectUrl = URL.createObjectURL(videoBlob);
        }
      }
      return {
        manifestFileId: manifestFile.id,
        manifest,
        videoObjectUrl
      };
    }
  }

  globalScope.GanaDriveBYOS = GanaDriveBYOS;
  if (typeof window !== 'undefined' && !globalScope.ganaDriveBYOS) {
    globalScope.ganaDriveBYOS = new GanaDriveBYOS();
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GanaDriveBYOS, DRIVE_FOLDER_NAME, PROJECTS_FOLDER_NAME, DEFAULT_CHUNK_SIZE };
  }
})(typeof window !== 'undefined' ? window : globalThis);
