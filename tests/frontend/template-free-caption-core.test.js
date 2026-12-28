'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const render = require('../../js/render-spec.js');

const root = path.resolve(__dirname, '../..');

test('Studio V2 loads the JSON-backed canonical template engine without legacy renderers', () => {
  const html = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
  assert.match(html, /<script src="js\\/canonical-template-engine\\.js"><\\/script>/);
  assert.match(html, /assets\\/templates\\/gana-template-catalog\\.v3\\.json/);
  assert.match(html, /id="templatePickerSelect"/);
  assert.match(html, /id="btnApplyTemplateSelected"/);
  assert.match(html, /function applyTemplateToSelectedCaption\\(\\)/);
  assert.match(html, /function applyTemplateToAllCaptions\\(\\)/);
  for (const retired of [
    'five-templates.js',
    'exact-template-engine.js',
    'GanaFiveTemplates',
    'GanaExactTemplateLibrary',
    'data-apply-tpl',
    'templateCardGrid'
  ]) {
    assert.equal(html.includes(retired), false, 'Studio V2 still references retired renderer ' + retired);
  }
  assert.match(html, /function getDefaultCaptionStyle\\(text\\)/);
  assert.match(html, /getDefaultCaptionStyle\\(txt\\)/);
});

test('generic caption timing still works without any template registry', () => {
  const cue = {
    id: 'caption-1',
    text: 'hello world',
    startMs: 100,
    endMs: 900,
    words: [
      { id: 'w1', text: 'hello', startMs: 100, endMs: 450 },
      { id: 'w2', text: 'world', startMs: 450, endMs: 900 }
    ]
  };
  const first = render.evaluateCaptionFrame(cue, 300);
  const second = render.evaluateCaptionFrame(cue, 450);
  assert.equal(first.cueActive, true);
  assert.equal(first.activeWordIndex, 0);
  assert.equal(second.activeWordIndex, 1);
  assert.equal(first.wordScale, 1);
  assert.equal(second.wordOpacity, 1);
  assert.equal(render.evaluateProjectFrame({ captions: [cue] }, 450).active.length, 1);
});
