'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { LocalDatabase } = require('../js/db.js');
const { ProjectStore, STORAGE_KEY } = require('../js/store.js');
const { TranscriptionService } = require('../js/transcription.js');

function createMockStorage({ throwOnSetItem = null } = {}) {
  const map = new Map();
  let errorToThrow = throwOnSetItem;
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      if (errorToThrow) throw errorToThrow;
      map.set(key, String(value));
    },
    setError(err) {
      errorToThrow = err;
    },
    dump(key) {
      return map.get(key);
    }
  };
}

function createMockUrlApi() {
  let seq = 0;
  const created = [];
  const revoked = [];
  return {
    created,
    revoked,
    createObjectURL(blob) {
      seq += 1;
      const url = `blob:http://localhost:3000/mock-${seq}-${blob.size}`;
      created.push(url);
      return url;
    },
    revokeObjectURL(url) {
      revoked.push(url);
    }
  };
}

/**
 * Lightweight deterministic IndexedDB mock supporting transaction completion vs request success,
 * plus injectable abort/quota failures for regression testing.
 */
function createMockIdbFactory() {
  const mediaRecords = new Map();
  const projectsRecords = new Map();
  let abortOnNextPut = null;
  let quotaErrorOnNextPut = false;
  let errorOnNextGet = null;
  let errorOnNextDelete = null;

  function makeStore(backingMap, txState) {
    return {
      put(record) {
        const key = record.projectId || record.id;
        const req = { error: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
          if (quotaErrorOnNextPut) {
            quotaErrorOnNextPut = false;
            const err = Object.assign(new Error('Quota exceeded'), { name: 'QuotaExceededError' });
            req.error = err;
            txState.error = err;
            if (req.onerror) req.onerror({ target: req });
            if (txState.onabort) txState.onabort({ target: txState });
            return;
          }

          if (req.onsuccess) req.onsuccess({ target: req });

          queueMicrotask(() => {
            if (abortOnNextPut) {
              const err = abortOnNextPut;
              abortOnNextPut = null;
              txState.error = err;
              if (txState.onabort) txState.onabort({ target: txState });
              return;
            }
            backingMap.set(key, record);
            txState.pending -= 1;
            if (txState.pending === 0 && txState.oncomplete) txState.oncomplete();
          });
        });
        return req;
      },
      get(key) {
        const req = { result: undefined, error: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
          if (errorOnNextGet) {
            const err = errorOnNextGet;
            errorOnNextGet = null;
            req.error = err;
            txState.error = err;
            if (req.onerror) req.onerror({ target: req });
            if (txState.onerror) txState.onerror({ target: txState });
            return;
          }
          req.result = backingMap.get(key);
          if (req.onsuccess) req.onsuccess({ target: req });
          queueMicrotask(() => {
            txState.pending -= 1;
            if (txState.pending === 0 && txState.oncomplete) txState.oncomplete();
          });
        });
        return req;
      },
      delete(key) {
        const req = { error: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
          if (errorOnNextDelete) {
            const err = errorOnNextDelete;
            errorOnNextDelete = null;
            req.error = err;
            txState.error = err;
            if (req.onerror) req.onerror({ target: req });
            if (txState.onerror) txState.onerror({ target: txState });
            return;
          }
          backingMap.delete(key);
          if (req.onsuccess) req.onsuccess({ target: req });
          queueMicrotask(() => {
            txState.pending -= 1;
            if (txState.pending === 0 && txState.oncomplete) txState.oncomplete();
          });
        });
        return req;
      }
    };
  }

  const factory = {
    mediaRecords,
    setAbortAfterReqSuccess(err) {
      abortOnNextPut = err;
    },
    setQuotaErrorOnNextPut() {
      quotaErrorOnNextPut = true;
    },
    setErrorOnNextGet(err) {
      errorOnNextGet = err;
    },
    setErrorOnNextDelete(err) {
      errorOnNextDelete = err;
    },
    open() {
      const openReq = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
      const names = new Set(['projects', 'media']);
      const db = {
        objectStoreNames: { contains: (n) => names.has(n) },
        createObjectStore: (n) => names.add(n),
        close() {},
        onversionchange: null,
        onclose: null,
        transaction(storeName) {
          const backing = storeName === 'media' ? mediaRecords : projectsRecords;
          const txState = {
            error: null,
            pending: 0,
            oncomplete: null,
            onabort: null,
            onerror: null,
            objectStore() {
              const store = makeStore(backing, txState);
              return {
                put(r) { txState.pending += 1; return store.put(r); },
                get(k) { txState.pending += 1; return store.get(k); },
                delete(k) { txState.pending += 1; return store.delete(k); }
              };
            }
          };
          return txState;
        }
      };
      queueMicrotask(() => {
        openReq.result = db;
        if (openReq.onupgradeneeded) openReq.onupgradeneeded({ target: openReq });
        if (openReq.onsuccess) openReq.onsuccess({ target: openReq });
      });
      return openReq;
    }
  };

  return factory;
}

test('LocalDatabase waits for tx.oncomplete and rejects when transaction aborts after req.onsuccess', async () => {
  const idbFactory = createMockIdbFactory();
  const db = new LocalDatabase(idbFactory);
  const blob = new Blob(['fake-video-bytes'], { type: 'video/mp4' });

  idbFactory.setAbortAfterReqSuccess(Object.assign(new Error('Disk commit failed'), { name: 'QuotaExceededError' }));

  await assert.rejects(
    () => db.saveVideoBlob('proj_1', blob),
    (err) => err instanceof Error && err.name === 'QuotaExceededError'
  );
  assert.equal(idbFactory.mediaRecords.has('proj_1'), false);
});

test('LocalDatabase rejects invalid projectId or non-Blob payloads', async () => {
  const db = new LocalDatabase(createMockIdbFactory());
  await assert.rejects(() => db.saveVideoBlob('', new Blob(['a'])), /projectId/i);
  await assert.rejects(() => db.saveVideoBlob('proj_x', {}), /File or Blob/i);
  await assert.rejects(() => db.saveVideoBlob('proj_x', new Blob([])), /File or Blob/i);
});

test('ProjectStore create, reload hydration, and localStorage separation keep Blobs in IndexedDB only', async () => {
  const idbFactory = createMockIdbFactory();
  const db = new LocalDatabase(idbFactory);
  const storage = createMockStorage();
  const urlApi = createMockUrlApi();

  const store = new ProjectStore({ storage, database: db, urlApi });
  const originalBlob = new Blob(['video-payload-v1'], { type: 'video/mp4' });
  originalBlob.name = 'sample_reel.mp4';

  const created = await store.createProject({
    title: 'Sample Reel',
    aspectRatio: '9:16',
    videoFile: originalBlob,
    duration: 37.7,
    language: 'telugu'
  });

  // Verify localStorage holds NO binary media, NO {}, and NO expiring blob URL
  const rawJson = storage.dump(STORAGE_KEY);
  assert.ok(rawJson, 'localStorage should persist project array');
  const savedProjects = JSON.parse(rawJson);
  assert.equal(savedProjects.length, 1);
  assert.equal('videoSrc' in savedProjects[0], false);
  assert.equal('videoFile' in savedProjects[0], false);
  assert.equal('videoBlob' in savedProjects[0], false);
  assert.equal(savedProjects[0].hasVideoMedia, true);
  assert.equal(savedProjects[0].videoFileName, 'sample_reel.mp4');

  // Verify IndexedDB holds the real Blob
  assert.equal(idbFactory.mediaRecords.get(created.id).blob, originalBlob);
  assert.ok(created.videoFile instanceof Blob);
  assert.match(created.videoSrc, /^blob:/);

  // Simulate full browser reload with a brand-new ProjectStore instance
  const reloadedDb = new LocalDatabase(idbFactory);
  const reloadedUrlApi = createMockUrlApi();
  const reloadedStore = new ProjectStore({ storage, database: reloadedDb, urlApi: reloadedUrlApi });

  assert.equal(reloadedStore.getAllProjects().length, 1);
  const hydrated = await reloadedStore.setCurrentProject(reloadedStore.getAllProjects()[0]);

  assert.ok(hydrated.videoFile instanceof Blob);
  assert.ok(hydrated.videoBlob instanceof Blob);
  assert.equal(await hydrated.videoFile.text(), 'video-payload-v1');
  assert.match(hydrated.videoSrc, /^blob:/);
  assert.equal(reloadedStore.currentProject, hydrated);
});

test('ProjectStore.setCurrentProject hydrates Blob from IndexedDB even if stale object had videoSrc', async () => {
  const idbFactory = createMockIdbFactory();
  const db = new LocalDatabase(idbFactory);
  const storage = createMockStorage();
  const urlApi = createMockUrlApi();

  const store = new ProjectStore({ storage, database: db, urlApi });
  const blob = new Blob(['binary-check'], { type: 'video/mp4' });
  const created = await store.createProject({ title: 'Hydrate Check', videoFile: blob, duration: 10 });

  // Simulate caller passing stale metadata object with truthy videoSrc but missing Blob
  const storeAfterReload = new ProjectStore({ storage, database: db, urlApi: createMockUrlApi() });
  const staleMeta = { ...storeAfterReload.getProject(created.id), videoSrc: 'blob:http://localhost:3000/stale' };
  const hydrated = await storeAfterReload.setCurrentProject(staleMeta);

  assert.ok(hydrated.videoFile instanceof Blob);
  assert.notEqual(hydrated.videoSrc, 'blob:http://localhost:3000/stale');
});

test('ProjectStore.replaceProjectMedia commits to IndexedDB, revokes old URL, survives reload, and rolls back safely on quota error', async () => {
  const idbFactory = createMockIdbFactory();
  const db = new LocalDatabase(idbFactory);
  const storage = createMockStorage();
  const urlApi = createMockUrlApi();

  const store = new ProjectStore({ storage, database: db, urlApi });
  const videoV1 = new Blob(['video-v1'], { type: 'video/mp4' });
  videoV1.name = 'clip_v1.mp4';
  const created = await store.createProject({ title: 'Replace Test', videoFile: videoV1, duration: 12 });
  const urlV1 = created.videoSrc;

  // Attempt replacement that hits QuotaExceededError -> existing media must stay intact
  const videoFail = new Blob(['too-large'], { type: 'video/mp4' });
  videoFail.name = 'huge.mp4';
  idbFactory.setQuotaErrorOnNextPut();
  await assert.rejects(() => store.replaceProjectMedia(created.id, videoFail, { duration: 99 }), /quota/i);
  assert.equal(store.currentProject.videoFileName, 'clip_v1.mp4');
  assert.equal(store.currentProject.videoSrc, urlV1);
  assert.equal(urlApi.revoked.includes(urlV1), false);

  // Successful replacement
  const videoV2 = new Blob(['video-v2-replacement'], { type: 'video/mp4' });
  videoV2.name = 'clip_v2.mp4';
  const replaced = await store.replaceProjectMedia(created.id, videoV2, { duration: 4.5 });

  assert.equal(replaced.videoFileName, 'clip_v2.mp4');
  assert.equal(replaced.duration, 4.5);
  assert.notEqual(replaced.videoSrc, urlV1);
  assert.equal(urlApi.revoked.includes(urlV1), true);

  // Reload and confirm replacement plays instead of old video
  const store2 = new ProjectStore({ storage, database: new LocalDatabase(idbFactory), urlApi: createMockUrlApi() });
  const reloaded = await store2.setCurrentProject(store2.getAllProjects()[0]);
  assert.equal(reloaded.videoFileName, 'clip_v2.mp4');
  assert.equal(await reloaded.videoFile.text(), 'video-v2-replacement');
});

test('ProjectStore undo/redo preserves live Blob references and never stores Blobs in history stacks', async () => {
  const idbFactory = createMockIdbFactory();
  const db = new LocalDatabase(idbFactory);
  const storage = createMockStorage();
  const urlApi = createMockUrlApi();

  const store = new ProjectStore({ storage, database: db, urlApi });
  const blob = new Blob(['undo-redo-video'], { type: 'video/mp4' });
  const proj = await store.createProject({ title: 'History Test', videoFile: blob, duration: 8 });
  const originalUrl = proj.videoSrc;

  store.updateCurrentProject({ captions: [{ id: 'c1', start: 0, end: 2, text: 'First' }] }, true);
  store.updateCurrentProject({ captions: [{ id: 'c1', start: 0, end: 2, text: 'Second' }] }, true);

  // History snapshots must be pure metadata
  assert.equal(store.undoStack.length, 2);
  for (const snap of store.undoStack) {
    const parsed = JSON.parse(snap);
    assert.equal('videoFile' in parsed, false);
    assert.equal('videoBlob' in parsed, false);
    assert.equal('videoSrc' in parsed, false);
  }

  assert.equal(store.undo(), true);
  assert.equal(store.currentProject.captions[0].text, 'First');
  assert.ok(store.currentProject.videoFile instanceof Blob);
  assert.equal(store.currentProject.videoSrc, originalUrl);
  assert.equal(urlApi.revoked.length, 0);

  assert.equal(store.redo(), true);
  assert.equal(store.currentProject.captions[0].text, 'Second');
  assert.ok(store.currentProject.videoFile instanceof Blob);
  assert.equal(store.currentProject.videoSrc, originalUrl);
});

test('ProjectStore deleteProject removes IndexedDB video & audio records, revokes URLs, and clears localStorage', async () => {
  const idbFactory = createMockIdbFactory();
  const db = new LocalDatabase(idbFactory);
  const storage = createMockStorage();
  const urlApi = createMockUrlApi();

  const store = new ProjectStore({ storage, database: db, urlApi });
  const videoBlob = new Blob(['video-bytes'], { type: 'video/mp4' });
  const audioBlob = new Blob(['audio-bytes'], { type: 'audio/mp3' });

  const proj = await store.createProject({ title: 'Delete Test', videoFile: videoBlob, duration: 5 });
  await store.replaceProjectAudio(proj.id, audioBlob);

  const videoUrl = store.currentProject.videoSrc;
  const audioUrl = store.currentProject.audioSrc;

  assert.equal(idbFactory.mediaRecords.has(proj.id), true);
  assert.equal(idbFactory.mediaRecords.has(`${proj.id}__audio`), true);

  await store.deleteProject(proj.id);

  assert.equal(idbFactory.mediaRecords.has(proj.id), false);
  assert.equal(idbFactory.mediaRecords.has(`${proj.id}__audio`), false);
  assert.equal(urlApi.revoked.includes(videoUrl), true);
  assert.equal(urlApi.revoked.includes(audioUrl), true);
  assert.equal(store.currentProject, null);
  assert.deepEqual(JSON.parse(storage.dump(STORAGE_KEY)), []);
});

test('ProjectStore.createProject rolls back metadata & IndexedDB if localStorage hits QuotaExceededError', async () => {
  const idbFactory = createMockIdbFactory();
  const db = new LocalDatabase(idbFactory);
  const storage = createMockStorage({ throwOnSetItem: Object.assign(new Error('LS full'), { name: 'QuotaExceededError' }) });
  const urlApi = createMockUrlApi();

  const store = new ProjectStore({ storage, database: db, urlApi });
  const blob = new Blob(['rollback-bytes'], { type: 'video/mp4' });

  await assert.rejects(
    () => store.createProject({ title: 'Rollback Test', videoFile: blob, duration: 4 }),
    /quota/i
  );

  assert.equal(store.getAllProjects().length, 0);
  assert.equal(idbFactory.mediaRecords.size, 0);
  assert.equal(urlApi.revoked.length, 1);
});

test('ProjectStore.replaceProjectMedia rolls back IndexedDB Blob, URL, and metadata on localStorage QuotaExceededError', async () => {
  const idbFactory = createMockIdbFactory();
  const db = new LocalDatabase(idbFactory);
  const storage = createMockStorage();
  const urlApi = createMockUrlApi();

  const store = new ProjectStore({ storage, database: db, urlApi });
  const originalBlob = new Blob(['original-video-v1'], { type: 'video/mp4' });
  originalBlob.name = 'orig.mp4';
  const proj = await store.createProject({ title: 'Replace Rollback', videoFile: originalBlob, duration: 15 });
  const originalUrl = proj.videoSrc;

  // Inject localStorage QuotaExceededError during replacement
  storage.setError(Object.assign(new Error('LS full on replace'), { name: 'QuotaExceededError' }));
  const replacementBlob = new Blob(['replacement-video-v2'], { type: 'video/mp4' });
  replacementBlob.name = 'new_fail.mp4';

  await assert.rejects(
    () => store.replaceProjectMedia(proj.id, replacementBlob, { duration: 4 }),
    /quota/i
  );

  // Old URL must NOT be revoked; speculative new URL must be revoked cleanly
  assert.equal(urlApi.revoked.includes(originalUrl), false);
  assert.equal(urlApi.revoked.length, 1);

  // Runtime state, projects list, localStorage JSON, and IndexedDB must all reflect original video
  assert.equal(store.currentProject.videoFileName, 'orig.mp4');
  assert.equal(store.currentProject.duration, 15);
  assert.equal(store.currentProject.videoSrc, originalUrl);
  assert.equal(store.currentProject.videoFile, originalBlob);
  assert.equal(store.getProject(proj.id).videoFileName, 'orig.mp4');
  assert.equal(JSON.parse(storage.dump(STORAGE_KEY))[0].videoFileName, 'orig.mp4');
  assert.equal(await idbFactory.mediaRecords.get(proj.id).blob.text(), 'original-video-v1');

  // Edge case: project started without video (hasVideoMedia=false) -> rollback removes new IDB blob too
  storage.setError(null);
  const blankProj = await store.createProject({ title: 'No Media Yet', videoFile: null, duration: 12 });
  storage.setError(Object.assign(new Error('LS full blank replace'), { name: 'QuotaExceededError' }));
  const firstVideo = new Blob(['first-video'], { type: 'video/mp4' });
  firstVideo.name = 'first.mp4';
  await assert.rejects(
    () => store.replaceProjectMedia(blankProj.id, firstVideo, { duration: 6 }),
    /quota/i
  );
  assert.equal(idbFactory.mediaRecords.has(blankProj.id), false);
  assert.equal(store.currentProject.hasVideoMedia, false);
  assert.equal(store.currentProject.videoSrc, null);
});

test('ProjectStore.replaceProjectAudio rolls back IndexedDB audio Blob, URL, and metadata on localStorage QuotaExceededError', async () => {
  const idbFactory = createMockIdbFactory();
  const db = new LocalDatabase(idbFactory);
  const storage = createMockStorage();
  const urlApi = createMockUrlApi();

  const store = new ProjectStore({ storage, database: db, urlApi });
  const videoBlob = new Blob(['main-video'], { type: 'video/mp4' });
  videoBlob.name = 'main.mp4';
  const audioV1 = new Blob(['audio-track-v1'], { type: 'audio/mp3' });
  audioV1.name = 'voice_v1.mp3';

  const proj = await store.createProject({ title: 'Audio Rollback', videoFile: videoBlob, duration: 20 });
  const videoUrl = proj.videoSrc;
  await store.replaceProjectAudio(proj.id, audioV1);
  const audioUrlV1 = store.currentProject.audioSrc;

  // Replace audio while localStorage throws QuotaExceededError
  storage.setError(Object.assign(new Error('LS full on audio'), { name: 'QuotaExceededError' }));
  const audioV2 = new Blob(['audio-track-v2'], { type: 'audio/mp3' });
  audioV2.name = 'voice_v2.mp3';

  await assert.rejects(
    () => store.replaceProjectAudio(proj.id, audioV2),
    /quota/i
  );

  // Old video and old audio URLs must remain unrevoked; new speculative audio URL must be revoked
  assert.equal(urlApi.revoked.includes(videoUrl), false);
  assert.equal(urlApi.revoked.includes(audioUrlV1), false);
  assert.equal(urlApi.revoked.length, 1);

  assert.equal(store.currentProject.audioFileName, 'voice_v1.mp3');
  assert.equal(store.currentProject.audioSrc, audioUrlV1);
  assert.equal(store.currentProject.audioFile, audioV1);
  assert.equal(store.currentProject.videoSrc, videoUrl);
  assert.equal(JSON.parse(storage.dump(STORAGE_KEY))[0].audioFileName, 'voice_v1.mp3');
  assert.equal(await idbFactory.mediaRecords.get(`${proj.id}__audio`).blob.text(), 'audio-track-v1');
});

test('ProjectStore.deleteProject keeps IndexedDB, URLs, and state intact if localStorage or IndexedDB fails', async () => {
  const idbFactory = createMockIdbFactory();
  const db = new LocalDatabase(idbFactory);
  const storage = createMockStorage();
  const urlApi = createMockUrlApi();

  const store = new ProjectStore({ storage, database: db, urlApi });
  const videoBlob = new Blob(['keep-video'], { type: 'video/mp4' });
  const audioBlob = new Blob(['keep-audio'], { type: 'audio/mp3' });
  const proj = await store.createProject({ title: 'Delete Failure Safety', videoFile: videoBlob, duration: 9 });
  await store.replaceProjectAudio(proj.id, audioBlob);
  const videoUrl = store.currentProject.videoSrc;
  const audioUrl = store.currentProject.audioSrc;

  // Case A: localStorage fails during deleteProject -> IndexedDB media, URLs, and metadata must stay intact
  storage.setError(Object.assign(new Error('LS locked'), { name: 'SecurityError' }));
  await assert.rejects(() => store.deleteProject(proj.id), /locked|Storage error/i);

  assert.equal(idbFactory.mediaRecords.has(proj.id), true);
  assert.equal(idbFactory.mediaRecords.has(`${proj.id}__audio`), true);
  assert.equal(urlApi.revoked.length, 0);
  assert.equal(store.getAllProjects().length, 1);
  assert.equal(store.currentProject.id, proj.id);

  // Case B: IndexedDB delete fails -> localStorage metadata restored, URLs unrevoked, currentProject preserved
  storage.setError(null);
  idbFactory.setErrorOnNextDelete(Object.assign(new Error('IDB delete blocked'), { name: 'AbortError' }));
  await assert.rejects(() => store.deleteProject(proj.id), /IDB delete blocked/i);

  assert.equal(urlApi.revoked.length, 0);
  assert.equal(store.getAllProjects().length, 1);
  assert.equal(JSON.parse(storage.dump(STORAGE_KEY)).length, 1);
  assert.equal(store.currentProject.id, proj.id);
  assert.equal(store.currentProject.videoSrc, videoUrl);
  assert.equal(store.currentProject.audioSrc, audioUrl);
});

test('ProjectStore.replaceProjectMedia aborts and preserves old IndexedDB record & state if reading previous Blob fails', async () => {
  const idbFactory = createMockIdbFactory();
  const db = new LocalDatabase(idbFactory);
  const storage = createMockStorage();
  const urlApi = createMockUrlApi();

  // Seed persisted project and video Blob in IndexedDB, then simulate a store instance without populated mediaRegistry
  const seedStore = new ProjectStore({ storage, database: db, urlApi });
  const existingBlob = new Blob(['persisted-video-v1'], { type: 'video/mp4' });
  existingBlob.name = 'orig_seeded.mp4';
  const seeded = await seedStore.createProject({ title: 'IDB Read Fail Video', videoFile: existingBlob, duration: 25 });

  const reloadedStore = new ProjectStore({ storage, database: new LocalDatabase(idbFactory), urlApi: createMockUrlApi() });
  reloadedStore.currentProject = reloadedStore.toSerializableProject(reloadedStore.getProject(seeded.id));
  assert.equal(reloadedStore.mediaRegistry.has(seeded.id), false);

  // Inject pre-replacement getVideoBlob() read failure (even if localStorage would later fail)
  idbFactory.setErrorOnNextGet(Object.assign(new Error('IDB read transaction failed'), { name: 'AbortError' }));
  storage.setError(Object.assign(new Error('LS quota full'), { name: 'QuotaExceededError' }));

  const replacementBlob = new Blob(['replacement-should-abort'], { type: 'video/mp4' });
  replacementBlob.name = 'new_video.mp4';

  await assert.rejects(
    () => reloadedStore.replaceProjectMedia(seeded.id, replacementBlob, { duration: 5 }),
    /reading existing IndexedDB storage failed|IDB read transaction failed/i
  );

  // Old IndexedDB Blob and project/runtime state must remain untouched
  assert.equal(idbFactory.mediaRecords.has(seeded.id), true);
  assert.equal(await idbFactory.mediaRecords.get(seeded.id).blob.text(), 'persisted-video-v1');
  assert.equal(reloadedStore.getProject(seeded.id).videoFileName, 'orig_seeded.mp4');
  assert.equal(reloadedStore.getProject(seeded.id).duration, 25);
  assert.equal(reloadedStore.currentProject.videoFileName, 'orig_seeded.mp4');
  assert.equal(JSON.parse(storage.dump(STORAGE_KEY))[0].videoFileName, 'orig_seeded.mp4');
});

test('ProjectStore.replaceProjectAudio aborts and preserves old IndexedDB audio record & state if reading previous Blob fails', async () => {
  const idbFactory = createMockIdbFactory();
  const db = new LocalDatabase(idbFactory);
  const storage = createMockStorage();
  const urlApi = createMockUrlApi();

  // Seed persisted project, video, and audio Blob in IndexedDB, then use store with empty mediaRegistry
  const seedStore = new ProjectStore({ storage, database: db, urlApi });
  const existingVideo = new Blob(['persisted-video'], { type: 'video/mp4' });
  existingVideo.name = 'video.mp4';
  const existingAudio = new Blob(['persisted-audio-v1'], { type: 'audio/mp3' });
  existingAudio.name = 'voice_orig.mp3';

  const seeded = await seedStore.createProject({ title: 'IDB Read Fail Audio', videoFile: existingVideo, duration: 18 });
  await seedStore.replaceProjectAudio(seeded.id, existingAudio);

  const reloadedStore = new ProjectStore({ storage, database: new LocalDatabase(idbFactory), urlApi: createMockUrlApi() });
  reloadedStore.currentProject = reloadedStore.toSerializableProject(reloadedStore.getProject(seeded.id));
  assert.equal(reloadedStore.mediaRegistry.has(seeded.id), false);

  idbFactory.setErrorOnNextGet(Object.assign(new Error('IDB audio read failed'), { name: 'AbortError' }));
  storage.setError(Object.assign(new Error('LS quota full'), { name: 'QuotaExceededError' }));

  const replacementAudio = new Blob(['replacement-audio-should-abort'], { type: 'audio/mp3' });
  replacementAudio.name = 'new_voice.mp3';

  await assert.rejects(
    () => reloadedStore.replaceProjectAudio(seeded.id, replacementAudio),
    /reading existing IndexedDB storage failed|IDB audio read failed/i
  );

  // Old audio IndexedDB Blob, video IndexedDB Blob, and project/runtime metadata remain untouched
  assert.equal(idbFactory.mediaRecords.has(`${seeded.id}__audio`), true);
  assert.equal(await idbFactory.mediaRecords.get(`${seeded.id}__audio`).blob.text(), 'persisted-audio-v1');
  assert.equal(idbFactory.mediaRecords.has(seeded.id), true);
  assert.equal(reloadedStore.getProject(seeded.id).audioFileName, 'voice_orig.mp3');
  assert.equal(reloadedStore.currentProject.audioFileName, 'voice_orig.mp3');
  assert.equal(JSON.parse(storage.dump(STORAGE_KEY))[0].audioFileName, 'voice_orig.mp3');
});

test('TranscriptionService rejects invalid plain objects and empty Blobs before calling fetch', async () => {
  const originalFetch = global.fetch;
  let fetchCalls = 0;
  global.fetch = async () => {
    fetchCalls += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: { segments: [{ start: 0, end: 1, text: 'హలో', words: [{ text: 'హలో', start: 0, end: 1 }] }] }
      })
    };
  };

  try {
    const svc = new TranscriptionService();

    // Exact Phase 0 failure repro: {} serialized to 15 bytes "[object Object]"
    await assert.rejects(() => svc.transcribeAudio({ audioBlob: {} }), /Invalid or empty media object/i);
    await assert.rejects(() => svc.transcribeAudio({ audioBlob: { size: 15 } }), /Invalid or empty media object/i);
    await assert.rejects(() => svc.transcribeAudio({ audioBlob: null }), /Invalid or empty media object/i);
    await assert.rejects(() => svc.transcribeAudio({ audioBlob: 'string-payload' }), /Invalid or empty media object/i);
    await assert.rejects(() => svc.transcribeAudio({ audioBlob: new Blob([]) }), /Invalid or empty media object/i);
    assert.equal(fetchCalls, 0, 'fetch must NEVER be called for invalid inputs');

    // Valid non-empty Blob succeeds cleanly
    const validBlob = new Blob(['valid-wav-or-mp4'], { type: 'video/mp4' });
    const captions = await svc.transcribeAudio({ audioBlob: validBlob, language: 'telugu', provider: 'gemini' });
    assert.equal(fetchCalls, 1);
    assert.equal(captions.length, 1);
  } finally {
    global.fetch = originalFetch;
  }
});
