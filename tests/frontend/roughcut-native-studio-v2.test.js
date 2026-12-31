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

test('Rough Cut uploads source footage in bounded authenticated chunks and saves a cloud manifest', () => {
  const workflow = fs.readFileSync(path.join(root, 'js', 'workflows-ui.js'), 'utf8');
  assert.match(workflow, /assets\/resumable-init/);
  assert.match(workflow, /assets\/chunk/);
  assert.match(workflow, /X-Upload-Session-Id/);
  assert.match(workflow, /Content-Range/);
  assert.match(workflow, /assets\/session/);
  assert.match(workflow, /assets:\s*uploadedAssets/);
  assert.match(workflow, /\/manifest/);
  assert.match(workflow, /persistRoughCutProjectToCentralDrive/);
});
