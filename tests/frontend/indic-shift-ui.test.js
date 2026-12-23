'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');

test('Studio exposes Indic Shift as a separate authenticated text-analysis tool', () => {
  const html = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
  const script = fs.readFileSync(path.join(root, 'js', 'indic-shift-tool.js'), 'utf8');

  assert.ok(html.includes('id="btnOpenIndicShift"'));
  assert.ok(html.includes('id="modalIndicShift"'));
  assert.ok(html.includes('id="indicShiftText"'));
  assert.ok(html.includes('id="indicShiftModel"'));
  assert.ok(html.includes('js/indic-shift-tool.js'));

  assert.ok(script.includes('/api/indic-shift/analyze'));
  assert.ok(script.includes('auth.getAccessToken'));
  assert.ok(script.includes('auth.refreshSession'));
  assert.ok(script.includes('exactRoundTrip'));
  assert.ok(script.includes('does not change transcription accuracy'));
});
