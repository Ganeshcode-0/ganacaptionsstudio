'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
require('../../js/render-spec');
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

test('exact template preview/export markup highlights the same active word using ms timing', () => {
  const caption = {
    id: 'timed-caption',
    tplId: 'clip5a_orange_3d_editorial',
    text: 'we make magic',
    start: 0,
    end: 1,
    x: 50,
    y: 55,
    words: [
      { text: 'we', startMs: 0, endMs: 180, timing_source: 'asr_word' },
      { text: 'make', startMs: 200, endMs: 470, timing_source: 'asr_word' },
      { text: 'magic', startMs: 500, endMs: 950, timing_source: 'asr_word' }
    ]
  };
  const svg = templates.serializeSvg(caption, 0.3, 1080, 1920, { scriptMode: 'english' });
  assert.match(svg, /data-active-word-index="1"/);
  assert.match(svg, /class="gana-active-word" data-word-index="1"/);
  assert.match(svg, /background:#F97316/);
  assert.match(svg, /transform:scale\(1\.0?\d*\)/);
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

test('standalone library loads the same canonical five-template catalogue as Studio V2', () => {
  const libraryHtml = fs.readFileSync(path.join(repoRoot, 'template-library.html'), 'utf8');
  const fiveTemplates = require('../../js/five-templates');
  const ids = fiveTemplates.getAll().map(item => item.id);
  assert.deepEqual(ids, ['gana_clean', 'gana_kinetic', 'gana_editorial', 'gana_podcast', 'gana_cinematic_depth']);
  assert.match(libraryHtml, /src="js\/five-templates\.js"/);
  assert.match(libraryHtml, /library\?\.getAll\?\.\(\)/);
  assert.doesNotMatch(libraryHtml, /sapphire_script_glow|molten_gold_sparkle|clip5a_orange_3d_editorial/);
});

test('Studio V2 uses the canonical frame evaluator for preview and canvas export', () => {
  const studioHtml = fs.readFileSync(path.join(repoRoot, 'studio-v2.html'), 'utf8');
  assert.match(studioHtml, /src="js\/render-spec\.js"/);
  assert.match(studioHtml, /src="js\/five-templates\.js"/);
  assert.match(studioHtml, /accuracy\.evaluateProjectFrame\(project/);
  assert.match(studioHtml, /window\.GanaRenderSpec\?\.evaluateProjectFrame\?\.\(proj, timeMs/);
  assert.match(studioHtml, /renderCaptionCueToCanvas\(ctx, renderCue, t, w, h\)/);
  assert.match(studioHtml, /window\.__ganaRenderCaptionToCanvas/);
  assert.doesNotMatch(studioHtml, /src="js\/exact-template-engine\.js"/);
});
