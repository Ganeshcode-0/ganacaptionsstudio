'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../../js/caption-accuracy-engine');

test('normalizes legacy seconds and canonical millisecond fields', () => {
  const [legacy, canonical] = engine.normalizeWords([
    { text: 'hello', start: 0.125, end: 0.456, timing_source: 'asr_word' },
    { text: 'world', startMs: 1001.6, endMs: 1450.4, timing_source: 'manual' }
  ]);
  assert.equal(legacy.startMs, 125);
  assert.equal(legacy.endMs, 456);
  assert.equal(canonical.startMs, 1002);
  assert.equal(canonical.endMs, 1450);
  assert.equal(canonical.start, 1.002);
});

test('script alignment corrects spelling while retaining exact ASR timestamps', () => {
  const asr = [
    { text: 'helo', start: 0.12, end: 0.38, timing_source: 'asr_word' },
    { text: 'world', start: 0.42, end: 0.81, timing_source: 'asr_word' }
  ];
  const result = engine.alignScriptToTimedWords('Hello world', asr);
  assert.equal(result.matchedCount, 2);
  assert.equal(result.alignedWords[0].text, 'Hello');
  assert.equal(result.alignedWords[0].originalText, 'helo');
  assert.equal(result.alignedWords[0].startMs, 120);
  assert.equal(result.alignedWords[0].endMs, 380);
  assert.equal(result.alignedWords[1].startMs, 420);
});

test('unmatched script words are flagged and never receive fabricated times', () => {
  const asr = [
    { text: 'hello', startMs: 100, endMs: 300, timing_source: 'asr_word' },
    { text: 'world', startMs: 420, endMs: 800, timing_source: 'asr_word' }
  ];
  const result = engine.alignScriptToTimedWords('hello dear world', asr);
  assert.equal(result.matchedCount, 2);
  assert.deepEqual(result.unmatchedScriptWords.map(word => word.text), ['dear']);
  assert.equal(Object.prototype.hasOwnProperty.call(result.unmatchedScriptWords[0], 'startMs'), false);
  assert.deepEqual(result.alignedWords.map(word => word.startMs), [100, 420]);
});

test('estimated word timings are not treated as measured alignment anchors', () => {
  const result = engine.alignScriptToTimedWords('correct spelling', [
    { text: 'correct', start: 0, end: 0.5, timing_source: 'estimated' },
    { text: 'spelling', start: 0.5, end: 1, timing_source: 'estimated' }
  ]);
  assert.equal(result.matchedCount, 0);
  assert.equal(result.unmatchedScriptWords.length, 2);
});

test('word similarity accepts small recognition errors but rejects unrelated words', () => {
  assert.ok(engine.tokenSimilarity('captuons', 'captions') >= 0.72);
  assert.ok(engine.tokenSimilarity('apple', 'elephant') < 0.72);
});

test('optical layout scales only when measured ink exceeds safe width', () => {
  const wide = engine.computeOpticalLayout(['wide line', 'hero'], {}, {
    safeZoneWidth: 300,
    measure: (text) => ({ inkWidth: text === 'wide line' ? 450 : 180, opticalShiftX: -8 })
  });
  assert.equal(wide.scale, 2 / 3);
  assert.equal(wide.maxInkWidth, 450);
});

test('shared frame evaluator uses the same millisecond cue and word intervals', () => {
  const frame = engine.evaluateTemplateFrame({
    startMs: 1000, endMs: 2200,
    words: [
      { text: 'one', startMs: 1000, endMs: 1400, timing_source: 'asr_word' },
      { text: 'two', startMs: 1401, endMs: 2200, timing_source: 'asr_word' }
    ]
  }, { animation: { entryMs: 200, exitMs: 100 } }, 1250);
  assert.equal(frame.active, true);
  assert.equal(frame.elapsedMs, 250);
  assert.equal(frame.activeWordIndex, 0);
  assert.equal(frame.entryProgress, 1);
  assert.equal(frame.exitProgress, 1);
});

test('closed intervals include a word end boundary', () => {
  const frame = engine.evaluateTemplateFrame({
    startMs: 0, endMs: 1000,
    words: [{ text: 'word', startMs: 100, endMs: 200, timing_source: 'asr_word' }]
  }, {}, 200);
  assert.equal(frame.activeWordIndex, 0);
});

test('null and empty timing fields remain absent instead of becoming zero', () => {
  const [missing, empty] = engine.normalizeWords([
    { text: 'untimed', startMs: null, endMs: null, start: null, end: null, timing_source: 'unmatched' },
    { text: 'empty', startMs: '', endMs: '', timing_source: 'unmatched' }
  ]);
  assert.equal(missing.startMs, null);
  assert.equal(missing.endMs, null);
  assert.equal(missing.hasMeasuredTiming, false);
  assert.equal(empty.startMs, null);
  assert.equal(empty.endMs, null);
});


test('supports transliteration-aware matching through a caller-supplied normalizer', () => {
  const transliterate = value => ({ 'నమస్కారం': 'namaskaram', 'namaskaram': 'namaskaram' }[value] || value);
  const result = engine.alignScriptToTimedWords('namaskaram', [
    { text: 'నమస్కారం', startMs: 100, endMs: 650, timing_source: 'asr_word' }
  ], { tokenNormalizer: transliterate });
  assert.equal(result.matchedCount, 1);
  assert.equal(result.alignedWords[0].text, 'namaskaram');
  assert.equal(result.alignedWords[0].startMs, 100);
});


test('legacy timed records without a provenance label remain unverified', () => {
  const [legacy] = engine.normalizeWords([{ text: 'legacy', start: 0.1, end: 0.4 }]);
  assert.equal(legacy.startMs, 100);
  assert.equal(legacy.endMs, 400);
  assert.equal(legacy.timing_source, 'unknown');
  assert.equal(legacy.hasMeasuredTiming, false);
});
