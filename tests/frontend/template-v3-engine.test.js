'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engine = require('../../js/canonical-template-engine.js');

const catalog = JSON.parse(fs.readFileSync(
  path.join(__dirname, '../../assets/templates/gana-template-catalog.v3.json'),
  'utf8'
));
engine.setTemplateCatalog(catalog);

function makeContext() {
  const gradient = { addColorStop() {} };
  return {
    globalAlpha: 1, font: '', textAlign: 'center', textBaseline: 'middle',
    fillStyle: '#fff', strokeStyle: '#000', lineWidth: 1,
    shadowColor: 'transparent', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, setTransform() {},
    measureText(value) { return { width: Array.from(String(value)).length * 12 }; },
    fillText() {}, strokeText() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    arc() {}, arcTo() {}, fill() {}, stroke() {}, rect() {}, clip() {},
    createLinearGradient() { return gradient; }
  };
}

test('JSON catalog loads as the only runtime template registry', () => {
  assert.equal(engine.isTemplateCatalogLoaded(), true);
  assert.equal(engine.STARTING_TEMPLATES.length, catalog.length);
  assert.deepEqual(engine.STARTING_TEMPLATES.map(t => t.id), catalog.map(t => t.id));
  assert.equal(new Set(engine.STARTING_TEMPLATES.map(t => t.id)).size, catalog.length);
});

test('normalization preserves every supplied design property and cue budget', () => {
  for (const source of catalog) {
    const { config, warnings } = engine.normalizeTemplateConfig(source);
    assert.deepEqual(warnings, [], source.id + ' emitted normalization warnings');
    for (const key of ['position', 'tier1', 'tier2', 'tier3', 'effects', 'motion', 'timing', 'cueBudget']) {
      assert.deepEqual(config[key], source[key], source.id + ': ' + key + ' changed during normalization');
    }
  }
});

test('custom cue budgets survive normalization and control cue chunking', () => {
  const custom = {
    ...catalog[0],
    cueBudget: { maxWords: 2, maxLines: 2, maxChars: 18, pauseBreakMs: 500 }
  };
  const normalized = engine.normalizeTemplateConfig(custom).config;
  assert.deepEqual(engine.getTemplateCueBudget(normalized), custom.cueBudget);
  const words = ['alpha', 'beta', 'gamma'].map((text, index) => ({
    id: 'w' + index, text, startMs: index * 400, endMs: index * 400 + 300,
    timing_source: 'asr_word', confidence: 0.9
  }));
  const cues = engine.chunkWordsForTemplate(words, normalized);
  assert.equal(cues.length, 2);
  assert.deepEqual(cues.map(c => c.wordCount), [2, 1]);
  assert.equal(cues[0].words[0].timing_source, 'asr_word');
  assert.equal(cues[0].words[0].confidence, 0.9);
  assert.equal(cues[0].startMs, 0);
  assert.equal(cues[1].endMs, 1100);
});

test('millisecond cue and word timings are accepted without fabricated timings', () => {
  const cue = {
    startMs: 1000, endMs: 3000, text: 'one two',
    words: [
      { text: 'one', startMs: 1000, endMs: 1700 },
      { text: 'two', startMs: 1700, endMs: 2400 }
    ]
  };
  const state = engine.resolveCaptionTimingState(cue, 1.9, catalog[0]);
  assert.equal(state.active, true);
  assert.equal(state.mode, 'word');
  assert.equal(state.activeWordIndex, 1);
  assert.equal(engine.resolveActiveCaptionAtTime([cue], 1.5), cue);
  assert.equal(engine.resolveActiveCaptionAtTime([cue], 3.2), null);
  assert.equal(engine.sanitizeCaptionTimestamps(cue).duration, 2);
  const unmeasured = engine.resolveCaptionTimingState(
    { ...cue, words: [{ text: 'unmatched' }] }, 1.5, catalog[0]
  );
  assert.equal(unmeasured.mode, 'sentence_fallback');
  assert.equal(unmeasured.activeWordIndex, -1);
});

test('two-beat layout switches using the real cue duration without placeholder words', () => {
  const template = catalog.find(t => t.layoutMode === 'slam2beat');
  const ctx = makeContext();
  const cue = { startMs: 0, endMs: 1000, text: 'FIRST / SECOND' };
  const first = engine.renderCaptionFrame(ctx, 390, 690, 0.2, cue, template);
  const second = engine.renderCaptionFrame(ctx, 390, 690, 0.8, cue, template);
  assert.ok(first.lines.join(' ').includes('FIRST'));
  assert.ok(second.lines.join(' ').includes('SECOND'));
  assert.equal(second.lines.join(' ').includes('LOGO'), false);
  const single = { startMs: 0, endMs: 1000, text: 'ONLY REAL WORDS' };
  const later = engine.renderCaptionFrame(ctx, 390, 690, 0.8, single, template);
  assert.equal(later.rendered, true);
  assert.equal(later.lines.join(' '), 'ONLY REAL WORDS');
});

test('every supplied design renders at all supported aspect ratios with English and Telugu', () => {
  const ratios = [[390, 690], [690, 390], [500, 500], [432, 540]];
  const samples = ['English caption words', 'తెలుగు పదాలు ఎలా ఉన్నాయి'];
  for (const template of catalog) {
    for (const [width, height] of ratios) {
      for (const text of [template.sampleText, ...samples]) {
        const tokens = text.replace(/\n/g, ' ').split(/\s+/).filter(Boolean);
        const cue = {
          startMs: 0, endMs: 4000, text,
          words: tokens.map((word, index) => ({
            text: word, startMs: index * 450, endMs: index * 450 + 400,
            timing_source: 'asr_word'
          }))
        };
        const result = engine.renderCaptionFrame(makeContext(), width, height, 0.8, cue, template);
        assert.equal(result.rendered, true, template.id + ' failed at ' + width + 'x' + height + ' for ' + text);
        assert.ok(result.box && result.box.width > 0 && result.box.height > 0);
      }
    }
  }
});


test('Studio V2 binds template selection to the same renderer used for preview and export', () => {
  const studio = fs.readFileSync(path.join(__dirname, '../../studio-v2.html'), 'utf8');
  assert.match(studio, /<script src="js\/canonical-template-engine\.js"><\/script>/);
  assert.match(studio, /templateEngine\.renderCaptionFrame\(ctx, w, h, t, c, templateConfig\)/);
  assert.match(studio, /id="btnApplyTemplateSelected"/);
  assert.match(studio, /id="btnApplyTemplateAll"/);
  assert.match(studio, /function applyTemplateToSelectedCaption\(\)/);
  assert.match(studio, /function applyTemplateToAllCaptions\(\)/);
  assert.match(studio, /function updateSelectedTemplateConfig\(mutator\)/);
  const renderCalls = studio.match(/renderCaptionCueToCanvas\(/g) || [];
  assert.ok(renderCalls.length >= 3, 'preview and export must both call the shared cue renderer');
  assert.match(studio, /project\.selectedTemplateId = config\.id/);
  assert.ok(studio.includes('caption.templateConfig = JSON.parse(JSON.stringify(config))'));
});


test('template cue formatting respects the JSON line budget', () => {
  const template = catalog[0];
  const config = engine.normalizeTemplateConfig({
    ...template,
    cueBudget: { maxWords: 4, maxLines: 2, maxChars: 40, pauseBreakMs: 400 }
  }).config;
  const formatted = engine.formatCueTextForTemplate(['one', 'two', 'three', 'four'], config);
  assert.equal(formatted.split('\n').length, 2);
  assert.equal(formatted.replace(/\n/g, ' '), 'one two three four');
});

test('live auto-caption grouping uses the selected JSON template cue budget', () => {
  const studio = fs.readFileSync(path.join(__dirname, '../../studio-v2.html'), 'utf8');
  assert.match(studio, /function groupTranscriptSegments\(segments, wordsPerCue, scriptMode, templateConfig = null\)/);
  assert.match(studio, /engine\.getTemplateCueBudget\(templateConfig\)/);
  assert.match(studio, /budget\.pauseBreakMs/);
  assert.match(studio, /budget\.maxChars/);
  assert.match(studio, /engine\.formatCueTextForTemplate/);
  assert.match(studio, /selectedTemplateForTranscription \|\| null/);
});
