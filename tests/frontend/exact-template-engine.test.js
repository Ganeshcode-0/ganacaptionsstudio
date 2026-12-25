'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const accuracy = require('../../js/caption-accuracy-engine');
global.GanaCaptionAccuracyEngine = accuracy;
const templates = require('../../js/exact-template-engine');
const fs = require('node:fs');
const path = require('node:path');
const repoRoot = path.resolve(__dirname, '../..');

const EXPECTED_TEMPLATE_IDS = [
  'sapphire_script_glow',
  'molten_gold_sparkle',
  'flame_dot_creator',
  'clean_word_drop',
  'clip5a_orange_3d_editorial',
  'clip6a_periwinkle_glow_stack',
  'clip6b_tri_layer_blue_sandwich',
  'clip7_condensed_slam_sequence',
  'clip8_violet_type_script',
  'ac_beast_vermilion_red',
  'ac_purple_glow',
  'ac_yellow_glow_bg',
  'ac_auto_cap_2_red',
  'ac_blockbuster',
  'ac_rose_love',
  'clip9_emerald_serif_editorial'
];

test('loads all 16 source templates with unique stable IDs', () => {
  assert.equal(templates.getAll().length, 16);
  assert.deepEqual(templates.getAll().map(item => item.id), EXPECTED_TEMPLATE_IDS);
  assert.equal(new Set(templates.getAll().map(item => item.id)).size, 16);
});

test('maps an actual caption phrase into three layers without dropping words', () => {
  const text = 'we can make premium captions in seconds';
  const template = templates.getById('sapphire_script_glow');
  const lines = templates.linesFor({ text }, template, 'english');
  assert.equal(lines.join(' ').replace(/\s+/g, ' ').trim(), text);
  assert.ok(lines[1].length > 0);
});

test('respects an explicit caption keyword index for the hero layer', () => {
  const template = templates.getById('molten_gold_sparkle');
  const lines = templates.linesFor({
    text: 'make every caption look premium',
    keywordIndex: 3
  }, template, 'english');
  assert.deepEqual(lines, ['make every caption', 'look', 'premium']);
});

test('supports word-level keyword markers when no keyword index exists', () => {
  const template = templates.getById('clip9_emerald_serif_editorial');
  const lines = templates.linesFor({
    text: 'the emerald style looks premium',
    words: [
      { text: 'the' },
      { text: 'emerald' },
      { text: 'style', isKeyword: true },
      { text: 'looks' },
      { text: 'premium' }
    ]
  }, template, 'english');
  assert.deepEqual(lines, ['the emerald', 'style', 'looks premium']);
});

test('creates template previews using the original multi-layer render function', () => {
  const html = templates.renderCardHtml(templates.getById('sapphire_script_glow'));
  assert.match(html, /k-c1-top/);
  assert.match(html, /k-c1-script/);
  assert.match(html, /sparkle-star/);
  assert.match(html, /Great Vibes/);
});

test('serializes the same multi-layer template into a canvas-export SVG frame', () => {
  const svg = templates.serializeSvg({
    id: 'caption-1',
    tplId: 'molten_gold_sparkle',
    text: 'audio muffle effect',
    start: 1,
    end: 3,
    x: 50,
    y: 52
  }, 1.5, 1080, 1920, { scriptMode: 'english' });

  assert.match(svg, /^<svg/);
  assert.match(svg, /foreignObject/);
  assert.match(svg, /k-c2-top/);
  assert.match(svg, /k-c2-gold/);
  assert.match(svg, /k-c2-eff/);
  assert.match(svg, /linear-gradient/);
});

test('escapes untrusted caption text before inserting it into template HTML', () => {
  const svg = templates.serializeSvg({
    tplId: 'ac_blockbuster',
    text: '<script>alert(1)</script> premium',
    start: 0,
    end: 2
  }, 0.5, 1080, 1920, {});
  assert.equal(svg.includes('<script>alert(1)</script>'), false);
  assert.ok(svg.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('does not claim unknown template IDs are renderable', () => {
  assert.equal(templates.has({ tplId: 'not-a-template' }), false);
  assert.equal(templates.serializeSvg({ tplId: 'not-a-template', text: 'x' }, 0, 1080, 1920), null);
});

test('standalone library and Studio renderer use the same 16 template IDs', () => {
  const libraryHtml = fs.readFileSync(path.join(repoRoot, 'template-library.html'), 'utf8');
  const start = libraryHtml.indexOf('const TEMPLATES = [');
  const end = libraryHtml.indexOf('let activeId', start);
  assert.ok(start >= 0 && end > start);
  const libraryIds = [...libraryHtml.slice(start, end).matchAll(/\bid:\s*'([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(libraryIds, EXPECTED_TEMPLATE_IDS);
});

test('Studio V2 uses the exact renderer for preview, selection and final video export', () => {
  const studioHtml = fs.readFileSync(path.join(repoRoot, 'studio-v2.html'), 'utf8');
  assert.match(studioHtml, /src="js\/exact-template-engine\.js"/);
  assert.match(studioHtml, /exactLibrary\.getAll\(\)/);
  assert.match(studioHtml, /exactLibrary\.createSceneElement\(c/);
  assert.match(studioHtml, /await exactLibrary\.drawToCanvas\(/);
  assert.match(studioHtml, /No inaccurate fallback video was saved/);
});


test('uses the shared millisecond frame evaluator for exact-template preview and export', () => {
  const template = templates.getById('sapphire_script_glow');
  const caption = {
    id: 'frame-test', templateId: 'sapphire_script_glow',
    startMs: 1000, endMs: 2200,
    start: 1, end: 2.2, text: 'one two',
    words: [{ text: 'one', startMs: 1000, endMs: 1400, timing_source: 'asr_word' }]
  };
  const frame = templates.getTemplateFrame(caption, template, 1.25, {});
  assert.equal(frame.active, true);
  assert.equal(frame.elapsedMs, 250);
  assert.equal(frame.activeWordIndex, 0);
  assert.equal(templates.serializeSvg(caption, 0.5, 1080, 1920), null);
  const svg = templates.serializeSvg(caption, 1.25, 1080, 1920);
  assert.ok(svg.includes('data-frame-ms="1250"'));
});

test('exposes shared optical measurement helpers for preview and export', () => {
  assert.equal(typeof templates.measureTemplateOptics, 'function');
  assert.equal(typeof templates.getTemplateFrame, 'function');
  const fallback = templates.measureTemplateOptics({}, templates.getById('sapphire_script_glow'), 220, 390, ['one', 'two', 'three']);
  assert.equal(fallback.scale, 1);
});
