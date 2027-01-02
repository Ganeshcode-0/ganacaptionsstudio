const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const studio = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
const apiClient = fs.readFileSync(path.join(root, 'js', 'api-client.js'), 'utf8');

test('Auto Captions recovers a reopened source video from IndexedDB', () => {
  const start = studio.indexOf('async function resolveCaptionMediaFile(proj)');
  const end = studio.indexOf('async function autoGenerateCaptionsFromVideo()', start);
  assert.ok(start >= 0 && end > start, 'caption media recovery helper must exist before auto captions');
  const helper = studio.slice(start, end);

  assert.match(helper, /getMediaBlobByAssetId\(assetId\)/);
  assert.match(helper, /getMediaBlob\(proj\.id, 'source'\)/);
  assert.match(helper, /sessionVideoFiles\.set\(proj\.id, mediaBlob\)/);
  assert.match(helper, /sourceFileId/);
  assert.match(helper, /\/api\/drive\/projects\/.*\/stream/);
});

test('Video restoration in the editor also repopulates the in-memory transcription file map', () => {
  assert.match(
    studio,
    /if \(localBlob\) \{[\s\S]{0,260}sessionVideoFiles\.set\(proj\.id, localBlob\)/
  );
  assert.match(studio, /sessionVideoFiles\.set\(proj\.id, cloudBlob\)/);
});

test('Auto Captions renders the backend message instead of coercing the error object', () => {
  assert.match(apiClient, /const errObj = data\?\.error \|\| \{\}/);
  assert.match(apiClient, /errObj\.message \|\| data\?\.message/);
  assert.match(apiClient, /throw new ApiClientError/);
  assert.match(studio, /error\.message \|\| 'Unknown transcription failure'/);
  assert.match(studio, /showToast\('Auto-captions failed: ' \+ failureDetail\)/);
  assert.match(studio, /error\.requestId \? 'Request ID '/);
});

test('Auto Captions uses the fixed ElevenLabs Scribe engine for every plan and exposes no provider switch', () => {
  const request = studio.match(/async function autoGenerateCaptionsFromVideo\(\)[\s\S]*?document\.getElementById\('btnAutoCaptionsTop'\)/)?.[0] || '';
  assert.match(studio, /Speech recognition[\s\S]*ElevenLabs Scribe/);
  assert.doesNotMatch(studio, /transcriptionProviderSelect|transcriptionModelSelect|loadTranscriptionProviderOptions/);
  assert.match(request, /Calling ElevenLabs Scribe/);
  assert.match(request, /const transcriptionQuery = new URLSearchParams\(\{\s*language: langParam,\s*scriptMode\s*\}\)/);
  assert.doesNotMatch(request, /selectedProvider|selectedModel|provider:\s*selectedProvider|transcriptionQuery\.set\('model'/);
  assert.match(request, /\/api\/transcribe\?' \+ transcriptionQuery\.toString\(\)/);
  assert.ok(request.includes("body: file,"));
  assert.match(request, /rawBody: true,[\s\S]*?auth: true/);
  assert.match(request, /setAutoCaptionStage\(2, 'Transcription is running/);
  assert.match(request, /auto-caption-indeterminate/);
  assert.doesNotMatch(request, /estimated progress/);
});
