const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const studio = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');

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
  assert.match(studio, /const apiError = json\?\.error/);
  assert.match(studio, /typeof apiError === 'string' \? apiError : apiError\?\.message/);
  assert.match(studio, /showToast\('Auto-captions failed: ' \+ failureDetail\)/);
  assert.match(studio, /error\.requestId \? 'Request ID '/);
});

test('Auto Captions continues through the backend plan router with Groq configured as its primary free provider', () => {
  assert.match(studio, /const transcriptionQuery = new URLSearchParams\(/);
  assert.match(studio, /provider: selectedProvider/);
  assert.match(studio, /if \(selectedModel\) transcriptionQuery\.set\('model', selectedModel\)/);
  assert.match(studio, /\/api\/transcribe\?' \+ transcriptionQuery\.toString\(\)/);
  assert.ok(studio.includes("body: file,"));
  assert.match(studio, /rawBody: true,[\s\S]*?auth: true/);
  assert.match(studio, /setAutoCaptionStage\(2, 'Transcription is running/);
  assert.match(studio, /auto-caption-indeterminate/);
  assert.doesNotMatch(studio, /estimated progress/);
});
