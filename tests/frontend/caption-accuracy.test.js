'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const accuracy = require('../../js/caption-accuracy.js');

test('script alignment corrects spelling against measured words without fabricating times', () => {
  const result = accuracy.alignScriptToTimedWords('Hello Gana Studio today', [
    { text: 'Hello', start: 0.1, end: 0.35, timing_source: 'asr_word' },
    { text: 'Ganna', start: 0.4, end: 0.8, timing_source: 'asr_word' },
    { text: 'Studio', start: 0.85, end: 1.15, timing_source: 'asr_word' },
    { text: 'now', start: 1.2, end: 1.4, timing_source: 'asr_word' }
  ]);
  assert.equal(result.matchedCount, 3);
  assert.equal(result.matches[1].scriptText, 'Gana');
  assert.equal(result.matches[1].start, 0.4);
  assert.equal(result.unmatchedScript[0].text, 'today');
  assert.equal(result.unmatchedTranscript[0].text, 'now');
});

test('alignment does not force unrelated tokens into a false match', () => {
  const result = accuracy.alignScriptToTimedWords('completely different phrase', [
    { text: 'hello', start: 0, end: 0.3, timing_source: 'asr_word' },
    { text: 'world', start: 0.4, end: 0.7, timing_source: 'asr_word' }
  ]);
  assert.equal(result.matches.length, 0);
  assert.equal(result.unmatchedScript.length, 3);
  assert.equal(result.unmatchedTranscript.length, 2);
});

test('timing validation enforces video bounds, minimum duration and word order', () => {
  assert.deepEqual(accuracy.validateWordTiming({
    startMs: 320, endMs: 610, durationMs: 5000, previousEndMs: 300, nextStartMs: 700
  }), { valid: true, startMs: 320, endMs: 610 });
  assert.equal(accuracy.validateWordTiming({ startMs: 100, endMs: 90, durationMs: 5000 }).valid, false);
  assert.equal(accuracy.validateWordTiming({ startMs: 200, endMs: 300, durationMs: 5000, previousEndMs: 250 }).valid, false);
});

test('optical ink metrics include actual glyph overhang and stroke expansion', () => {
  const metrics = accuracy.measureInkBounds({
    save() {}, restore() {}, measureText() {
      return { width: 40, actualBoundingBoxLeft: 2, actualBoundingBoxRight: 42, actualBoundingBoxAscent: 18, actualBoundingBoxDescent: 5 };
    }
  }, 'Example', '700 20px Inter', 4);
  assert.equal(metrics.width, 48);
  assert.equal(metrics.height, 27);
  assert.equal(accuracy.fitScaleForBounds({ width: 1200, height: 800 }, { maxWidth: 900, maxHeight: 700 }), 0.75);
});

test('optical measurement scans rendered canvas alpha when readback is available', () => {
  const canvas = { width: 300, height: 150 };
  const context = {
    canvas,
    font: '700 24px Inter',
    save() {},
    restore() {},
    measureText() { return { width: 50, actualBoundingBoxLeft: 4, actualBoundingBoxRight: 46, actualBoundingBoxAscent: 18, actualBoundingBoxDescent: 5 }; },
    strokeText() {},
    fillText() {},
    getImageData() {
      const data = new Uint8ClampedArray(canvas.width * canvas.height * 4);
      for (let y = 30; y <= 54; y++) {
        for (let x = 40; x <= 80; x++) data[(y * canvas.width + x) * 4 + 3] = 255;
      }
      return { data };
    }
  };
  const measured = accuracy.measureInkBounds(context, 'Glyph', '700 24px Inter', 2);
  assert.equal(measured.inkLeft, 40);
  assert.equal(measured.inkRight, 81);
  assert.equal(measured.inkTop, 30);
  assert.equal(measured.inkBottom, 55);
  assert.equal(measured.width, 41);
  assert.equal(measured.height, 25);
});

test('word editor contract preserves millisecond values as canonical edited values', () => {
  const result = accuracy.validateWordTiming({
    startMs: 1025, endMs: 1420, durationMs: 12000, previousEndMs: 1000, nextStartMs: 1500
  });
  assert.equal(result.valid, true);
  assert.equal(result.startMs, 1025);
  assert.equal(result.endMs, 1420);
});
