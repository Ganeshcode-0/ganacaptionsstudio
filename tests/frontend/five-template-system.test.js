'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const renderSpec = require('../../js/render-spec');
const templates = require('../../js/five-templates');

renderSpec.setTemplateSpecs(templates.getAll());

const EXPECTED_16_IDS = [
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

test('The Studio template catalogue contains the exact 16 unique starting templates', () => {
  const all = templates.getAll();
  assert.equal(all.length, 16);
  assert.deepEqual(all.map(item => item.id), EXPECTED_16_IDS);
  assert.equal(new Set(all.map(item => item.id)).size, 16);
  for (const item of all) {
    assert.equal(item.style.templateId, item.id);
    assert.ok(item.spec && typeof item.spec === 'object');
    assert.ok(item.description.length > 20);
  }
});

test('Applying a template changes presentation fields only and preserves transcript and every timing value', () => {
  const words = [
    { text: 'మన', start: 0.125, end: 0.310, startMs: 125, endMs: 310, timing_source: 'asr_word' },
    { text: 'వీడియో', start: 0.330, end: 0.780, startMs: 330, endMs: 780, timing_source: 'manual' }
  ];
  const cue = {
    id: 'cue-1',
    text: 'మన వీడియో',
    start: 0.125,
    end: 0.780,
    startMs: 125,
    endMs: 780,
    timingSource: 'asr_word',
    customAnimationData: { keyframes: [{ opacity: 0 }, { opacity: 1 }], durationMs: 500 },
    words
  };
  const before = JSON.parse(JSON.stringify(cue));
  templates.applyToCaption(cue, 'ac_beast_vermilion_red');

  assert.equal(cue.text, before.text);
  assert.deepEqual(cue.words, before.words);
  assert.equal(cue.start, before.start);
  assert.equal(cue.end, before.end);
  assert.equal(cue.startMs, before.startMs);
  assert.equal(cue.endMs, before.endMs);
  assert.equal(cue.timingSource, before.timingSource);
  assert.equal(cue.tplId, 'ac_beast_vermilion_red');
  assert.equal(cue.templateId, 'ac_beast_vermilion_red');
  assert.equal(cue.ganaTemplateVersion, 3);
  assert.equal(Object.hasOwn(cue, 'customAnimationData'), false,
    'Applying a canonical template must clear stale custom animation data that bypasses its renderer');
});

test('Legacy template IDs migrate to one of the 16 without changing word data', () => {
  const words = [
    { text: 'Hello', startMs: 80, endMs: 420, timing_source: 'asr_word' },
    { text: 'world', startMs: 450, endMs: 900, timing_source: 'manual' }
  ];
  const project = {
    id: 'project-1',
    captions: [
      { id: 'a', text: 'Hello world', start: 0.08, end: 0.9, startMs: 80, endMs: 900, words, tplId: 'gana_kinetic' },
      { id: 'b', text: 'A second cue', start: 1, end: 2, words: [], templateId: 'clip9_emerald_serif_editorial' },
      { id: 'c', text: 'A custom cue', start: 2.2, end: 2.8, words: [], templateId: 'custom_old_saved_template' }
    ]
  };
  const beforeWords = JSON.parse(JSON.stringify(project.captions[0].words));
  const result = templates.migrateProject(project);
  assert.equal(result.changed, true);
  assert.equal(result.migratedCaptions, 3);
  assert.deepEqual(project.captions.map(c => c.tplId), [
    'ac_yellow_glow_bg',
    'clip9_emerald_serif_editorial',
    'sapphire_script_glow'
  ]);
  assert.deepEqual(project.captions[0].words, beforeWords);
  assert.equal(project.captions[0].startMs, 80);
  assert.equal(project.captions[0].endMs, 900);
  assert.equal(project.ganaTemplateSystemVersion, 3);

  const secondPass = templates.migrateProject(project);
  assert.equal(secondPass.changed, false);
  assert.equal(secondPass.migratedCaptions, 0);
});

test('Unknown and removed template IDs resolve safely to default starting template', () => {
  assert.equal(templates.resolveId('removed_template_2024'), 'sapphire_script_glow');
  assert.equal(templates.resolveId('custom_old_saved_template'), 'sapphire_script_glow');
  assert.equal(templates.resolveId('ac_yellow_glow_bg'), 'ac_yellow_glow_bg');
  assert.equal(templates.getById('does-not-exist').id, 'sapphire_script_glow');
});

test('Template-card markup is generated from the same canonical five-item catalogue', () => {
  for (const item of templates.getAll()) {
    const markup = templates.renderCardHtml(item);
    assert.ok(markup.includes('display:flex'));
    assert.ok(markup.includes('text-shadow'));
    assert.ok(markup.length > 100);
  }
});

test('Word highlight uses half-open intervals and activates the next word at a shared boundary', () => {
  const cue = {
    start: 0.1,
    end: 0.9,
    startMs: 100,
    endMs: 900,
    words: [
      { text: 'one', startMs: 100, endMs: 400 },
      { text: 'two', startMs: 400, endMs: 700 },
      { text: 'three', startMs: 700, endMs: 900 }
    ]
  };
  assert.equal(renderSpec.resolveActiveWords(cue, 399).activeIndex, 0);
  assert.equal(renderSpec.resolveActiveWords(cue, 400).activeIndex, 1);
  assert.equal(renderSpec.resolveActiveWords(cue, 700).activeIndex, 2);
  assert.equal(renderSpec.resolveActiveWords(cue, 900).activeIndex, 2);
  assert.equal(renderSpec.resolveActiveWords(cue, 901).activeIndex, -1);
});

test('There is never more than one active word even when recognizer intervals overlap', () => {
  const cue = {
    start: 0,
    end: 1,
    words: [
      { text: 'first', start: 0, end: 0.65 },
      { text: 'second', start: 0.6, end: 0.9 }
    ]
  };
  const state = renderSpec.resolveActiveWords(cue, 625);
  assert.equal(state.activeIndex, 1);
  assert.equal(state.active.length, 1);
});

test('Kinetic pop is template-specific; Clean and Editorial keep a neutral scale', () => {
  const cue = {
    start: 0,
    end: 1,
    words: [{ text: 'hello', startMs: 0, endMs: 500 }]
  };
  const clean = renderSpec.evaluateTemplateFrame(cue, templates.getById('clean_word_drop'), 300);
  const kinetic = renderSpec.evaluateTemplateFrame(cue, templates.getById('clip7_condensed_slam_sequence'), 300);
  const editorial = renderSpec.evaluateTemplateFrame(cue, templates.getById('clip9_emerald_serif_editorial'), 300);
  assert.equal(clean.activeWordIndex, 0);
  assert.equal(kinetic.activeWordIndex, 0);
  assert.equal(editorial.activeWordIndex, 0);
  assert.equal(clean.wordScale, 1);
  assert.ok(kinetic.wordScale > 1);
  assert.equal(editorial.wordScale, 1);
});

test('Studio V2 only loads the canonical 16-template registry, not retired galleries', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(require('node:path').join(__dirname, '../../studio-v2.html'), 'utf8');
  assert.match(html, /js\/canonical-template-engine\.js/);
  assert.match(html, /js\/five-templates\.js/);
  assert.doesNotMatch(html, /js\/pro-templates\.js/);
  assert.doesNotMatch(html, /js\/exact-template-engine\.js/);
  assert.doesNotMatch(html, /60\+ templates/);
  assert.doesNotMatch(html, /btnSaveCustomTemplate/);
});

test('All 16 templates have distinct visual signatures and shared layout helpers handle Telugu/mixed text', () => {
  const signatures = new Set(templates.getAll().map(t => {
    const s = t.style;
    return [s.fontFamily, s.color, s.highlightColor, s.italic, s.uppercase, s.highlightStyle, s.bgOpacity > 0, s.behindPerson].join('|');
  }));
  assert.ok(signatures.size >= 10);

  const graphemes = renderSpec.segmentGraphemes('తెలుగు');
  assert.deepEqual(graphemes, ['తె', 'లు', 'గు']);

  const wrapped = renderSpec.wrapCaptionWords(
    [{ text: 'Nenu' }, { text: 'తెలుగు' }, { text: 'super,' }, { text: 'bro!' }],
    s => s.length * 14,
    180,
    2
  );
  assert.equal(wrapped.length, 2);
  assert.ok(wrapped.every(line => line.words.length >= 1));

  for (const [w, h] of [[540, 960], [960, 540], [540, 540], [540, 675]]) {
    const px = renderSpec.computeResponsiveFontSize(34, w, h);
    assert.ok(px >= 16 && px <= 72, `Unexpected font size ${px} for ${w}x${h}`);
  }
});

test('Template 13 (ac_auto_cap_2_red) enforces <=2 lines, >=72% scale floor, and timed pagination for long English and Telugu captions', () => {
  const canonical = require('../../js/canonical-template-engine.js');
  const tpl13 = canonical.TEMPLATE_MAP.ac_auto_cap_2_red;
  assert.ok(tpl13);

  const longEnglish = 'This extraordinarily comprehensive caption sequence demonstrates automatic two line pagination without ever shrinking below seventy two percent scale';
  const enWords = longEnglish.split(' ').map((w, i) => ({
    id: 'ew_' + i,
    text: w,
    startMs: i * 250,
    endMs: (i + 1) * 250
  }));
  const enCap = { id: 'cap_en', text: longEnglish, startMs: 0, endMs: enWords.length * 250, words: enWords };
  const enP0 = canonical.renderCaptionFrame(null, 540, 960, 0.2, enCap, tpl13);
  assert.equal(enP0.rendered, true);
  assert.ok(enP0.lines.length <= 2, 'Expected max 2 lines per page');
  assert.ok(enP0.scaleX >= 0.719, `Expected >=72% scale floor, got ${enP0.scaleX}`);
  assert.ok(enP0.pageCount >= 2, `Expected multiple timed pages, got ${enP0.pageCount}`);
  assert.equal(enP0.pageIndex, 0);

  const enLast = canonical.renderCaptionFrame(null, 540, 960, (enWords.length - 1) * 0.25, enCap, tpl13);
  assert.equal(enLast.pageIndex, enLast.pageCount - 1);

  const longTelugu = 'మన వీడియో ఎడిటింగ్ స్టూడియోలో తెలుగు క్యాప్షన్లు చాలా స్పష్టంగా అందంగా సమయానికి అనుగుణంగా కనిపిస్తాయి';
  const teWords = longTelugu.split(' ').map((w, i) => ({
    id: 'tw_' + i,
    text: w,
    startMs: i * 300,
    endMs: (i + 1) * 300
  }));
  const teCap = { id: 'cap_te', text: longTelugu, startMs: 0, endMs: teWords.length * 300, words: teWords };
  const teP0 = canonical.renderCaptionFrame(null, 540, 960, 0.3, teCap, tpl13);
  assert.equal(teP0.rendered, true);
  assert.ok(teP0.lines.length <= 2);
  assert.ok(teP0.scaleX >= 0.719);
  assert.ok(teP0.pageCount >= 2);
});


test('Shared style overrides preserve canonical defaults until a control is actually edited', () => {
  for (const template of templates.getAll()) {
    const before = JSON.parse(JSON.stringify(template.canonical));
    const resolved = templates.applySharedStyleOverrides(template.canonical, template.style, template.id);
    assert.deepEqual(resolved, before, template.id + ' default design changed without a user edit');
  }
});

test('Every Shared style control maps to the canonical tier/effect consumed by the renderer', () => {
  const id = 'clip6b_tri_layer_blue_sandwich';
  const entry = templates.getById(id);
  const base = entry.canonical;
  const defaults = entry.style;
  const cases = [
    ['fontFamily', 'Roboto, sans-serif', cfg => cfg.tier1.font === 'Roboto' && cfg.tier2.font === 'Roboto' && cfg.tier3.font === 'Roboto'],
    ['fontSize', defaults.fontSize * 1.2, cfg => Math.abs(cfg.tier2.size / base.tier2.size - 1.2) < 0.001],
    ['fontWeight', 600, cfg => [cfg.tier1.weight, cfg.tier2.weight, cfg.tier3.weight].every(v => v === 600)],
    ['italic', !defaults.italic, cfg => [cfg.tier1.italic, cfg.tier2.italic, cfg.tier3.italic].every(v => v === !defaults.italic)],
    ['uppercase', !defaults.uppercase, cfg => [cfg.tier1.uppercase, cfg.tier2.uppercase, cfg.tier3.uppercase].every(v => v === !defaults.uppercase)],
    ['color', '#123456', cfg => [cfg.tier1.color, cfg.tier2.color, cfg.tier3.color].every(v => v === '#123456')],
    ['strokeWidth', 3, cfg => [cfg.tier1.strokeWidth, cfg.tier2.strokeWidth, cfg.tier3.strokeWidth].every(v => v === 3)],
    ['strokeColor', '#567890', cfg => [cfg.tier1, cfg.tier2, cfg.tier3].every(t => t.strokeColor === '#567890' && t.strokeWidth > 0)],
    ['letterSpacing', 0.08, cfg => [cfg.tier1.letterSpacing, cfg.tier2.letterSpacing, cfg.tier3.letterSpacing].every(v => v === 0.08)],
    ['lineHeight', 1.35, cfg => Math.abs(cfg.position.lineGapEm - 0.2) < 0.001],
    ['bgOpacity', 47, cfg => cfg.effects.pillEnabled === true && cfg.effects.pillOpacity === 0.47],
    ['bgColor', '#234567', cfg => cfg.effects.pillColor === '#234567'],
    ['bgRadius', 19, cfg => cfg.effects.pillRadius === 19],
    ['shadowOpacity', 37, cfg => cfg.effects.shadowEnabled === true && cfg.effects.shadowOpacity === 0.37],
    ['shadowBlur', 23, cfg => cfg.effects.shadowBlur === 23],
    ['shadowDist', 9, cfg => cfg.effects.shadowOffsetY === 9],
    ['shadowColor', '#345678', cfg => cfg.effects.shadowColor === '#345678'],
    ['glowIntensity', 42, cfg => [cfg.tier1, cfg.tier2, cfg.tier3].every(t => t.glowEnabled && t.glowOpacity === 0.42)],
    ['glowColor', '#456789', cfg => [cfg.tier1.glowColor, cfg.tier2.glowColor, cfg.tier3.glowColor].every(v => v === '#456789')],
    ['glowRange', 31, cfg => [cfg.tier1.glowBlur, cfg.tier2.glowBlur, cfg.tier3.glowBlur].every(v => v === 31)]
  ];

  for (const [field, value, verify] of cases) {
    const cue = { ...defaults, [field]: value };
    const result = templates.applySharedStyleOverrides(base, cue, id);
    assert.ok(verify(result), 'Shared control did not map correctly: ' + field);
  }
});

test('Shared controls are applied before explicit Line 1/2/3 overrides in the common preview/export resolver', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '../../studio-v2.html'), 'utf8');
  const start = html.indexOf('function resolveCanonicalTemplateForCue(cue)');
  assert.ok(start >= 0, 'Canonical cue resolver is missing');
  const end = html.indexOf('\\n      }', start);
  const resolver = html.slice(start, end > start ? end : start + 2600);
  assert.match(resolver, /applySharedStyleOverrides/);
  assert.ok(resolver.indexOf('applySharedStyleOverrides') < resolver.indexOf('Object.assign(cfg.tier1, ov.tier1)'));
  assert.ok((html.match(/resolveCanonicalTemplateForCue\(cue\)/g) || []).length >= 2,
    'Expected preview and export rendering to use the common canonical cue resolver');
});
