'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const entry = fs.readFileSync(path.join(root, 'js', 'roughcut-studio-v2.js'), 'utf8');
const workflow = fs.readFileSync(path.join(root, 'js', 'workflows-ui.js'), 'utf8');

test('Rough Cut reuses the existing Studio V2 editor shell and inspector', () => {
  assert.match(entry, /getElementById\('editorView'\)/);
  assert.match(entry, /getElementById\('editorBody'\)/);
  assert.match(entry, /getElementById\('tabCaptions'\)/);
  assert.match(entry, /data-tab="captions"/);
  assert.match(entry, /rcV2Files/);
  assert.match(entry, /rcV2Script/);
  assert.match(entry, /rcV2Auto/);
  assert.doesNotMatch(entry, /editorBody\.style\.display = 'none'/);
  assert.doesNotMatch(entry, /editorView\.insertBefore\(root/);
});

test('Imported source clips stay in the media library and do not populate the timeline', () => {
  assert.match(workflow, /const videoTrack = project\.timelineDocument\?\.tracks\?\.find\(track => track\.trackId === 'V1'\)/);
  assert.match(workflow, /if \(videoTrack\) videoTrack\.clips = \[\]/);
  assert.match(workflow, /registerGalleryMedia\(project\.id/);
  assert.match(workflow, /const clips = \(doc\?\.mediaLibrary \|\| \[\]\)/);
  assert.doesNotMatch(workflow, /Loaded ' \+ \(index \+ 1\) \+ ' of ' \+ prepared\.length \+ ' clips into the main video sequence/);
});

test('AI Rough Cut builds an editable sequence from transcript spans after analysis', () => {
  assert.match(workflow, /Turn transcript dialogue spans into an editable first-pass sequence/);
  assert.match(workflow, /type: 'add_overlay_clip', trackId: 'V1'/);
  assert.match(workflow, /sourceInSec, sourceOutSec/);
  assert.match(workflow, /autoApplyConfidentCuts\(project\.id\)/);
  assert.match(entry, /type:'move_clip'/);
  assert.match(entry, /type:'split_clip'/);
});

test('Rough Cut supports previewing and playing multiple source clips in Studio V2', () => {
  assert.match(entry, /sourceFor=clip/);
  assert.match(entry, /loadSequenceClip/);
  assert.match(entry, /timeupdate/);
  assert.match(entry, /btnPlayPause/);
  assert.match(entry, /application\/x-gana-asset/);
});

test('Rough Cut source media uploads remain authenticated and resumable', () => {
  assert.match(workflow, /assets\/resumable-init/);
  assert.match(workflow, /assets\/chunk/);
  assert.match(workflow, /X-Upload-Session-Id/);
  assert.match(workflow, /Content-Range/);
  assert.match(workflow, /assets\/session/);
  assert.match(workflow, /assets:\s*uploadedAssets/);
  assert.match(workflow, /\/manifest/);
});
