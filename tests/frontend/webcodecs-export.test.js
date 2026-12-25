'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const webCodecs = require('../../js/webcodecs-export');

test('WebCodecs capability check requires both VideoEncoder and OffscreenCanvas', () => {
  assert.equal(webCodecs.supportsWebCodecs({
    VideoEncoder: function VideoEncoder() {},
    OffscreenCanvas: function OffscreenCanvas() {}
  }), true);
  assert.equal(webCodecs.supportsWebCodecs({ VideoEncoder: function VideoEncoder() {} }), false);
  assert.equal(webCodecs.supportsWebCodecs({ OffscreenCanvas: function OffscreenCanvas() {} }), false);
});

test('codec preference selects only codecs supported by the output container', () => {
  assert.deepEqual(
    webCodecs.preferredCodecs(['vp8', 'av1', 'avc'], ['avc', 'hevc']),
    ['avc']
  );
  assert.deepEqual(
    webCodecs.preferredCodecs(['vp8', 'vp9'], ['vp9', 'vp8']),
    ['vp9', 'vp8']
  );
});

test('frame timestamp normalizer starts at zero and keeps timestamps strictly increasing', () => {
  assert.deepEqual(webCodecs.normalizeFrameTimestamp(0.042, null, 30), {
    timestamp: 0,
    duration: 1 / 30
  });
  const next = webCodecs.normalizeFrameTimestamp(0.042, 0, 30);
  assert.equal(next.timestamp, 0.042);
  assert.equal(next.duration, 0.042);
  const duplicate = webCodecs.normalizeFrameTimestamp(0.042, 0.042, 30);
  assert.ok(duplicate.timestamp > 0.042);
  assert.equal(duplicate.duration, 0.001);
});
