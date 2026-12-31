'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const workflowSource = read('js/workflows-ui.js');
const engineSource = read('js/roughcut-studio-engine.js');
const transcriptionSource = read('js/transcription.js');
const legacyHtml = read('legacy-studio.html');
const { parseTimedTranscriptText } = require('../../js/workflows-ui.js');
const { TranscriptionService } = require('../../js/transcription.js');

test('Rough Cut primary media load uses browser metadata and caches the source Blob', () => {
  const start = workflowSource.indexOf("document.getElementById('rcLocalAnalyzeFileInput')");
  const end = workflowSource.indexOf("async function transcribeAndAnalyzeActiveProject()", start);
  assert.ok(start >= 0 && end > start);
  const handler = workflowSource.slice(start, end);

  assert.ok(handler.includes('readLocalMediaMetadata(file, signal)'));
  assert.ok(handler.includes('blobStore?.putBlob(assetId, file)'));
  assert.ok(handler.includes('activePrimaryFiles.set(project.id, file)'));
  assert.ok(handler.includes("primaryAsset.storageMode = cached ? 'browser-cache' : 'session-only'"));
  assert.equal(handler.includes('decodeAudioData'), false, 'video containers must not be passed to decodeAudioData');
});

test('Rough Cut IndexedDB blob store can retrieve and delete a primary media Blob', () => {
  assert.ok(engineSource.includes('async getBlob(assetId)'));
  assert.ok(engineSource.includes('objectStore(this.storeName).get(assetId)'));
  assert.ok(engineSource.includes('async deleteBlob(assetId)'));
  assert.ok(engineSource.includes('objectStore(this.storeName).delete(assetId)'));
});

test('Opening an existing Rough Cut project restores its primary media before enabling transcription', () => {
  assert.ok(workflowSource.includes('async function restorePrimaryMediaForProject(project)'));
  assert.ok(workflowSource.includes('await blobStore.getBlob(assetId)'));
  assert.ok(workflowSource.includes('videoEl.src = sourceUrl'));
  assert.ok(workflowSource.includes('restorePrimaryMediaForProject(proj).catch'));
  assert.ok(workflowSource.includes('Source media is not cached in this browser'));
});

test('Rough Cut transcription is explicit, cancelable and uses the authenticated plan router', () => {
  assert.ok(legacyHtml.includes('id="rcTranscribeAnalyzeBtn"'));
  assert.ok(legacyHtml.includes('id="rcCancelTranscriptionBtn"'));
  assert.ok(legacyHtml.includes('id="rcTranscriptionLanguageSelect"'));
  assert.ok(legacyHtml.includes('id="rcTranscriptionProgressWrap"'));
  assert.ok(workflowSource.includes('async function transcribeAndAnalyzeActiveProject()'));
  assert.ok(workflowSource.includes("provider: 'auto'"));
  assert.ok(workflowSource.includes('signal: controller.signal'));
  assert.ok(workflowSource.includes('currentTranscriptionAbortController?.abort()'));
  assert.ok(workflowSource.includes("transcribeButton.disabled = false"));
});

test('Transcript parsing preserves ASR-measured word timing and labels generated word splits as estimated', () => {
  const measured = parseTimedTranscriptText({
    timingSource: 'asr_word',
    words: [
      { wordId: 'w1', text: 'hello', start: 0, end: 0.31, timingSource: 'asr_word' },
      { wordId: 'w2', text: 'there', start: 0.34, end: 0.72, timingSource: 'asr_word' }
    ],
    sentences: [{ sentenceId: 's1', text: 'hello there', start: 0, end: 0.72, wordIds: ['w1', 'w2'], timingSource: 'asr_word' }]
  });
  assert.equal(measured.timingSource, 'asr_word');
  assert.equal(measured.words[0].timingSource, 'asr_word');

  const estimated = parseTimedTranscriptText({
    sentences: [{ sentenceId: 's1', text: 'these words are estimated', start: 0, end: 2 }]
  });
  assert.equal(estimated.timingSource, 'estimated');
  assert.ok(estimated.words.every(word => word.timingSource === 'estimated'));
});

test('Transcript panel labels measured and estimated timing instead of implying every word time is exact', () => {
  assert.ok(workflowSource.includes('Word timings received from speech recognition'));
  assert.ok(workflowSource.includes('Individual word timings estimated from transcript segments'));
  assert.ok(workflowSource.includes("word.timingSource === 'asr_word'"));
});

test('Transcription service sends the signed-in bearer token and preserves real Groq word timestamps', async () => {
  const oldWindow = global.window;
  const oldFetch = global.fetch;
  let captured = null;
  global.window = {
    GANA_CONFIG: { apiBaseUrl: 'https://api.example.test' },
    ganaAuth: { getAccessToken: () => 'signed-user-token' }
  };
  global.fetch = async (url, options) => {
    captured = { url, options };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        provider: 'groq',
        data: {
          segments: [{
            start: 0,
            end: 1,
            text: 'Hello there',
            words: [
              { word: 'Hello', start: 0.02, end: 0.38, timing_source: 'asr_word' },
              { word: 'there', start: 0.41, end: 0.88, timing_source: 'asr_word' }
            ]
          }]
        }
      })
    };
  };

  try {
    const service = new TranscriptionService();
    const captions = await service.transcribeAudio({
      audioBlob: new Blob(['video bytes'], { type: 'video/mp4' }),
      language: 'en',
      provider: 'auto'
    });
    assert.ok(captured.url.includes('/api/transcribe?provider=auto'));
    assert.equal(captured.options.headers.Authorization, 'Bearer signed-user-token');
    assert.equal(captions[0].words[0].timingSource, 'asr_word');
    assert.equal(captions[0].words[1].timingSource, 'asr_word');
  } finally {
    global.window = oldWindow;
    global.fetch = oldFetch;
  }
});

test('Transcription cancellation surfaces AbortError without converting it to a network failure', async () => {
  const oldWindow = global.window;
  const oldFetch = global.fetch;
  global.window = { GANA_CONFIG: { apiBaseUrl: 'https://api.example.test' }, ganaAuth: { getAccessToken: () => 'signed-user-token' } };
  global.fetch = async () => { throw new DOMException('aborted', 'AbortError'); };
  try {
    const service = new TranscriptionService();
    const controller = new AbortController();
    await assert.rejects(
      service.transcribeAudio({
        audioBlob: new Blob(['media'], { type: 'video/mp4' }),
        provider: 'auto',
        signal: controller.signal
      }),
      error => error?.name === 'AbortError'
    );
  } finally {
    global.window = oldWindow;
    global.fetch = oldFetch;
  }
});
