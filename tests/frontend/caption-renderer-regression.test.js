'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const renderSpec = require('../../js/render-spec');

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

test('generic caption frame exposes deterministic active-word timing', () => {
  const cue = {
    startMs: 0,
    endMs: 1000,
    words: [{ text: 'word', startMs: 100, endMs: 600 }]
  };
  const atStart = renderSpec.evaluateCaptionFrame(cue, 100);
  const during = renderSpec.evaluateCaptionFrame(cue, 150);
  const settled = renderSpec.evaluateCaptionFrame(cue, 400);

  assert.equal(atStart.activeWordIndex, 0);
  assert.equal(during.activeWordIndex, 0);
  assert.equal(during.wordProgress > 0, true);
  assert.equal(during.wordOpacity, 1);
  assert.equal(settled.wordOpacity, 1);
  assert.equal(settled.wordScale, 1);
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

test('Studio V2 loads the canonical JSON template engine without legacy registries', () => {
  const html = fs.readFileSync(path.join(__dirname, '../../studio-v2.html'), 'utf8');
  assert.ok(html.includes('GanaCanonicalTemplateEngine'));
  assert.ok(html.includes('js/canonical-template-engine.js'));
  assert.ok(html.includes('gana-template-catalog.v3.json'));
  for (const retired of ['EXACT_MATCH_CARDS', 'GanaFiveTemplates', 'GanaExactTemplateLibrary', 'five-templates.js', 'exact-template-engine.js']) {
    assert.equal(html.includes(retired), false, 'Studio V2 still loads retired registry ' + retired);
  }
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
