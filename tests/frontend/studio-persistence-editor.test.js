const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const jsDir = path.resolve(__dirname, '..', '..', 'js');

function createMockIndexedDB({ failPut = false } = {}) {
  const stores = new Map([
    ['projects', new Map()],
    ['media', new Map()],
    ['audio', new Map()]
  ]);

  const db = {
    objectStoreNames: {
      contains(name) { return stores.has(name); }
    },
    createObjectStore(name) {
      if (!stores.has(name)) stores.set(name, new Map());
    },
    transaction(storeName) {
      const data = stores.get(storeName);
      const tx = {
        error: null,
        oncomplete: null,
        onabort: null,
        onerror: null,
        objectStore() {
          return {
            put(record) {
              queueMicrotask(() => {
                if (failPut) {
                  tx.error = new Error('QuotaExceededError');
                  if (tx.onabort) tx.onabort();
                  return;
                }
                data.set(record.projectId || record.id, record);
                if (tx.oncomplete) tx.oncomplete();
              });
              return {};
            },
            get(key) {
              const req = { result: undefined, onsuccess: null };
              queueMicrotask(() => {
                const record = data.get(key) || null;
                if (req.onsuccess) req.onsuccess({ target: { result: record } });
                if (tx.oncomplete) tx.oncomplete();
              });
              return req;
            },
            getAll() {
              const req = { result: [], onsuccess: null, onerror: null };
              queueMicrotask(() => {
                req.result = Array.from(data.values());
                if (req.onsuccess) req.onsuccess({ target: { result: req.result } });
                if (tx.oncomplete) tx.oncomplete();
              });
              return req;
            },
            delete(key) {
              queueMicrotask(() => {
                data.delete(key);
                if (tx.oncomplete) tx.oncomplete();
              });
              return {};
            }
          };
        }
      };
      return tx;
    }
  };

  return {
    stores,
    indexedDB: {
      open() {
        const req = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
          if (req.onupgradeneeded) req.onupgradeneeded({ target: { result: db } });
          if (req.onsuccess) req.onsuccess({ target: { result: db } });
        });
        return req;
      }
    }
  };
}

function createMockLocalStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  };
}

test('db.js awaits transaction completion, persists video/audio blobs, and rejects invalid/aborted puts', async () => {
  const { indexedDB } = createMockIndexedDB();
  global.indexedDB = indexedDB;
  global.Blob = class MockBlob {
    constructor(size = 12, type = 'video/mp4') { this.size = size; this.type = type; }
  };

  const { LocalDatabase, DB_VERSION } = require(path.join(jsDir, 'db.js'));
  assert.equal(DB_VERSION, 2);

  const db = new LocalDatabase();
  const sampleVideo = new global.Blob(256, 'video/mp4');
  const sampleAudio = new global.Blob(128, 'audio/wav');

  await db.saveVideoBlob('p1', sampleVideo);
  await db.saveAudioBlob('p1', sampleAudio);
  assert.equal(await db.getVideoBlob('p1'), sampleVideo);
  assert.equal(await db.getAudioBlob('p1'), sampleAudio);

  await db.duplicateMediaBlobs('p1', 'p2');
  assert.equal(await db.getVideoBlob('p2'), sampleVideo);
  assert.equal(await db.getAudioBlob('p2'), sampleAudio);

  await assert.rejects(() => db.saveVideoBlob('p1', null), /Invalid projectId or Blob payload/);

  // Transaction abort test
  const failing = createMockIndexedDB({ failPut: true });
  global.indexedDB = failing.indexedDB;
  const failingDb = new LocalDatabase();
  await assert.rejects(() => failingDb.saveVideoBlob('p3', sampleVideo), /QuotaExceededError/);
});

test('store.js strips Blobs from localStorage, hydrates Blobs on load, duplicates safely, and keeps Blobs on undo/redo', async () => {
  const mockDbEnv = createMockIndexedDB();
  global.indexedDB = mockDbEnv.indexedDB;
  global.localStorage = createMockLocalStorage();
  global.Blob = class MockBlob {
    constructor(size = 64, type = 'video/mp4', name = 'clip.mp4') {
      this.size = size;
      this.type = type;
      this.name = name;
    }
  };
  global.URL = {
    createObjectURL(b) { return `blob:mock/${b.name || 'media'}/${b.size}`; },
    revokeObjectURL() {}
  };

  const { LocalDatabase } = require(path.join(jsDir, 'db.js'));
  const { ProjectStore, STORAGE_KEY } = require(path.join(jsDir, 'store.js'));

  const db = new LocalDatabase();
  const store = new ProjectStore({ db });
  const videoBlob = new global.Blob(1024, 'video/mp4', 'telugu-reel.mp4');
  const created = await store.createProject({
    title: 'First Telugu Reel',
    videoFile: videoBlob,
    videoBlob,
    videoSrc: 'blob:mock/telugu-reel.mp4/1024',
    captions: [{ id: 'c1', start: 0, end: 2, text: 'Namaskaram' }]
  });

  // Assert localStorage JSON contains zero Blob fields
  const persisted = JSON.parse(global.localStorage.getItem(STORAGE_KEY));
  assert.equal(persisted[0].videoBlob, undefined);
  assert.equal(persisted[0].videoSrc, null);

  // Persist playhead / selected layer & resume candidate lookup across reload
  store.updateCurrentProject({ lastPlayheadTime: 4.25, lastSelectedItemType: 'caption', lastSelectedItemId: 'c1' }, false);

  // Hydrate into a fresh store instance (simulating reload)
  const storeReloaded = new ProjectStore({ db });
  assert.equal(storeReloaded.getLastActiveProjectId(), created.id);
  const resume = storeReloaded.getResumeCandidate();
  assert.ok(resume && resume.id === created.id && resume.lastPlayheadTime === 4.25);
  const loaded = await storeReloaded.setCurrentProject(created.id);
  assert.equal(loaded.videoBlob, videoBlob);
  assert.equal(loaded.lastPlayheadTime, 4.25);
  assert.match(loaded.videoSrc, /^blob:mock\//);

  // Rename & Duplicate copy blobs too
  storeReloaded.renameProject(created.id, 'Renamed Telugu Reel');
  assert.equal(storeReloaded.getProject(created.id).title, 'Renamed Telugu Reel');

  const copy = await storeReloaded.duplicateProject(created.id);
  assert.equal(copy.title, 'Renamed Telugu Reel (Copy)');
  assert.equal(await db.getVideoBlob(copy.id), videoBlob);

  // Undo & Redo preserve live videoSrc / videoBlob
  storeReloaded.updateCurrentProject({ title: 'After Edit Title' });
  assert.equal(storeReloaded.currentProject.title, 'After Edit Title');
  assert.equal(storeReloaded.undo(), true);
  assert.equal(storeReloaded.currentProject.title, 'Renamed Telugu Reel');
  assert.equal(storeReloaded.currentProject.videoBlob, videoBlob);
  assert.match(storeReloaded.currentProject.videoSrc, /^blob:mock\//);
  assert.equal(storeReloaded.redo(), true);
  assert.equal(storeReloaded.currentProject.title, 'After Edit Title');
  assert.equal(storeReloaded.currentProject.videoBlob, videoBlob);
});

test('transliteration.js preserves Telugu script during rechunkCaptions instead of erasing it', () => {
  const { TransliterationEngine } = require(path.join(jsDir, 'transliteration.js'));
  const engine = new TransliterationEngine();

  const inputCaptions = [
    {
      id: 'cap-1',
      start: 0,
      end: 4,
      text: 'ela unnaru andariki namaskaram',
      textTenglish: 'ela unnaru andariki namaskaram',
      textTelugu: 'ఎలా ఉన్నారు అందరికీ నమస్కారం',
      words: [
        { text: 'ela', textTenglish: 'ela', textTelugu: 'ఎలా', start: 0, end: 1 },
        { text: 'unnaru', textTenglish: 'unnaru', textTelugu: 'ఉన్నారు', start: 1, end: 2 },
        { text: 'andariki', textTenglish: 'andariki', textTelugu: 'అందరికీ', start: 2, end: 3 },
        { text: 'namaskaram', textTenglish: 'namaskaram', textTelugu: 'నమస్కారం', start: 3, end: 4 }
      ]
    }
  ];

  const chunked = engine.rechunkCaptions(inputCaptions, 2);
  assert.equal(chunked.length, 2);
  assert.equal(chunked[0].textTelugu, 'ఎలా ఉన్నారు');
  assert.equal(chunked[1].textTelugu, 'అందరికీ నమస్కారం');
});

test('timeline.js computes normalized real waveform peaks from decoded PCM samples', () => {
  const { computeWaveformPeaksFromSamples } = require(path.join(jsDir, 'timeline.js'));
  const samples = new Float32Array([0, 0.2, -0.5, 0.1, 0, -1.0, 0.4, 0.2]);
  const peaks = computeWaveformPeaksFromSamples(samples, 2);
  assert.equal(peaks.length, 2);
  assert.ok(Math.abs(peaks[0] - 0.5) < 1e-6);
  assert.ok(Math.abs(peaks[1] - 1.0) < 1e-6);
});

test('transcription.js validates media blobs cleanly and parses SRT + provider payloads', async () => {
  const { TranscriptionService } = require(path.join(jsDir, 'transcription.js'));
  const svc = new TranscriptionService();

  await assert.rejects(
    () => svc.transcribeAudio({ audioBlob: null, provider: 'gemini', language: 'auto' }),
    /Invalid or empty media file/
  );

  const srt = [
    '1',
    '00:00:00,000 --> 00:00:01,500',
    'Hello world',
    '',
    '2',
    '00:00:02,000 --> 00:00:03,000',
    'Namaskaram'
  ].join('\n');
  const parsed = svc.parseSubtitleFile(srt);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].text, 'Hello world');
  assert.equal(parsed[1].start, 2);

  const geminiCaps = svc.normalizeGemini({
    segments: [{ text: 'Ela unnaru', start: 0, end: 1.5, words: [{ text: 'Ela', start: 0, end: 0.7 }] }]
  }, 'tenglish');
  assert.equal(geminiCaps.length, 1);
  assert.equal(geminiCaps[0].words.length, 1);

  const elevenCaps = svc.normalizeElevenLabs({
    words: [{ text: 'Hi', type: 'word', start: 0.1, end: 0.5 }, { text: 'there', type: 'word', start: 0.5, end: 1.0 }]
  }, 'english');
  assert.equal(elevenCaps.length, 1);
  assert.match(elevenCaps[0].text, /Hi there/);

  const dgRawCaps = svc.normalizeDeepgram({
    results: {
      utterances: [{
        start: 0.1,
        end: 1.4,
        transcript: 'Hello Deepgram',
        words: [
          { word: 'hello', punctuated_word: 'Hello', start: 0.1, end: 0.6 },
          { word: 'deepgram', punctuated_word: 'Deepgram', start: 0.7, end: 1.3 }
        ]
      }],
      channels: [{ alternatives: [{ transcript: 'Hello Deepgram', words: [] }] }]
    }
  }, 'english');
  assert.equal(dgRawCaps.length, 1);
  assert.equal(dgRawCaps[0].text, 'Hello Deepgram');
  assert.equal(dgRawCaps[0].words.length, 2);

  const dgNormCaps = svc.normalizeDeepgram({
    provider: 'deepgram',
    timing_source: 'asr_word',
    segments: [{
      start: 0.0,
      end: 1.0,
      text: 'Namaskaram bro',
      words: [
        { word: 'Namaskaram', start: 0.0, end: 0.5, timing_source: 'asr_word' },
        { word: 'bro', start: 0.55, end: 0.95, timing_source: 'asr_word' }
      ]
    }]
  }, 'telugu');
  assert.equal(dgNormCaps.length, 1);
  assert.equal(dgNormCaps[0].text, 'Namaskaram bro');
  assert.equal(dgNormCaps[0].words[1].start, 0.55);
});

test('templates.js exposes the exact 6 built-in templates accurately without inflated counts', () => {
  const { TemplateManager } = require(path.join(jsDir, 'templates.js'));
  const tm = new TemplateManager();
  assert.equal(tm.getAllTemplates().length, 6);
  assert.equal(tm.getTemplateById('gana_hormozi_bold').name, 'Hormozi Viral Box');

  const curatedIds = [
    'KINETIC_DUAL_LAYER_REFERENCE_V1',
    'preset_gana_unsaid',
    'preset_desi_bold',
    'preset_liquid_glass',
    'preset_deep_glow',
    'preset_folio',
    'sapphire_script_glow',
    'molten_gold_sparkle',
    'flame_dot_creator',
    'clean_word_drop',
    'asymmetric_3d_editorial',
    'electric_blue_hero',
    'condensed_impact_block',
    'neon_violet_typescript'
  ];
  const browserAll = tm.getStyleBrowserTemplates('All');
  for (const id of curatedIds) {
    const tpl = tm.getTemplateById(id);
    assert.equal(tpl.id, id);
    assert.ok(browserAll.some(item => item.id === id), `Missing style browser preset ${id}`);
  }
  assert.equal(browserAll.length, curatedIds.length);
  assert.equal(tm.getTemplateById('preset_liquid_glass').style.glassBlur, 14);
  assert.equal(tm.getTemplateById('preset_deep_glow').style.glowColor, '#ff4ff0');
  assert.equal(tm.getTemplateById('preset_folio').category, 'Retro');
});

test('export.js reports honest browser MediaRecorder export capabilities and records export history', () => {
  global.localStorage = createMockLocalStorage();
  const {
    getSupportedExportFormats,
    getExportHistory,
    recordExportHistory,
    EXPORT_HISTORY_KEY
  } = require(path.join(jsDir, 'export.js'));

  // Without MediaRecorder global, supported formats array is empty
  const noneSupported = getSupportedExportFormats(null);
  assert.deepEqual(noneSupported, []);

  // With a browser Recorder that supports WebM only (not MP4)
  const webmOnly = getSupportedExportFormats({
    isTypeSupported(mime) { return mime.startsWith('video/webm'); }
  });
  assert.equal(webmOnly.some(f => f.container === 'webm'), true);
  assert.equal(webmOnly.some(f => f.container === 'mp4'), false);

  recordExportHistory({ projectTitle: 'Demo', format: 'webm', resolution: '1080p', durationSec: 12 });
  const history = getExportHistory();
  assert.equal(history.length, 1);
  assert.equal(history[0].projectTitle, 'Demo');
  assert.ok(global.localStorage.getItem(EXPORT_HISTORY_KEY));
});


test('idb-project-store deletes cloud project before atomically cleaning local project media and upload outbox', async () => {
  const {
    LocalProjectIdb,
    CentralDriveSyncClient
  } = require(path.join(jsDir, 'idb-project-store.js'));

  const idb = new LocalProjectIdb({ indexedDB: null });
  await idb.putProject({ id: 'project-delete-1', title: 'Delete me' });
  await idb.putMediaBlobByAssetId(
    'asset-delete-1',
    'project-delete-1',
    'source',
    { size: 5, type: 'video/mp4' }
  );
  await idb.putMediaOutbox({
    assetId: 'asset-delete-1',
    projectId: 'project-delete-1',
    status: 'queued'
  });
  await idb.enqueueOutbox({
    projectId: 'project-delete-1',
    manifest: { id: 'project-delete-1' }
  });

  const calls = [];
  const sync = new CentralDriveSyncClient({
    idb,
    apiBaseUrl: 'https://api.test',
    getToken: () => 'access-token',
    fetchImpl: async (url, init) => {
      calls.push({ url, method: init.method, authorization: init.headers.get('Authorization') });
      return {
        ok: true,
        status: 200,
        async json() { return { success: true, deleted: true }; }
      };
    }
  });

  const deleted = await sync.deleteProject('project-delete-1', { remote: true });
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.remoteDeleted, true);
  assert.deepEqual(calls, [{
    url: 'https://api.test/api/drive/projects/project-delete-1',
    method: 'DELETE',
    authorization: 'Bearer access-token'
  }]);
  assert.equal(await idb.getProject('project-delete-1'), null);
  assert.equal(await idb.getMediaBlobByAssetId('asset-delete-1'), null);
  assert.equal((await idb.listMediaOutbox()).length, 0);
  assert.equal((await idb.listOutbox()).length, 0);
});

test('idb-project-store local-only project deletion never calls the cloud API', async () => {
  const { LocalProjectIdb, CentralDriveSyncClient } = require(path.join(jsDir, 'idb-project-store.js'));
  const idb = new LocalProjectIdb({ indexedDB: null });
  await idb.putProject({ id: 'local-delete-1', title: 'Local only' });
  await idb.putMediaBlobByAssetId('asset-local-1', 'local-delete-1', 'source', { size: 2 });
  let fetchCalls = 0;
  const sync = new CentralDriveSyncClient({
    idb,
    apiBaseUrl: 'https://api.test',
    getToken: () => 'access-token',
    fetchImpl: async () => { fetchCalls += 1; throw new Error('Cloud should not be called.'); }
  });

  const deleted = await sync.deleteProject('local-delete-1', { remote: false });
  assert.equal(deleted.remoteDeleted, false);
  assert.equal(fetchCalls, 0);
  assert.equal(await idb.getProject('local-delete-1'), null);
  assert.equal(await idb.getMediaBlobByAssetId('asset-local-1'), null);
});



test('Central Drive resumed upload attaches the confirmed asset file ID and flushes the project manifest', async () => {
  const { CentralDriveSyncClient } = require(path.join(jsDir, 'idb-project-store.js'));
  const localProject = {
    id: 'resume-project-1',
    name: 'Resume Project',
    assets: { source: { assetId: 'old-asset', fileId: 'old-drive-file' } }
  };
  const deletedAssetIds = [];
  const idb = {
    async getProject(projectId) {
      assert.equal(projectId, 'resume-project-1');
      return localProject;
    },
    async deleteMediaBlobByAssetId(assetId) {
      deletedAssetIds.push(assetId);
      return { deleted: true, assetId };
    }
  };
  const sync = new CentralDriveSyncClient({ idb, getToken: () => 'token', isOnlineFn: () => true });
  let savedProject = null;
  let flushedProjectId = null;
  sync.saveEditLocallyAndQueue = async (project) => {
    savedProject = JSON.parse(JSON.stringify(project));
    return { localSaved: true, queued: true };
  };
  sync.flushProject = async (projectId) => {
    flushedProjectId = projectId;
    return { flushed: true };
  };

  const result = await sync._persistCompletedAssetMetadata({
    projectId: 'resume-project-1',
    assetId: 'new-asset',
    role: 'source',
    filename: 'replacement.mp4',
    totalBytes: 900,
    expiresAt: '2027-01-01T00:00:00.000Z'
  }, {
    file: { id: 'new-drive-file', name: 'replacement.mp4', size: 900 }
  });

  assert.equal(result.updated, true);
  assert.equal(savedProject.assets.source.assetId, 'new-asset');
  assert.equal(savedProject.assets.source.fileId, 'new-drive-file');
  assert.equal(savedProject.assets.source.status, 'active');
  assert.equal(savedProject.sourceVideoDriveId, 'new-drive-file');
  assert.equal(flushedProjectId, 'resume-project-1');
  assert.deepEqual(deletedAssetIds, ['old-asset'], 'old local blob is removed only after manifest sync succeeds');
});


test('LocalProjectIdb deleteMediaBlobByAssetId removes the stored blob and queued upload entry together', async () => {
  const { LocalProjectIdb } = require(path.join(jsDir, 'idb-project-store.js'));
  const idb = new LocalProjectIdb({ indexedDB: null });
  await idb.putMediaBlobByAssetId('old-source-asset', 'replace-project', 'source', { size: 10, type: 'video/mp4' });
  await idb.putMediaOutbox({
    assetId: 'old-source-asset',
    projectId: 'replace-project',
    status: 'retry_pending'
  });

  const removed = await idb.deleteMediaBlobByAssetId('old-source-asset');
  assert.equal(removed.deleted, true);
  assert.equal(await idb.getMediaBlobByAssetId('old-source-asset'), null);
  assert.equal((await idb.listMediaOutbox()).some(item => item.assetId === 'old-source-asset'), false);
});

