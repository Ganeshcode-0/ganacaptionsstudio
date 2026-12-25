'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const renderSpec = require('../../js/render-spec');
const templates = require('../../js/five-templates');

renderSpec.setTemplateSpecs(templates.getAll());

test('legacy JSON template loading cannot overwrite canonical five-template specifications', async () => {
  await renderSpec.loadTemplateSpecs('memory://legacy-template-catalogue', async () => ({
    ok: true,
    json: async () => ({
      templates: [
        { id: 'gana_clean', spec: { animation: { type: 'legacy-overwrite' }, safeZone: { left: 0 } } },
        { id: 'legacy_compat_template', spec: { animation: { type: 'legacy-only' } } }
      ]
    })
  }));

  assert.equal(renderSpec.getTemplateSpec('gana_clean').animation.type, 'none');
  assert.equal(renderSpec.getTemplateSpec('gana_clean').safeZone.left, 6);
  assert.equal(renderSpec.getTemplateSpec('legacy_compat_template').animation.type, 'legacy-only');
});

test('touching caption intervals render only the next caption at their shared boundary', () => {
  const first = { id: 'first', startMs: 0, endMs: 1000, text: 'first' };
  const second = { id: 'second', startMs: 1000, endMs: 2000, text: 'second' };
  const project = { captions: [first, second] };
  const before = renderSpec.evaluateProjectFrame(project, 999);
  const boundary = renderSpec.evaluateProjectFrame(project, 1000);
  const after = renderSpec.evaluateProjectFrame(project, 1001);

  assert.deepEqual(before.active.map(entry => entry.cue.id), ['first']);
  assert.deepEqual(boundary.active.map(entry => entry.cue.id), ['second']);
  assert.deepEqual(after.active.map(entry => entry.cue.id), ['second']);
});

test('caption boundary helper is half-open while the legacy closed helper remains available', () => {
  assert.equal(renderSpec.isInHalfOpenInterval(999, 0, 1000), true);
  assert.equal(renderSpec.isInHalfOpenInterval(1000, 0, 1000), false);
  assert.equal(renderSpec.isInClosedInterval(1000, 0, 1000), true);
});

test('safe-zone placement clamps caption bounds and scales oversized content', () => {
  const safe = { left: 10, right: 10, top: 20, bottom: 20 };
  const placement = renderSpec.clampCenterToSafeZone(20, 980, 900, 900, 1000, 1000, safe);

  assert.ok(placement.x >= placement.left);
  assert.ok(placement.x <= 1000 - placement.right);
  assert.ok(placement.y >= placement.top);
  assert.ok(placement.y <= 1000 - placement.bottom);
  assert.ok(placement.scale < 1);
  assert.equal(placement.maxWidth, 800);
  assert.equal(placement.maxHeight, 600);
});

test('word_fade template behavior exposes deterministic active-word opacity', () => {
  const cue = {
    startMs: 0,
    endMs: 1000,
    words: [{ text: 'fade', startMs: 100, endMs: 600 }]
  };
  const spec = {
    animation: { type: 'word_fade', entryMs: 120, exitMs: 90 },
    safeZone: { left: 6, right: 6, top: 12, bottom: 16 }
  };
  const atStart = renderSpec.evaluateTemplateFrame(cue, spec, 100);
  const during = renderSpec.evaluateTemplateFrame(cue, spec, 150);
  const settled = renderSpec.evaluateTemplateFrame(cue, spec, 400);

  assert.equal(atStart.wordOpacity, 0);
  assert.ok(during.wordOpacity > 0 && during.wordOpacity < 1);
  assert.equal(settled.wordOpacity, 1);
});

test('Podcast speaker labels are resolved from explicit names or speaker IDs', () => {
  assert.equal(renderSpec.getSpeakerLabel({ speakerName: 'Ganesh' }), 'Ganesh');
  assert.equal(renderSpec.getSpeakerLabel({ speakerId: 2 }), 'Speaker 2');
  assert.equal(renderSpec.getSpeakerLabel({ speakerLabel: 'Host' }), 'Host');
  assert.equal(renderSpec.getSpeakerLabel({ text: 'No diarization' }), null);
});

test('Studio V2 applies safe zones, active word opacity, and speaker labels in preview and export paths', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../studio-v2.html'), 'utf8');
  assert.match(html, /function applyDomCaptionSafeZone/);
  assert.match(html, /applyDomCaptionSafeZone\(element, renderCue, frameState\?\.safeZone/);
  assert.match(html, /frameState\?\.wordOpacity/);
  assert.match(html, /getSpeakerLabel/);
  assert.match(html, /clampCenterToSafeZone/);
  assert.match(html, /frameState\.wordOpacity/);
});

test('Studio V2 no longer contains a competing ten-item template registry', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../studio-v2.html'), 'utf8');
  assert.doesNotMatch(html, /EXACT_MATCH_CARDS/);
  assert.match(html, /GanaFiveTemplates/);
});

test('Template library presents only the canonical five-template catalogue', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../template-library.html'), 'utf8');
  assert.match(html, /Five focused caption styles/);
  assert.match(html, /library\?\.getAll\?\.\(\)/);
  assert.doesNotMatch(html, /sapphire_script_glow|molten_gold_sparkle|clip5a_orange_3d_editorial/);
  assert.doesNotMatch(html, /Exported all 16/);
});

test('retired legacy editor redirects to Studio V2', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../legacy-studio.html'), 'utf8');
  assert.match(html, /location\.replace\('studio-v2\.html'\)/);
});

test('syntax-check package script runs the per-file checker', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'));
  const script = fs.readFileSync(path.join(__dirname, '../../scripts/syntax-check.js'), 'utf8');
  assert.equal(pkg.scripts['syntax-check'], 'node scripts/syntax-check.js');
  assert.match(script, /spawnSync\(process\.execPath, \['--check', file\]/);
  assert.match(script, /collectJavaScriptFiles/);
});
