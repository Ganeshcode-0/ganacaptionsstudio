/**
 * Central Owner Google Drive Storage Adapter (`ganacaptionsstudio@gmail.com`).
 * Stores ALL customers' private project folders inside the owner's Drive:
 *   Gana Captions Studio/
 *     users/{stableCustomerId}/
 *       projects/{projectId}/
 *         project.json
 *         assets/{source, audio, proxies, thumbnails}/
 *         exports/
 *         templates/
 *         fonts/
 *
 * Enforces strict `customerId === authenticatedUser.id` isolation on every operation.
 * Never exposes owner Drive access tokens or makes customer files public.
 */

'use strict';

const crypto = require('crypto');
const { ForbiddenError, NotFoundError, ProviderError, ValidationError } = require('../errors/app-errors');

const ROOT_FOLDER_NAME = 'Gana Captions Studio';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const MANIFEST_SCHEMA_VERSION = '3.0';

const ALLOWED_ASSET_ROLES = new Set(['source', 'audio', 'proxy', 'thumbnail', 'export', 'template', 'font']);
const ALLOWED_MIME_BY_ROLE = {
  source: new Set(['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska']),
  proxy: new Set(['video/mp4', 'video/webm']),
  export: new Set(['video/mp4', 'video/webm', 'video/quicktime']),
  audio: new Set(['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/ogg', 'audio/webm']),
  thumbnail: new Set(['image/jpeg', 'image/png', 'image/webp']),
  template: new Set(['application/json']),
  font: new Set(['font/ttf', 'font/otf', 'font/woff', 'font/woff2', 'application/font-woff', 'application/octet-stream'])
};
const MAX_SINGLE_ASSET_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB

function validateAssetUploadInput({ role, filename, mimeType, sizeBytes }) {
  if (!ALLOWED_ASSET_ROLES.has(role)) {
    throw new ValidationError(`Unsupported asset role "${role}".`);
  }
  const cleanName = String(filename || '').trim();
  if (!cleanName || cleanName.length > 180 || /[\\/\0]|\.\./.test(cleanName)) {
    throw new ValidationError('Invalid asset filename.');
  }
  const normMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const allowedMimes = ALLOWED_MIME_BY_ROLE[role];
  if (!normMime || !allowedMimes || !allowedMimes.has(normMime)) {
    throw new ValidationError(`Unsupported MIME type "${normMime || 'empty'}" for role "${role}".`);
  }
  if (!Number.isInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > MAX_SINGLE_ASSET_BYTES) {
    throw new ValidationError(`Invalid file size ${sizeBytes} bytes (max ${MAX_SINGLE_ASSET_BYTES}).`);
  }
  return { cleanName, normMime };
}

function escapeQuery(val) {
  return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function assertSafeId(val, label) {
  const s = String(val || '').trim();
  if (!s || !/^[a-zA-Z0-9_-]{1,128}$/.test(s)) {
    throw new ValidationError(`Invalid ${label}.`);
  }
  return s;
}

function sanitizeManifestForCloud(manifest, customerId, projectId, previousSeq = 0) {
  const m = manifest && typeof manifest === 'object' ? { ...manifest } : {};
  // Strip any transient runtime objects, blobs, or tokens
  delete m.videoBlob;
  delete m.videoFile;
  delete m.audioBlob;
  delete m.audioFile;
  delete m.videoHandle;
  delete m.objectUrl;
  delete m.accessToken;
  delete m.providerToken;

  const incomingSeq = Number(m.saveSequence || 0);
  const saveSequence = Math.max(previousSeq + 1, incomingSeq);
  const nowIso = new Date().toISOString();

  const normalized = {
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    id: projectId,
    customerId,
    name: String(m.name || m.title || 'Untitled Project').slice(0, 160),
    aspectRatio: m.aspectRatio || m.aspect || '9:16',
    durationSec: Number(m.durationSec || m.duration || 0),
    resolution: m.resolution || null,
    frameRate: m.frameRate || null,
    language: m.language || 'auto',
    scriptFormat: m.scriptFormat || 'tenglish',
    originalTranscript: String(m.originalTranscript || ''),
    teluguCaptions: String(m.teluguCaptions || ''),
    tenglishCaptions: String(m.tenglishCaptions || ''),
    translatedText: String(m.translatedText || ''),
    captions: Array.isArray(m.captions) ? m.captions : [],
    selectedTemplateId: m.selectedTemplateId || m.templateId || null,
    templateConfig: m.templateConfig || null,
    typography: m.typography || null,
    colors: m.colors || null,
    animation: m.animation || null,
    positions: m.positions || null,
    textLayers: Array.isArray(m.textLayers) ? m.textLayers : [],
    tracks: Array.isArray(m.tracks) ? m.tracks : [],
    timeline: m.timeline || null,
    keyframes: m.keyframes || null,
    maskingSettings: m.maskingSettings || null,
    roughCutDecisions: m.roughCutDecisions || null,
    assets: m.assets && typeof m.assets === 'object' ? m.assets : {},
    mediaExpired: Boolean(m.mediaExpired),
    exportRecords: Array.isArray(m.exportRecords) ? m.exportRecords : [],
    archived: Boolean(m.archived),
    saveSequence,
    modifiedTime: nowIso
  };

  normalized.contentHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ ...normalized, modifiedTime: undefined, contentHash: undefined }))
    .digest('hex')
    .slice(0, 24);

  return normalized;
}

class CentralDriveService {
  constructor(options = {}) {
    this.ownerOAuth = options.ownerOAuth;
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.stateStore = options.stateStore || null;
    this.folderCache = new Map();
    this.inFlightFolderOps = new Map();
    this.manifestLocks = new Map();
    this.uploadSessions = new Map(); // Opaque uploadSessionId -> bound session record
    this.activeHashers = new Map(); // uploadSessionId -> { sha256, md5 }
    this.lastSyncAt = null;
  }

  _withManifestLock(key, fn) {
    const prev = this.manifestLocks.get(key) || Promise.resolve();
    const next = prev.then(fn, fn);
    const tail = next.catch(() => {});
    this.manifestLocks.set(key, tail);
    tail.finally(() => {
      if (this.manifestLocks.get(key) === tail) this.manifestLocks.delete(key);
    });
    return next;
  }

  async _persistUploadSession(sess) {
    this.uploadSessions.set(sess.uploadSessionId, sess);
    if (this.stateStore && typeof this.stateStore.mutate === 'function') {
      await this.stateStore.mutate((st) => {
        const nextSessions = { ...(st.uploadSessions || {}) };
        // Retain completed receipts briefly so a lost client response can be retried
        // without uploading the same media again.
        const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
        for (const [id, item] of Object.entries(nextSessions)) {
          if (item?.status === 'completed' && item.finalizedAt && item.finalizedAt < cutoff) delete nextSessions[id];
        }
        nextSessions[sess.uploadSessionId] = sess;
        return { ...st, uploadSessions: nextSessions };
      });
    }
  }

  async finalizeUploadSession(uploadSessionId) {
    let sess = this.uploadSessions.get(uploadSessionId);
    if (!sess && this.stateStore) {
      const st = await this.stateStore.load();
      sess = st?.uploadSessions?.[uploadSessionId] || null;
    }
    if (!sess) return { finalized: false, missing: true };
    if (sess.status !== 'completed') {
      throw new ValidationError('Cannot finalize an upload session before Drive verification completes.');
    }
    sess.finalizedAt = sess.finalizedAt || Date.now();
    await this._persistUploadSession(sess);
    this.activeHashers.delete(uploadSessionId);
    return { finalized: true, uploadSessionId };
  }

  async _computeDriveFileChecksums(fileId) {
    if (!fileId) throw new ValidationError('Drive file ID is required for checksum verification.');
    const res = await this._driveFetch(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`
    );
    const sha256 = crypto.createHash('sha256');
    const md5 = crypto.createHash('md5');
    let sizeBytes = 0;
    if (res.body && typeof res.body[Symbol.asyncIterator] === 'function') {
      for await (const part of res.body) {
        const chunk = Buffer.from(part);
        sizeBytes += chunk.length;
        sha256.update(chunk);
        md5.update(chunk);
      }
    } else {
      const chunk = Buffer.from(await res.arrayBuffer());
      sizeBytes = chunk.length;
      sha256.update(chunk);
      md5.update(chunk);
    }
    return { sha256: sha256.digest('hex'), md5: md5.digest('hex'), sizeBytes };
  }

  async _verifyCompletedUpload(sess, fileMeta, hasher = null, finalChunk = null) {
    const reportedSize = fileMeta?.size === undefined ? null : Number(fileMeta.size);
    let checksums = null;
    const incrementalHashIsComplete = Boolean(
      hasher &&
      Number(hasher.hashedBytes || 0) + Number(finalChunk?.length || 0) === sess.expectedSizeBytes
    );
    if (incrementalHashIsComplete) {
      if (finalChunk?.length) {
        hasher.sha256.update(finalChunk);
        hasher.md5.update(finalChunk);
        hasher.hashedBytes = Number(hasher.hashedBytes || 0) + finalChunk.length;
      }
      checksums = {
        sha256: hasher.sha256.digest('hex'),
        md5: hasher.md5.digest('hex'),
        sizeBytes: sess.expectedSizeBytes
      };
    } else if (sess.expectedChecksum || fileMeta?.md5Checksum) {
      // Hash state lives in process memory. Re-read the completed Drive object after
      // a backend restart; never silently skip full-file checksum verification.
      checksums = await this._computeDriveFileChecksums(fileMeta?.id);
    }

    const actualSize = reportedSize === null ? (checksums?.sizeBytes ?? sess.expectedSizeBytes) : reportedSize;
    if (actualSize !== sess.expectedSizeBytes || (checksums && checksums.sizeBytes !== sess.expectedSizeBytes)) {
      throw new ValidationError(`Uploaded file size mismatch: expected ${sess.expectedSizeBytes}, got ${actualSize}.`);
    }
    if (sess.expectedChecksum) {
      const expected = String(sess.expectedChecksum).toLowerCase();
      const actual = sess.checksumAlgorithm === 'md5' ? checksums?.md5 : checksums?.sha256;
      if (!actual || actual !== expected) {
        throw new ValidationError(`Uploaded file ${sess.checksumAlgorithm === 'md5' ? 'MD5' : 'SHA-256'} checksum verification failed.`);
      }
    }
    if (fileMeta?.md5Checksum && checksums?.md5 &&
        String(fileMeta.md5Checksum).toLowerCase() !== checksums.md5) {
      throw new ValidationError('Drive md5Checksum verification failed against uploaded stream.');
    }
    return checksums || { sha256: null, md5: fileMeta?.md5Checksum || null, sizeBytes: actualSize };
  }

  async _removePersistedUploadSession(uploadSessionId) {
    const sess = this.uploadSessions.get(uploadSessionId);
    if (sess?.status === 'completed') return;
    this.uploadSessions.delete(uploadSessionId);
    this.activeHashers.delete(uploadSessionId);
    if (this.stateStore && typeof this.stateStore.mutate === 'function') {
      await this.stateStore.mutate((st) => {
        const nextSessions = { ...(st.uploadSessions || {}) };
        delete nextSessions[uploadSessionId];
        return { ...st, uploadSessions: nextSessions };
      });
    }
  }

  async _driveFetch(url, init = {}) {
    const token = await this.ownerOAuth.getValidAccessToken();
    const headers = new Headers(init.headers || {});
    headers.set('Authorization', `Bearer ${token}`);
    const res = await this.fetchImpl(url, { ...init, headers });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch (_) {}
      const msg = json?.error?.message || `Google Drive API error (${res.status})`;
      if (res.status === 404) throw new NotFoundError(msg);
      if (res.status === 403) throw new ForbiddenError(msg);
      throw new ProviderError(msg, { provider: 'google-drive', statusCode: res.status >= 500 ? 502 : res.status });
    }
    return res;
  }

  async _driveJson(url, init = {}) {
    const res = await this._driveFetch(url, init);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  async _ensureFolder(name, parentId = null, appProperties = null) {
    const cacheKey = `${parentId || 'root'}::${name}`;
    if (this.folderCache.has(cacheKey)) {
      return this.folderCache.get(cacheKey);
    }
    if (this.inFlightFolderOps.has(cacheKey)) {
      return await this.inFlightFolderOps.get(cacheKey);
    }
    const promise = (async () => {
      const parentClause = parentId ? ` and '${escapeQuery(parentId)}' in parents` : '';
      const q = encodeURIComponent(
        `name = '${escapeQuery(name)}' and mimeType = 'application/vnd.google-apps.folder'${parentClause} and trashed = false`
      );
      const found = await this._driveJson(`${DRIVE_API}/files?q=${q}&fields=files(id,name)&pageSize=5`);
      if (found?.files?.length) {
        const id = found.files[0].id;
        this.folderCache.set(cacheKey, id);
        return id;
      }
      const created = await this._driveJson(`${DRIVE_API}/files?fields=id,name`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          mimeType: 'application/vnd.google-apps.folder',
          ...(parentId ? { parents: [parentId] } : {}),
          ...(appProperties ? { appProperties } : {})
        })
      });
      if (created?.id) this.folderCache.set(cacheKey, created.id);
      return created?.id;
    })().finally(() => {
      this.inFlightFolderOps.delete(cacheKey);
    });
    this.inFlightFolderOps.set(cacheKey, promise);
    return await promise;
  }

  async _findFolderReadOnly(name, parentId = null) {
    const cacheKey = `${parentId || 'root'}::${name}`;
    if (this.folderCache.has(cacheKey)) {
      return this.folderCache.get(cacheKey);
    }
    const parentClause = parentId ? ` and '${escapeQuery(parentId)}' in parents` : '';
    const q = encodeURIComponent(
      `name = '${escapeQuery(name)}' and mimeType = 'application/vnd.google-apps.folder'${parentClause} and trashed = false`
    );
    const found = await this._driveJson(`${DRIVE_API}/files?q=${q}&fields=files(id,name)&pageSize=5`);
    const id = found?.files?.[0]?.id || null;
    if (id) this.folderCache.set(cacheKey, id);
    return id;
  }

  async ensureRootFolder() {
    return await this._ensureFolder(ROOT_FOLDER_NAME, null, { managedBy: 'gana-captions-studio' });
  }

  async ensureCustomerFolder(customerId) {
    const safeCid = assertSafeId(customerId, 'customerId');
    const rootId = await this.ensureRootFolder();
    const usersId = await this._ensureFolder('users', rootId);
    return await this._ensureFolder(safeCid, usersId, { customerId: safeCid });
  }

  async ensureProjectFolders(customerId, projectId) {
    const safeCid = assertSafeId(customerId, 'customerId');
    const safePid = assertSafeId(projectId, 'projectId');
    const userFolderId = await this.ensureCustomerFolder(safeCid);
    const projectsRootId = await this._ensureFolder('projects', userFolderId);
    const projectFolderId = await this._ensureFolder(safePid, projectsRootId, {
      customerId: safeCid,
      projectId: safePid
    });
    const assetsId = await this._ensureFolder('assets', projectFolderId);
    const [sourceId, audioId, proxiesId, thumbnailsId, exportsId, templatesId, fontsId] = await Promise.all([
      this._ensureFolder('source', assetsId),
      this._ensureFolder('audio', assetsId),
      this._ensureFolder('proxies', assetsId),
      this._ensureFolder('thumbnails', assetsId),
      this._ensureFolder('exports', projectFolderId),
      this._ensureFolder('templates', projectFolderId),
      this._ensureFolder('fonts', projectFolderId)
    ]);
    return {
      userFolderId,
      projectsRootId,
      projectFolderId,
      assetsId,
      sourceId,
      audioId,
      proxiesId,
      thumbnailsId,
      exportsId,
      templatesId,
      fontsId
    };
  }

  async listCustomerProjects(customerId) {
    const safeCid = assertSafeId(customerId, 'customerId');
    const rootId = await this._findFolderReadOnly(ROOT_FOLDER_NAME, null);
    if (!rootId) return [];
    const usersId = await this._findFolderReadOnly('users', rootId);
    if (!usersId) return [];
    const userFolderId = await this._findFolderReadOnly(safeCid, usersId);
    if (!userFolderId) return [];
    const projectsRootId = await this._findFolderReadOnly('projects', userFolderId);
    if (!projectsRootId) return [];

    const folders = [];
    let pageToken = null;
    do {
      const q = encodeURIComponent(
        `'${escapeQuery(projectsRootId)}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
      );
      const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const data = await this._driveJson(
        `${DRIVE_API}/files?q=${q}&orderBy=modifiedTime desc&fields=nextPageToken,files(id,name,modifiedTime,appProperties)${pageParam}&pageSize=100`
      );
      if (Array.isArray(data?.files)) folders.push(...data.files);
      pageToken = data?.nextPageToken || null;
    } while (pageToken);

    const results = [];
    for (const f of folders) {
      if (f.appProperties?.customerId && f.appProperties.customerId !== safeCid) {
        continue;
      }
      const manifest = await this._readManifestInFolder(f.id).catch(() => null);
      results.push({
        projectId: f.name,
        driveFolderId: f.id,
        modifiedTime: manifest?.manifest?.modifiedTime || f.modifiedTime,
        name: manifest?.manifest?.name || f.name,
        archived: Boolean(manifest?.manifest?.archived),
        saveSequence: manifest?.manifest?.saveSequence || 0,
        manifestFileId: manifest?.fileId || null
      });
    }
    return results;
  }

  async _readManifestInFolder(projectFolderId) {
    const q = encodeURIComponent(
      `'${escapeQuery(projectFolderId)}' in parents and name = 'project.json' and trashed = false`
    );
    const found = await this._driveJson(`${DRIVE_API}/files?q=${q}&fields=files(id,name,modifiedTime)&pageSize=5`);
    const file = found?.files?.[0];
    if (!file?.id) return null;
    const manifest = await this._driveJson(`${DRIVE_API}/files/${encodeURIComponent(file.id)}?alt=media`);
    return { fileId: file.id, driveModifiedTime: file.modifiedTime, manifest };
  }

  async getOwnedProject(customerId, projectId) {
    const safeCid = assertSafeId(customerId, 'customerId');
    const safePid = assertSafeId(projectId, 'projectId');
    const rootId = await this._findFolderReadOnly(ROOT_FOLDER_NAME, null);
    const usersId = rootId ? await this._findFolderReadOnly('users', rootId) : null;
    const userFolderId = usersId ? await this._findFolderReadOnly(safeCid, usersId) : null;
    const projectsRootId = userFolderId ? await this._findFolderReadOnly('projects', userFolderId) : null;
    const projectFolderId = projectsRootId ? await this._findFolderReadOnly(safePid, projectsRootId) : null;
    if (!projectFolderId) {
      throw new NotFoundError(`Project "${safePid}" not found in Drive.`);
    }
    const loaded = await this._readManifestInFolder(projectFolderId);
    if (!loaded) {
      throw new NotFoundError(`Project "${safePid}" manifest not found in Drive.`);
    }
    if (loaded.manifest?.customerId && loaded.manifest.customerId !== safeCid) {
      throw new ForbiddenError('Customer does not own this project.');
    }
    return {
      projectId: safePid,
      driveFolderId: projectFolderId,
      manifestFileId: loaded.fileId,
      driveModifiedTime: loaded.driveModifiedTime,
      manifest: loaded.manifest
    };
  }

  async saveOwnedProjectManifest(customerId, projectId, rawManifest, options = {}) {
    const safeCid = assertSafeId(customerId, 'customerId');
    const safePid = assertSafeId(projectId, 'projectId');
    return this._withManifestLock(`${safeCid}::${safePid}`, async () => {
      const folders = await this.ensureProjectFolders(safeCid, safePid);
      const existing = await this._readManifestInFolder(folders.projectFolderId);

      if (existing?.manifest?.customerId && existing.manifest.customerId !== safeCid) {
        throw new ForbiddenError('Customer does not own this project.');
      }

      const currentSeq = Number(existing?.manifest?.saveSequence || 0);
      if (options.expectedSequence !== undefined && Number(options.expectedSequence) !== currentSeq) {
        return {
          conflict: true,
          serverSequence: currentSeq,
          serverManifest: existing?.manifest || null,
          manifestFileId: existing?.fileId || null
        };
      }

      const nextManifest = sanitizeManifestForCloud(rawManifest, safeCid, safePid, currentSeq);
      const jsonBody = JSON.stringify(nextManifest, null, 2);
      const appProps = {
        customerId: safeCid,
        projectId: safePid,
        assetRole: 'manifest',
        schemaVersion: MANIFEST_SCHEMA_VERSION,
        saveSequence: String(nextManifest.saveSequence)
      };

      let savedMeta;
      if (existing?.fileId) {
        savedMeta = await this._driveJson(
          `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(existing.fileId)}?uploadType=media&fields=id,name,modifiedTime`,
          {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: jsonBody
          }
        );
        await this._driveJson(`${DRIVE_API}/files/${encodeURIComponent(existing.fileId)}?fields=id,appProperties`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appProperties: appProps })
        }).catch(() => {});
      } else {
        const boundary = `GanaManifest_${Date.now().toString(16)}`;
        const metadata = JSON.stringify({
          name: 'project.json',
          parents: [folders.projectFolderId],
          appProperties: appProps
        });
        const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${jsonBody}\r\n--${boundary}--`;
        savedMeta = await this._driveJson(
          `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,modifiedTime`,
          {
            method: 'POST',
            headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
            body: multipart
          }
        );
      }

      this.lastSyncAt = new Date().toISOString();
      return {
        conflict: false,
        projectId: safePid,
        driveFolderId: folders.projectFolderId,
        manifestFileId: savedMeta?.id || existing?.fileId,
        driveModifiedTime: savedMeta?.modifiedTime || nextManifest.modifiedTime,
        manifest: nextManifest
      };
    });
  }

  _roleFolder(folders, role) {
    const map = {
      source: folders.sourceId,
      audio: folders.audioId,
      proxy: folders.proxiesId,
      thumbnail: folders.thumbnailsId,
      export: folders.exportsId,
      template: folders.templatesId,
      font: folders.fontsId
    };
    return map[role] || folders.sourceId;
  }

  async verifyUploadOwnershipAndValidate({
    customerId,
    projectId,
    role = 'source',
    filename,
    mimeType = 'video/mp4',
    sizeBytes,
    existingFileId = null
  }) {
    const safeCid = assertSafeId(customerId, 'customerId');
    const safePid = assertSafeId(projectId, 'projectId');
    const { cleanName, normMime } = validateAssetUploadInput({ role, filename, mimeType, sizeBytes });

    if (existingFileId) {
      const existingMeta = await this._driveJson(
        `${DRIVE_API}/files/${encodeURIComponent(existingFileId)}?fields=id,appProperties,trashed`
      );
      if (!existingMeta || existingMeta.trashed) {
        throw new NotFoundError('Target Drive file not found.');
      }
      if (existingMeta.appProperties?.customerId !== safeCid || existingMeta.appProperties?.projectId !== safePid) {
        throw new ForbiddenError('Access denied: cannot update another customer or project file.');
      }
    }
    return { safeCid, safePid, cleanName, normMime };
  }

  async initiateResumableAssetUpload({
    customerId,
    projectId,
    uploadSessionId = null,
    assetId = null,
    role = 'source',
    filename,
    mimeType = 'video/mp4',
    sizeBytes,
    expectedChecksum = null,
    checksumAlgorithm = 'sha256',
    existingFileId = null,
    appProperties = {}
  }) {
    const { safeCid, safePid, cleanName, normMime } = await this.verifyUploadOwnershipAndValidate({
      customerId,
      projectId,
      role,
      filename,
      mimeType,
      sizeBytes,
      existingFileId
    });
    const safeAssetId = assetId ? assertSafeId(assetId, 'assetId') : `ast_${crypto.randomUUID()}`;
    const normAlg = String(checksumAlgorithm || 'sha256').toLowerCase() === 'md5' ? 'md5' : 'sha256';

    const folders = await this.ensureProjectFolders(safeCid, safePid);
    const parentId = this._roleFolder(folders, role);

    const meta = {
      name: cleanName,
      appProperties: {
        customerId: safeCid,
        projectId: safePid,
        assetId: safeAssetId,
        assetRole: String(role),
        schemaVersion: MANIFEST_SCHEMA_VERSION,
        ...(expectedChecksum ? { expectedChecksum: String(expectedChecksum).toLowerCase(), checksumAlgorithm: normAlg } : {}),
        ...appProperties
      }
    };

    const url = existingFileId
      ? `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(existingFileId)}?uploadType=resumable&fields=id,name,mimeType,size,md5Checksum,modifiedTime`
      : `${DRIVE_UPLOAD_API}/files?uploadType=resumable&fields=id,name,mimeType,size,md5Checksum,modifiedTime`;

    if (!existingFileId) meta.parents = [parentId];

    const res = await this._driveFetch(url, {
      method: existingFileId ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': normMime,
        'X-Upload-Content-Length': String(sizeBytes)
      },
      body: JSON.stringify(meta)
    });
    const driveSessionUrl = res.headers.get('Location') || res.headers.get('location');
    if (!driveSessionUrl) {
      throw new ProviderError('Google Drive did not return a resumable upload URL.', { provider: 'google-drive' });
    }

    const resolvedSessionId = uploadSessionId || `up_${crypto.randomBytes(18).toString('hex')}`;
    const sessionRecord = {
      uploadSessionId: resolvedSessionId,
      customerId: safeCid,
      projectId: safePid,
      assetId: safeAssetId,
      role,
      filename: cleanName,
      mimeType: normMime,
      expectedSizeBytes: sizeBytes,
      expectedChecksum: expectedChecksum ? String(expectedChecksum).toLowerCase() : null,
      checksumAlgorithm: normAlg,
      driveSessionUrl,
      uploadedBytes: 0,
      status: 'active',
      createdAt: Date.now()
    };
    this.activeHashers.set(resolvedSessionId, {
      sha256: crypto.createHash('sha256'),
      md5: crypto.createHash('md5'),
      hashedBytes: 0
    });
    await this._persistUploadSession(sessionRecord);

    return { uploadSessionId: resolvedSessionId, assetId: safeAssetId, parentId };
  }

  async getUploadSession(customerId, projectId, uploadSessionId) {
    let sess = this.uploadSessions.get(uploadSessionId);
    if (!sess && this.stateStore) {
      const st = await this.stateStore.load();
      sess = st?.uploadSessions?.[uploadSessionId] || null;
      if (sess) this.uploadSessions.set(uploadSessionId, sess);
    }
    if (!sess) {
      throw new NotFoundError('Upload session not found or expired.');
    }
    if (sess.customerId !== customerId || sess.projectId !== projectId) {
      throw new ForbiddenError('Upload session does not belong to this customer/project.');
    }
    return sess;
  }

  async queryUploadSessionStatus(customerId, projectId, uploadSessionId) {
    const sess = await this.getUploadSession(customerId, projectId, uploadSessionId);
    if (sess.status === 'completed' && sess.completedFile) {
      return {
        uploadSessionId: sess.uploadSessionId,
        assetId: sess.assetId,
        uploadedBytes: sess.expectedSizeBytes,
        expectedSizeBytes: sess.expectedSizeBytes,
        status: 'completed',
        completed: true,
        quotaCommitted: Boolean(sess.finalizedAt),
        file: sess.completedFile,
        checksum: sess.verifiedChecksum || null
      };
    }

    const res = await this.fetchImpl(sess.driveSessionUrl, {
      method: 'PUT',
      headers: {
        'Content-Length': '0',
        'Content-Range': `bytes */${sess.expectedSizeBytes}`
      }
    });
    if (res.status === 308) {
      const range = res.headers.get('Range') || res.headers.get('range') || null;
      const match = range && range.match(/^bytes=0-(\d+)$/i);
      sess.uploadedBytes = match ? Number(match[1]) + 1 : 0;
      const hasher = this.activeHashers.get(uploadSessionId);
      // A status poll can reveal bytes accepted after an ambiguous network
      // failure. If the incremental digest didn't observe those bytes, discard it.
      if (hasher && Number(hasher.hashedBytes || 0) !== sess.uploadedBytes) {
        this.activeHashers.delete(uploadSessionId);
      }
      await this._persistUploadSession(sess);
      return {
        uploadSessionId: sess.uploadSessionId,
        assetId: sess.assetId,
        uploadedBytes: sess.uploadedBytes,
        expectedSizeBytes: sess.expectedSizeBytes,
        status: sess.status,
        completed: false
      };
    }
    if (res.ok) {
      const fileMeta = await res.json().catch(() => ({}));
      try {
        const checksums = await this._verifyCompletedUpload(sess, fileMeta, null, null);
        sess.uploadedBytes = sess.expectedSizeBytes;
        sess.status = 'completed';
        sess.completedFile = fileMeta;
        sess.verifiedChecksum = checksums;
        await this._persistUploadSession(sess);
        return {
          uploadSessionId: sess.uploadSessionId,
          assetId: sess.assetId,
          uploadedBytes: sess.expectedSizeBytes,
          expectedSizeBytes: sess.expectedSizeBytes,
          status: 'completed',
          completed: true,
          quotaCommitted: Boolean(sess.finalizedAt),
          file: fileMeta,
          checksum: checksums
        };
      } catch (err) {
        sess.status = 'failed';
        await this._persistUploadSession(sess);
        throw err;
      }
    }
    throw new ProviderError(`Unable to query Drive upload status (${res.status}).`, { provider: 'google-drive' });
  }

  async uploadChunkToOpaqueSession({ customerId, projectId, uploadSessionId, chunkBuffer, contentRange }) {
    const sess = await this.getUploadSession(customerId, projectId, uploadSessionId);
    if (sess.status === 'completed' && sess.completedFile) {
      return {
        completed: true,
        status: 200,
        assetId: sess.assetId,
        checksum: sess.verifiedChecksum || null,
        file: sess.completedFile,
        alreadyCompleted: true
      };
    }
    if (sess.status !== 'active') {
      throw new ValidationError(`Upload session is already ${sess.status}.`);
    }
    let rangeStart = 0;
    let rangeEnd = chunkBuffer.length - 1;
    if (contentRange) {
      const m = String(contentRange).match(/^bytes\s+(\d+)-(\d+)\/(\d+)$/i);
      if (!m) throw new ValidationError('Malformed Content-Range header.');
      rangeStart = Number(m[1]);
      rangeEnd = Number(m[2]);
      const total = Number(m[3]);
      if (total !== sess.expectedSizeBytes || rangeEnd >= sess.expectedSizeBytes || rangeStart > rangeEnd) {
        throw new ValidationError('Content-Range does not match bound upload session size.');
      }
      if (rangeStart !== sess.uploadedBytes) {
        throw new ValidationError(`Unexpected chunk offset: expected ${sess.uploadedBytes}, got ${rangeStart}.`);
      }
      if (rangeEnd - rangeStart + 1 !== chunkBuffer.length) {
        throw new ValidationError(`Chunk body length (${chunkBuffer.length}) does not match Content-Range (${rangeEnd - rangeStart + 1}).`);
      }
    } else if (chunkBuffer.length !== sess.expectedSizeBytes || sess.uploadedBytes !== 0) {
      throw new ValidationError('Content-Range header is required for chunked uploads.');
    }

    let hasher = this.activeHashers.get(uploadSessionId) || null;
    // The digest is valid only when it covers exactly the server-confirmed
    // prefix. If a previous request was ambiguously acknowledged, re-hash the
    // completed Drive object rather than using a stale incremental digest.
    if (hasher && Number(hasher.hashedBytes || 0) !== rangeStart) {
      this.activeHashers.delete(uploadSessionId);
      hasher = null;
    }

    const res = await this.fetchImpl(sess.driveSessionUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': sess.mimeType,
        ...(contentRange ? { 'Content-Range': contentRange } : {})
      },
      body: chunkBuffer
    });
    if (res.status === 308) {
      const range = res.headers.get('Range') || res.headers.get('range') || null;
      const match = range && range.match(/^bytes=0-(\d+)$/i);
      // No Range header means Drive has not confirmed any bytes.
      sess.uploadedBytes = match ? Number(match[1]) + 1 : 0;
      const acceptedFromChunk = Math.max(0, Math.min(chunkBuffer.length, sess.uploadedBytes - rangeStart));
      if (hasher && (sess.uploadedBytes < rangeStart || sess.uploadedBytes > rangeEnd + 1)) {
        // Drive's confirmed offset is inconsistent with this request's range.
        this.activeHashers.delete(uploadSessionId);
      } else if (hasher && acceptedFromChunk > 0) {
        const accepted = chunkBuffer.subarray(0, acceptedFromChunk);
        hasher.sha256.update(accepted);
        hasher.md5.update(accepted);
        hasher.hashedBytes = Number(hasher.hashedBytes || 0) + acceptedFromChunk;
      }
      await this._persistUploadSession(sess);
      return {
        completed: false,
        status: 308,
        range,
        uploadedBytes: sess.uploadedBytes
      };
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new ProviderError(`Drive chunk upload failed (${res.status}): ${text.slice(0, 200)}`, {
        provider: 'google-drive',
        statusCode: res.status >= 500 ? 502 : res.status
      });
    }

    const fileMeta = await res.json();
    try {
      const checksums = await this._verifyCompletedUpload(sess, fileMeta, hasher, chunkBuffer);
      sess.status = 'completed';
      sess.uploadedBytes = sess.expectedSizeBytes;
      sess.completedFile = fileMeta;
      sess.verifiedChecksum = checksums;
      await this._persistUploadSession(sess);
      this.lastSyncAt = new Date().toISOString();
      return {
        completed: true,
        status: res.status,
        assetId: sess.assetId,
        checksum: checksums,
        file: fileMeta
      };
    } catch (err) {
      sess.status = 'failed';
      await this._persistUploadSession(sess);
      throw err;
    }
  }

  async verifyAndStreamOwnedFile(customerId, projectId, fileId, rangeHeader = null) {
    const safeCid = assertSafeId(customerId, 'customerId');
    const safePid = assertSafeId(projectId, 'projectId');
    const meta = await this._driveJson(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,appProperties,trashed`
    );
    if (!meta || meta.trashed) {
      throw new NotFoundError('Drive file not found or trashed.');
    }
    if (meta.appProperties?.customerId !== safeCid || (meta.appProperties?.projectId && meta.appProperties.projectId !== safePid)) {
      throw new ForbiddenError('Access denied: file does not belong to authenticated customer/project.');
    }
    const headers = {};
    if (rangeHeader) headers.Range = rangeHeader;
    const streamRes = await this._driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`, { headers });
    return { meta, streamRes };
  }

  async permanentlyDeleteFile(fileId) {
    await this._driveFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
    return { deleted: true, permanent: true, fileId };
  }

  async deleteOwnedProject(customerId, projectId) {
    const safeCid = assertSafeId(customerId, 'customerId');
    const safePid = assertSafeId(projectId, 'projectId');
    const folders = await this.ensureProjectFolders(safeCid, safePid);

    // Enumerate every tagged media asset before deleting the project folder.
    // The folder DELETE is permanent and recursively deletes descendants; a
    // PATCH {trashed:true} would only move the folder to Trash and must not
    // release the application's storage quota yet.
    let pageToken = null;
    const projectFiles = [];
    do {
      const q = encodeURIComponent(`trashed = false and mimeType != 'application/vnd.google-apps.folder'`);
      const page = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const filesRes = await this._driveJson(
        `${DRIVE_API}/files?q=${q}&fields=nextPageToken,files(id,size,mimeType,appProperties)&pageSize=1000${page}`
      );
      for (const file of (filesRes?.files || [])) {
        const props = file.appProperties || {};
        if (props.customerId !== safeCid || props.projectId !== safePid || props.assetRole === 'manifest') continue;
        projectFiles.push(file);
      }
      pageToken = filesRes?.nextPageToken || null;
    } while (pageToken);

    // Drive API files.delete permanently removes the folder and its descendants.
    // Do not report deletion or decrement quota if this call fails.
    await this.permanentlyDeleteFile(folders.projectFolderId);

    return {
      deleted: true,
      permanent: true,
      projectId: safePid,
      driveFolderId: folders.projectFolderId,
      deletedMediaFiles: projectFiles.map(file => ({
        fileId: file.id,
        bytes: Number(file.size || 0),
        role: file.appProperties?.assetRole || null
      }))
    };
  }

  async getStorageQuota() {
    const about = await this._driveJson(`${DRIVE_API}/about?fields=storageQuota,user`);
    const q = about?.storageQuota || {};
    const limitBytes = Number(q.limit || 0);
    const usageBytes = Number(q.usage || 0);
    const usageInDriveBytes = Number(q.usageInDrive || 0);
    const pctUsed = limitBytes > 0 ? +((usageBytes / limitBytes) * 100).toFixed(2) : 0;
    return {
      ownerEmail: about?.user?.emailAddress || null,
      limitBytes,
      usageBytes,
      usageInDriveBytes,
      availableBytes: limitBytes > 0 ? Math.max(0, limitBytes - usageBytes) : null,
      percentUsed: pctUsed,
      lowSpaceWarning: limitBytes > 0 && pctUsed >= 85,
      sharedAccountNote: 'Shared application-wide owner Drive quota (not per-customer).'
    };
  }
}

module.exports = {
  ROOT_FOLDER_NAME,
  MANIFEST_SCHEMA_VERSION,
  CentralDriveService,
  sanitizeManifestForCloud
};
