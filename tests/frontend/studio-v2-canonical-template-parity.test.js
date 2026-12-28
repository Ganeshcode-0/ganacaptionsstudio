'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const engine = require('../../js/canonical-template-engine.js');

const root = path.join(__dirname, '../..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'assets/templates/gana-template-catalog.v3.json'), 'utf8'));
const studio = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
const renderSpec = fs.readFileSync(path.join(root, 'js/render-spec.js'), 'utf8');

test('the supplied JSON catalogue and canonical engine expose matching template IDs', () => {
  assert.ok(Array.isArray(catalog));
  assert.deepEqual(catalog.map(item => item.id), engine.STARTING_TEMPLATES_16.map(item => item.id));
  assert.equal(new Set(catalog.map(item => item.id)).size, catalog.length);
  for (const item of catalog) {
    assert.ok(item.name);
    assert.ok(item.position && item.tier1 && item.tier2 && item.tier3);
    assert.ok(item.motion && item.cueBudget);
  }
});

test('live stage preview and export share the canonical Canvas renderer', () => {
  assert.match(studio, /captionBehindTemplateCanvas/);
  assert.match(studio, /captionFrontTemplateCanvas/);
  assert.match(studio, /function renderCanonicalCaptionCue/);
  assert.match(studio, /renderCanonicalCaptionCue\(templateContext, renderCue, state\.currentTime, renderWidth, renderHeight\)/);
  assert.match(studio, /if \(renderCanonicalCaptionCue\(ctx, c, t, w, h\)\) return;/);
  assert.doesNotMatch(studio, /GanaExactTemplateLibrary/);
});

test('the retired premium JSON registry is no longer requested', () => {
  assert.match(renderSpec, /assets\/templates\/gana-template-catalog\.v3\.json/);
  assert.doesNotMatch(renderSpec, /premium_templates\.json/);
});
