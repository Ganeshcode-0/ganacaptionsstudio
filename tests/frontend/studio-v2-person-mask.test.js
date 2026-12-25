'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const mask = require('../../js/studio-v2-person-mask');

const root = path.resolve(__dirname, '..', '..');
const studio = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
const masking = fs.readFileSync(path.join(root, 'js', 'masking.js'), 'utf8');

test('contain placement matches object-fit contain for the video and person foreground', () => {
  assert.deepEqual(mask.containRect(1920, 1080, 900, 1600), {
    x: 0, y: 546.875, width: 900, height: 506.25, scale: 0.46875
  });
});

test('face collision nudges a behind-person caption without mutating the saved caption', () => {
  const caption = { id: 'headline', x: 50, y: 25, text: 'BIG TITLE', fontSize: 54, behindPerson: true };
  const copy = mask.adjustCaptionAwayFromFace(
    caption, { x: 0.3, y: 0.08, width: 0.4, height: 0.24 },
    900, 1600, 900, 1600
  );
  assert.notEqual(copy.y, caption.y);
  assert.equal(caption.y, 25);
  assert.equal(copy.x, 50);
});

test('invalid or unavailable face boxes preserve the requested caption position', () => {
  const caption = { x: 50, y: 42, text: 'TITLE' };
  assert.deepEqual(mask.adjustCaptionAwayFromFace(caption, null, 900, 1600, 900, 1600), caption);
  assert.deepEqual(mask.adjustCaptionAwayFromFace(caption, { x: NaN, y: 0, width: 0.1, height: 0.1 }, 900, 1600, 900, 1600), caption);
});

test('Studio V2 renders Behind Text, Person Cutout, then Front Text in that order', () => {
  assert.ok(studio.includes('id="stagePersonCutoutCanvas"'));
  const behind = studio.indexOf("behindLayer.style.cssText = layerStyle + 'z-index:1;'");
  const cutout = studio.indexOf("foregroundCanvas.id = 'stagePersonCutoutCanvas'");
  const front = studio.indexOf("frontLayer.style.cssText = layerStyle + 'z-index:3;'");
  assert.ok(behind >= 0 && cutout > behind && front > cutout);
  assert.ok(studio.includes('window.GanaStudioV2Mask.refresh()'));
});

test('MediaPipe face detection is optional and throttled independently of person segmentation', () => {
  assert.match(masking, /FaceDetector\.createFromOptions/);
  assert.match(masking, /detectForVideo\(videoEl, timestampMs\)/);
  assert.match(masking, /Math\.abs\(currentTime - this\.lastFaceDetectionVideoTime\) < 0\.18/);
  assert.match(masking, /Optional face detector unavailable/);
});

test('Studio V2 loads the masking runtime and collision-aware preview module', () => {
  assert.ok(studio.includes('<script src="js/masking.js"></script>'));
  assert.ok(studio.includes('<script src="js/studio-v2-person-mask.js"></script>'));
  assert.ok(studio.includes('window.GanaStudioV2Mask.adjustCaption'));
});
