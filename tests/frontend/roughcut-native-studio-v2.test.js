'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const entry = fs.readFileSync(path.join(root, 'js', 'roughcut-studio-v2.js'), 'utf8');

test('Studio V2 Rough Cut route provides a dedicated footage and script setup before editing', () => {
  assert.match(entry, /mountNativeRoughCutWorkspace/);
  assert.match(entry, /id="rcSetupFiles" type="file"[^>]*multiple/);
  assert.match(entry, /id="rcSetupScript"/);
  assert.match(entry, /id="rcSetupScriptFile" type="file"/);
  assert.match(entry, /id="rcSetupContinue"/);
  assert.match(entry, /rcLocalAnalyzeFileInput/);
  assert.match(entry, /rcScriptTextarea/);
  assert.match(entry, /rc-editing/);
});

test('Rough Cut route keeps caption export controls out of its workspace shell', () => {
  assert.match(entry, /btnOpenExport/);
  assert.match(entry, /qualitySelect/);
  assert.match(entry, /ganaNativeRoughCutStyles/);
  assert.match(entry, /rcMultiTrackContainer/);
  assert.match(entry, /rcRightWorkbenchTabs/);
  assert.doesNotMatch(entry, /workspaceCaptionStudio.*appendChild\(roughCutRoot\)/);
});
