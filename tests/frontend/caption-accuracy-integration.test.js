'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
const engine = fs.readFileSync(path.join(root, 'js/exact-template-engine.js'), 'utf8');
const workflow = fs.readFileSync(path.join(root, 'js/caption-accuracy.js'), 'utf8');

test('Studio loads the pure accuracy module before its editor controller runs', () => {
  assert.match(html, /src="js\/caption-accuracy\.js"/);
  assert.ok(html.indexOf('js/caption-accuracy.js') < html.indexOf('<script>\n    (function'));
  assert.ok(html.includes('const driveSyncBadge = document.getElementById'));
  assert.ok(html.includes('const homeDriveNotice = null;'));
});

test('word chips expose each word with millisecond start and end values', () => {
  assert.match(html, /data-word-edit=/);
  assert.match(html, /selectedWordStartMsInput/);
  assert.match(html, /selectedWordEndMsInput/);
  assert.match(html, /selectedWordTimingVerified/);
  assert.match(html, /timingChanged \|\| timingVerified/);
  assert.match(html, /validateWordTiming/);
  assert.match(html, /const displayWords = part\.map/);
  assert.match(html, /word: word\.displayWord, text: word\.displayWord, asrText: word\.word/);
  assert.match(html, /startMs: index === selection\.index \? validation\.startMs/);
  assert.match(html, /timing_source: index === selection\.index && \(timingChanged \|\| timingVerified\) \? 'manual'/);
});

test('whole-caption text edits retain matched word timings and mark inserted words estimated', () => {
  assert.match(html, /function syncCueWordsPreserveTiming\(cue, newText\)/);
  assert.match(html, /alignScriptToTimedWords\?\.\(tokens\.join\(' '\), oldTimedWords\)/);
  assert.match(html, /timing_source: 'estimated'/);
  assert.match(html, /const wordEnd = offset === runTokens\.length - 1 \? right/);
  assert.match(html, /captionWordRecords/);
});

test('script-mode switches keep per-word display text and ASR source text separate', () => {
  assert.match(html, /const sourceText = word\.referenceText \|\| word\.asrText/);
  assert.match(html, /asrText: sourceText/);
  assert.match(html, /cue\.words = cue\.words\.map|cue\.words = cue\.words\.map/);
  assert.match(html, /referenceText: String\(word\.referenceText \|\| ''\)/);
});

test('script alignment requires measured ASR or manually reviewed word timings', () => {
  assert.match(html, /alignScriptToTimedWords\(clean, timedWords\)/);
  assert.match(html, /if \(!\['asr_word', 'manual'\]\.includes\(source\)\) return;/);
  assert.match(html, /No timestamps were created for unmatched script words/);
  assert.doesNotMatch(html, /const slot = totalDur \/ Math\.max\(1, chunks\.length\)/);
});

test('unknown legacy word timing sources remain estimated rather than being relabelled as ASR', () => {
  assert.match(html, /timing_source: word\.timing_source \|\| 'estimated'/);
});

test('preview and export both use optical fit from shared template glyph metrics', () => {
  assert.match(engine, /function measureTemplateInkBounds/);
  assert.match(engine, /function opticalFitScale/);
  assert.match(engine, /opticalFitScale\(caption, result, frameWidth, frameHeight\)/);
  assert.match(engine, /opticalFitScale\(caption, result, width, height\)/);
  assert.match(engine, /measureInkBounds/);
});

test('transcription progress reports named stages instead of simulated percentages', () => {
  assert.match(html, /data-caption-step="0"/);
  assert.match(html, /data-caption-step="4"/);
  assert.match(html, /setAutoCaptionStage\(2, 'Transcription is running/);
  assert.doesNotMatch(html, /Transcribing audio · estimated progress/);
  assert.doesNotMatch(html, /Math\.exp\(-elapsed \/ estimatedMs\)/);
});

test('transcription requests carry the signed-in user token and obey the backend body limit', () => {
  assert.match(html, /requestHeaders\.Authorization = 'Bearer ' \+ accessToken/);
  assert.match(html, /file\.size > 200 \* 1024 \* 1024/);
});

test('script alignment uses sequence matching and exposes unmatched words instead of inventing timestamps', () => {
  const accuracy = require('../../js/caption-accuracy.js');
  const result = accuracy.alignScriptToTimedWords('we build Gana today', [
    { text: 'we', start: 0.1, end: 0.2, timing_source: 'asr_word' },
    { text: 'build', start: 0.22, end: 0.5, timing_source: 'asr_word' },
    { text: 'Ganna', start: 0.55, end: 0.8, timing_source: 'asr_word' }
  ]);
  assert.deepEqual(result.matches.map(item => item.scriptText), ['we', 'build', 'Gana']);
  assert.deepEqual(result.unmatchedScript.map(item => item.text), ['today']);
  assert.equal(result.matches[2].start, 0.55);
  assert.equal(result.matches[2].end, 0.8);
  assert.equal(result.unmatchedScript[0].start, undefined);
});
