'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const templates = require(path.join(root, 'assets/templates/gana-v3-canonical-templates.json'));
const engine = require(path.join(root, 'js/canonical-template-engine.js'));

test('canonical JSON is the single source for the runtime template registry', () => {
  assert.deepEqual(engine.STARTING_TEMPLATES, templates);
  assert.equal(new Set(templates.map(item => item.id)).size, templates.length);
  for (const item of templates) {
    assert.equal(item.schemaVersion, engine.SCHEMA_VERSION);
    assert.ok(item.tier1?.font && item.tier2?.font && item.tier3?.font, item.id);
    assert.ok(item.cueBudget?.maxWords >= 1, item.id);
  }
});

test('every canonical template normalizes without losing its cue budget', () => {
  for (const template of templates) {
    const result = engine.normalizeTemplateConfig(template);
    assert.equal(result.config.id, template.id);
    assert.deepEqual(result.config.cueBudget, engine.getTemplateCueBudget(template), template.id);
    assert.equal(result.config.timing.fabricateWordTimings, false, template.id);
    assert.ok(result.config.position.scale > 0, template.id);
  }
});

test('every design can calculate a bounded frame for all named and custom ratios', () => {
  const sizes = [
    [1080, 1920],
    [1920, 1080],
    [1080, 1080],
    [1080, 1350],
    [1440, 1080]
  ];
  for (const template of templates) {
    const config = engine.normalizeTemplateConfig(template).config;
    for (const [width, height] of sizes) {
      const result = engine.renderCaptionFrame(null, width, height, 1.2, {
        id: 'sample',
        text: template.sampleText,
        start: 0,
        end: 8,
        words: []
      }, config, true);
      assert.equal(result.rendered, true, template.id + ' ' + width + 'x' + height);
      assert.ok(result.box && result.box.width > 0 && result.box.height > 0, template.id);
      assert.ok(result.box.x >= -1 && result.box.y >= -1, template.id);
      assert.ok(result.box.x + result.box.width <= width + 1, template.id);
      assert.ok(result.box.y + result.box.height <= height + 1, template.id);
    }
  }
  assert.equal(engine.detectAspectRatioKey(1440, 1080), 'custom');
  const customSafe = engine.computeSafeZoneRect(1440, 1080);
  assert.ok(customSafe.width > 0 && customSafe.height > 0);
});

test('null and empty timestamps are never coerced into a real zero timestamp', () => {
  assert.equal(engine.sanitizeCaptionTimestamps({ start: null, end: 2 }).valid, false);
  assert.equal(engine.sanitizeCaptionTimestamps({ start: '', end: 2 }).valid, false);
  assert.equal(engine.resolveActiveCaptionAtTime([{ start: null, end: 2, text: 'bad' }], 0), null);
  const state = engine.resolveCaptionTimingState({
    text: 'measured only',
    start: 0,
    end: 3,
    words: [{ text: 'measured', start: null, end: null }]
  }, 1, engine.normalizeTemplateConfig(templates[0]).config);
  assert.equal(state.active, true);
  assert.equal(state.mode, 'sentence_fallback');
  assert.equal(state.activeWordIndex, -1);
});

test('word grouping preserves measured milliseconds and falls back to real seconds', () => {
  const skipped = [];
  const cue = engine.chunkWordsForTemplate([
    { id: 'a', text: 'first', startMs: null, endMs: null, start: 1.234, end: 1.5, timing_source: 'asr_word' },
    { id: 'b', text: 'second', startMs: 1500, endMs: 1750, start: 1.5, end: 1.75, timing_source: 'asr_word' },
    { id: 'c', text: 'untimed', startMs: null, endMs: null, start: null, end: null }
  ], templates.find(item => item.id === 'clean_word_drop'), {
    onSkip(word, index, reason) { skipped.push({ id: word.id, index, reason }); }
  });
  assert.equal(cue.length, 1);
  assert.equal(cue[0].startMs, 1234);
  assert.equal(cue[0].endMs, 1750);
  assert.deepEqual(cue[0].wordIds, ['a', 'b']);
  assert.deepEqual(cue[0].words.map(word => [word.startMs, word.endMs]), [[1234, 1500], [1500, 1750]]);
  assert.equal(skipped.length, 1);
  assert.equal(skipped[0].id, 'c');

  const noInventedTimes = engine.chunkWordsForTemplate([{ id: 'no-time', text: 'never invent' }], templates[0]);
  assert.deepEqual(noInventedTimes, []);
});

test('Studio V2 applies templates through one shared preview/export caption renderer', () => {
  const html = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
  assert.match(html, /js\/canonical-template-engine\.js/);
  assert.match(html, /id="templateGalleryGrid"/);
  assert.match(html, /id="btnApplyGalleryTemplate"/);
  assert.match(html, /GanaCanonicalTemplateEngine\.renderCaptionFrame\(ctx, w, h, t, c, templateConfig, true\)/);
  assert.match(html, /delete cue\.templateConfig/);
});

test('cue character budgets count Telugu grapheme clusters rather than UTF-16 code units', () => {
  const text = 'తెలుగు';
  const graphemes = engine.splitGraphemes(text).length;
  const template = {
    ...templates.find(item => item.id === 'clean_word_drop'),
    cueBudget: { maxWords: 3, maxLines: 2, maxChars: graphemes * 2 + 1, pauseBreakMs: 1000 }
  };
  const cues = engine.chunkWordsForTemplate([
    { id: 'te-a', text, startMs: 100, endMs: 300 },
    { id: 'te-b', text, startMs: 300, endMs: 500 }
  ], template);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].wordCount, 2);
});

test('Studio template inspector exposes measured-word regrouping through the canonical cue-budget engine', () => {
  const html = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
  assert.match(html, /id="btnRegroupWithTemplate"/);
  assert.match(html, /function regroupProjectUsingTemplate\(\)/);
  assert.match(html, /engine\.chunkWordsForTemplate\(wordEntries, selected\.templateConfig\)/);
  assert.match(html, /No captions were changed/);
  assert.match(html, /startMs === null \|\| endMs === null \|\| startMs < 0 \|\| endMs <= startMs/);
});

test('renderer build script regenerates its marked catalog from the JSON asset', () => {
  const builder = fs.readFileSync(path.join(root, 'scripts/build-canonical-template-engine.js'), 'utf8');
  const source = fs.readFileSync(path.join(root, 'js/canonical-template-engine.js'), 'utf8');
  assert.match(builder, /gana-v3-canonical-templates\.json/);
  assert.match(source, /BEGIN GENERATED CATALOG/);
  assert.match(source, /END GENERATED CATALOG/);
});
