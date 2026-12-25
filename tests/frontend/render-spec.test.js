'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const render = require('../../js/render-spec.js');

test('setting a cue interval in milliseconds updates both canonical and legacy fields', () => {
  const cue = { start: 1, end: 2, startMs: 1000, endMs: 2000 };
  assert.deepEqual(render.setCueTimingMs(cue, 3456, 7890), { startMs: 3456, endMs: 7890 });
  assert.equal(cue.startMs, 3456);
  assert.equal(cue.endMs, 7890);
  assert.equal(cue.start, 3.456);
  assert.equal(cue.end, 7.89);
});

test('canonical word and cue timing is stored as integer milliseconds', () => {
  const cue = { start: 1.2344, end: 2.3456 };
  const word = { start: 1.2344, end: 1.6788 };
  assert.deepEqual(render.syncCueTiming(cue), { startMs: 1234, endMs: 2346 });
  assert.deepEqual(render.syncWordTiming(word), { startMs: 1234, endMs: 1679 });
  assert.equal(word.start, 1.234);
  assert.equal(word.end, 1.679);
});

test('caption cues without a valid time interval never activate or sync to zero', () => {
  const cue = { text: 'script only', start: null, end: null, startMs: null, endMs: null };
  assert.equal(render.hasCueTiming(cue), false);
  assert.equal(render.syncCueTiming(cue), null);
  const frame = render.evaluateTemplateFrame(cue, null, 0);
  assert.equal(frame.cueActive, false);
  assert.equal(frame.activeWordIndex, -1);
});

test('closed interval lookup includes exact word start and end boundaries', () => {
  const cue = { startMs: 1000, endMs: 1900, words: [
    { text: 'one', startMs: 1000, endMs: 1300 },
    { text: 'two', startMs: 1300, endMs: 1600 },
    { text: 'three', startMs: 1601, endMs: 1900 }
  ] };
  assert.equal(render.evaluateTemplateFrame(cue, null, 1000).activeWordIndex, 0);
  assert.equal(render.evaluateTemplateFrame(cue, null, 1300).activeWordIndex, 1);
  assert.equal(render.evaluateTemplateFrame(cue, null, 1900).activeWordIndex, 2);
  assert.equal(render.evaluateTemplateFrame(cue, null, 1901).activeWordIndex, -1);
});

test('later word wins when adjacent word intervals share the same millisecond', () => {
  const cue = { startMs: 0, endMs: 800, words: [
    { text: 'first', startMs: 0, endMs: 400 },
    { text: 'second', startMs: 400, endMs: 800 }
  ] };
  assert.equal(render.resolveActiveWords(cue, 400).activeIndex, 1);
});

test('word animation progress is deterministic for a given frame timestamp', () => {
  const cue = { startMs: 0, endMs: 1000, words: [
    { text: 'pop', startMs: 100, endMs: 500 }
  ] };
  const spec = { animation: { target: 'word', type: 'spring_pop_highlight', entryMs: 120, exitMs: 90 } };
  const a = render.evaluateTemplateFrame(cue, spec, 300);
  const b = render.evaluateTemplateFrame(cue, spec, 300);
  assert.deepEqual(a, b);
  assert.equal(a.activeWordIndex, 0);
  assert.ok(Math.abs(a.wordScale - 1.0751775900671687) < 1e-9);
});

test('unmatched script words without intervals never become active at time zero', () => {
  const cue = { startMs: 0, endMs: 1200, words: [
    { text: 'known', startMs: 100, endMs: 300, timing_source: 'asr_word' },
    { text: 'unmatched', startMs: null, endMs: null, start: null, end: null, timing_source: 'unmatched' }
  ] };
  assert.equal(render.hasWordTiming(cue.words[0]), true);
  assert.equal(render.hasWordTiming(cue.words[1]), false);
  assert.equal(render.resolveActiveWords(cue, 0).activeIndex, -1);
  assert.equal(render.resolveActiveWords(cue, 200).activeIndex, 0);
});

test('frame-index conversion is integer and independent of render wall-clock time', () => {
  assert.equal(render.frameIndexToMs(15, 30), 500);
  assert.equal(render.frameIndexToMs(24, 24), 1000);
});

test('project frame evaluator separates behind and front layer captions', () => {
  const project = { captions: [
    { id: 'behind', startMs: 0, endMs: 1000, behindPerson: true },
    { id: 'front', startMs: 0, endMs: 1000, behindPerson: false },
    { id: 'inactive', startMs: 1100, endMs: 1200 }
  ] };
  const frame = render.evaluateProjectFrame(project, 500);
  assert.deepEqual(frame.behind.map(entry => entry.cue.id), ['behind']);
  assert.deepEqual(frame.front.map(entry => entry.cue.id), ['front']);
});
