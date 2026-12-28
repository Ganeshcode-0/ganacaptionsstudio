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

test('canonical template catalogue migrates saved captions without changing transcript or timings', () => {
  const engine = require(path.join(jsDir, 'canonical-template-engine.js'));
  const templates = require(path.join(jsDir, 'five-templates.js'));
  const fs = require('node:fs');
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'assets/templates/gana-template-catalog.v3.json'), 'utf8'));
  assert.deepEqual(catalog.map(item => item.id), engine.STARTING_TEMPLATES_16.map(item => item.id));

  const project = {
    id: 'persisted-template-project',
    captions: [{
      id: 'cue-1',
      text: 'Hello ప్రపంచం',
      start: 0.08,
      end: 0.9,
      startMs: 80,
      endMs: 900,
      words: [
        { text: 'Hello', startMs: 80, endMs: 420, timing_source: 'asr_word' },
        { text: 'ప్రపంచం', startMs: 450, endMs: 900, timing_source: 'manual' }
      ],
      templateId: 'ac_blockbuster'
    }]
  };
  const before = JSON.parse(JSON.stringify(project.captions[0]));
  const result = templates.migrateProject(project);
  assert.equal(result.changed, true);
  assert.equal(project.captions[0].tplId, 'ac_blockbuster');
  assert.equal(project.captions[0].text, before.text);
  assert.equal(project.captions[0].startMs, before.startMs);
  assert.equal(project.captions[0].endMs, before.endMs);
  assert.deepEqual(project.captions[0].words, before.words);
  assert.equal(project.ganaTemplateSystemVersion, 3);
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
