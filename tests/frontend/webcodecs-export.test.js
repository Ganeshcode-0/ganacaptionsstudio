'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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

test('session reports unsupported rather than importing a muxer without WebCodecs primitives', async () => {
  let importerCalled = false;
  const result = await webCodecs.createSession({}, {
    runtime: {},
    importer: async () => {
      importerCalled = true;
      return {};
    }
  });
  assert.equal(result.supported, false);
  assert.equal(importerCalled, false);
});

test('WebCodecs session builds MP4, forwards frames with backpressure and finalizes output', async () => {
  const events = [];
  class FakeBufferTarget { constructor() { this.buffer = null; } }
  class FakeOutput {
    constructor({ format, target }) { this.format = format; this.target = target; this.state = 'created'; }
    addVideoTrack(source) { this.videoSource = source; events.push('video-track'); }
    addAudioTrack(source) { this.audioSource = source; events.push('audio-track'); }
    async start() { this.state = 'started'; events.push('start'); }
    async finalize() { this.state = 'finalized'; this.target.buffer = new Uint8Array([1, 2, 3]); events.push('finalize'); }
    async cancel() { this.state = 'canceled'; events.push('cancel'); }
  }
  class FakeCanvasSource {
    constructor(canvas, config) { this.canvas = canvas; this.config = config; this.frames = []; }
    async add(timestamp, duration) { this.frames.push({ timestamp, duration }); events.push('frame'); }
    close() { events.push('video-close'); }
  }
  class FakeAudioSource {
    constructor(track, config) { this.track = track; this.config = config; this.errorPromise = Promise.resolve(); }
    close() { events.push('audio-close'); }
  }
  class FakeQuality { constructor(config) { this.config = config; } }
  class FakeMp4OutputFormat {
    constructor() { this.mimeType = 'video/mp4'; this.fileExtension = '.mp4'; }
    getSupportedVideoCodecs() { return ['avc']; }
    getSupportedAudioCodecs() { return ['aac']; }
  }
  class FakeWebMOutputFormat {
    constructor() { this.mimeType = 'video/webm'; this.fileExtension = '.webm'; }
    getSupportedVideoCodecs() { return ['vp9', 'vp8']; }
    getSupportedAudioCodecs() { return ['opus']; }
  }
  const library = {
    Output: FakeOutput,
    BufferTarget: FakeBufferTarget,
    CanvasSource: FakeCanvasSource,
    MediaStreamAudioTrackSource: FakeAudioSource,
    Quality: FakeQuality,
    Mp4OutputFormat: FakeMp4OutputFormat,
    WebMOutputFormat: FakeWebMOutputFormat,
    async getFirstEncodableVideoCodec(codecs) { return codecs[0] || null; },
    async getFirstEncodableAudioCodec(codecs) { return codecs[0] || null; }
  };
  const audioTrack = { readyState: 'live', stopped: false, stop() { this.readyState = 'ended'; this.stopped = true; } };
  const session = await webCodecs.createSession({
    canvas: {},
    width: 1280,
    height: 720,
    fps: 30,
    bitrate: 5000000,
    audioTrack
  }, {
    runtime: { VideoEncoder: function VideoEncoder() {}, OffscreenCanvas: function OffscreenCanvas() {} },
    importer: async url => {
      assert.match(url, /mediabunny@1\.66\.8/);
      return library;
    }
  });

  assert.equal(session.supported, true);
  assert.equal(session.format, 'mp4');
  assert.equal(session.videoCodec, 'avc');
  assert.equal(session.audioCodec, 'aac');
  await session.start();
  await session.addFrame(0, 1 / 30);
  await session.addFrame(0.0333, 0.0333);
  const file = await session.finalize();

  assert.equal(file.type, 'video/mp4');
  assert.equal(file.size, 3);
  assert.equal(audioTrack.stopped, true);
  assert.deepEqual(events, [
    'video-track', 'audio-track', 'start', 'frame', 'frame',
    'video-close', 'audio-close', 'finalize'
  ]);
  assert.equal(session.state, 'inactive');
});

test('WebCodecs session cancellation closes the video source and discards partial output', async () => {
  const events = [];
  class FakeBufferTarget { constructor() { this.buffer = null; } }
  class FakeOutput {
    constructor({ target }) { this.target = target; this.state = 'created'; }
    addVideoTrack() {}
    async start() { this.state = 'started'; }
    async cancel() { this.state = 'canceled'; events.push('cancel'); }
  }
  class FakeCanvasSource { async add() {} close() { events.push('video-close'); } }
  class FakeQuality {}
  class FakeMp4OutputFormat {
    constructor() { this.mimeType = 'video/mp4'; this.fileExtension = '.mp4'; }
    getSupportedVideoCodecs() { return ['avc']; }
    getSupportedAudioCodecs() { return ['aac']; }
  }
  class FakeWebMOutputFormat {
    constructor() { this.mimeType = 'video/webm'; this.fileExtension = '.webm'; }
    getSupportedVideoCodecs() { return ['vp9']; }
    getSupportedAudioCodecs() { return ['opus']; }
  }
  const library = {
    Output: FakeOutput, BufferTarget: FakeBufferTarget, CanvasSource: FakeCanvasSource,
    Quality: FakeQuality, Mp4OutputFormat: FakeMp4OutputFormat, WebMOutputFormat: FakeWebMOutputFormat,
    async getFirstEncodableVideoCodec(codecs) { return codecs[0] || null; },
    async getFirstEncodableAudioCodec(codecs) { return codecs[0] || null; }
  };
  const session = await webCodecs.createSession({ canvas: {}, width: 640, height: 360 }, {
    runtime: { VideoEncoder: function VideoEncoder() {}, OffscreenCanvas: function OffscreenCanvas() {} },
    importer: async () => library
  });
  await session.start();
  await session.cancel();
  assert.equal(session.state, 'inactive');
  assert.deepEqual(events, ['video-close', 'cancel']);
});

test('Studio V2 loads WebCodecs adapter and retains MediaRecorder fallback', () => {
  const root = path.resolve(__dirname, '../..');
  const html = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
  assert.match(html, /src="js\/webcodecs-export\.js"/);
  assert.match(html, /new OffscreenCanvas\(w, h\)/);
  assert.match(html, /createMediaRecorderFallback/);
  assert.match(html, /captureCanvas\.captureStream\((?:30|exportFps)\)/);
  assert.match(html, /await webCodecsSession\.addFrame\(timing\.timestamp, timing\.duration\)/);
});

test('Studio V2 starts the muxer after optional depth initialization and before video playback', () => {
  const root = path.resolve(__dirname, '../..');
  const html = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
  const depthSetup = html.indexOf('await window.personMaskEngine.ensureLoaded');
  const startCall = html.indexOf('if (!await startExportRecorder())');
  const playback = html.indexOf('await vid.play().catch(() => {})');
  assert.ok(depthSetup >= 0);
  assert.ok(startCall > depthSetup);
  assert.ok(playback > startCall);
  assert.match(html, /evaluateProjectFrame\?\.\(proj, timeMs/);
});

test('WebCodecs session refuses silent WebM fallback for MP4 unless allowWebmFallback is explicitly enabled', async () => {
  class FakeBufferTarget { constructor() { this.buffer = null; } }
  class FakeOutput {
    constructor({ format, target }) { this.format = format; this.target = target; this.state = 'created'; }
    addVideoTrack() {}
    async start() { this.state = 'started'; }
    async finalize() { this.state = 'finalized'; this.target.buffer = new Uint8Array([10, 20, 30, 40]); }
    async cancel() { this.state = 'canceled'; }
  }
  class FakeCanvasSource { async add() {} close() {} }
  class FakeQuality {}
  class FakeMp4OutputFormat {
    constructor() { this.mimeType = 'video/mp4'; this.fileExtension = '.mp4'; }
    getSupportedVideoCodecs() { return ['avc']; }
    getSupportedAudioCodecs() { return ['aac']; }
  }
  class FakeWebMOutputFormat {
    constructor() { this.mimeType = 'video/webm'; this.fileExtension = '.webm'; }
    getSupportedVideoCodecs() { return ['vp9', 'vp8']; }
    getSupportedAudioCodecs() { return ['opus']; }
  }
  const library = {
    Output: FakeOutput, BufferTarget: FakeBufferTarget, CanvasSource: FakeCanvasSource,
    Quality: FakeQuality, Mp4OutputFormat: FakeMp4OutputFormat, WebMOutputFormat: FakeWebMOutputFormat,
    async getFirstEncodableVideoCodec(codecs) { return codecs.includes('vp9') ? 'vp9' : null; },
    async getFirstEncodableAudioCodec(codecs) { return codecs[0] || null; }
  };
  const runtime = { VideoEncoder: function VideoEncoder() {}, OffscreenCanvas: function OffscreenCanvas() {} };

  const mp4Only = await webCodecs.createSession({ canvas: {}, width: 1280, height: 720, fps: 24, preferredFormat: 'mp4' }, {
    runtime,
    importer: async () => library
  });
  assert.equal(mp4Only.supported, false);
  assert.equal(mp4Only.reason, 'MP4 (H.264/AAC) WebCodecs encoding is not supported in this browser.');

  const session = await webCodecs.createSession({ canvas: {}, width: 1280, height: 720, fps: 24, allowWebmFallback: true }, {
    runtime,
    importer: async () => library
  });
  assert.equal(session.supported, true);
  assert.equal(session.format, 'webm');
  assert.equal(session.container, 'webm');
  assert.equal(session.mimeType, 'video/webm');
  assert.equal(session.fileExtension, 'webm');
  await session.start();
  await session.addFrame(0, 1 / 24);
  const blob = await session.finalize();
  assert.equal(blob.type, 'video/webm');
  assert.equal(blob.size, 4);
});

test('resolveExportResolution preserves aspect ratio, enforces even dimensions, never upscales, and warns on mixed clips', () => {
  // 360p source requesting 4K must cap to source and never upscale
  const capped360 = webCodecs.resolveExportResolution({
    sourceWidth: 640,
    sourceHeight: 360,
    aspectRatio: 'original',
    requestedTier: '4k'
  });
  assert.equal(capped360.width, 640);
  assert.equal(capped360.height, 360);
  assert.equal(capped360.wasCappedToSource, true);
  assert.ok(capped360.warnings.some(w => /exceeds source/i.test(w)));

  // 720p vertical source with odd width still produces even dimensions
  const oddSource = webCodecs.resolveExportResolution({
    sourceWidth: 721,
    sourceHeight: 1281,
    aspectRatio: 'original',
    requestedTier: '1080p'
  });
  assert.equal(oddSource.width % 2, 0);
  assert.equal(oddSource.height % 2, 0);
  assert.equal(oddSource.wasCappedToSource, true);
  assert.ok(oddSource.width <= 722 && oddSource.height <= 1282);

  // Resolution options disable tiers above 720p for 720p input
  const options720 = webCodecs.getResolutionOptions({ sourceWidth: 1280, sourceHeight: 720 });
  assert.equal(options720.find(o => o.id === '720p').disabled, false);
  assert.equal(options720.find(o => o.id === '1080p').disabled, true);
  assert.equal(options720.find(o => o.id === '4k').disabled, true);

  // Mixed-resolution clips trigger a clear warning
  const mixed = webCodecs.resolveExportResolution({
    sourceWidth: 1920,
    sourceHeight: 1080,
    aspectRatio: '16:9',
    requestedTier: '1080p',
    clips: [
      { width: 1920, height: 1080 },
      { width: 1280, height: 720 }
    ]
  });
  assert.equal(mixed.hasMixedResolutions, true);
  assert.match(mixed.mixedResolutionWarning, /1920×1080.*1280×720/);
});

test('resolveExportFps defaults to source rate and supports 24/25/30/50/60 fps', () => {
  assert.deepEqual(webCodecs.SUPPORTED_EXPORT_FPS, [24, 25, 30, 50, 60]);
  assert.equal(webCodecs.resolveExportFps({ sourceFps: 23.976 }).fps, 24);
  assert.equal(webCodecs.resolveExportFps({ sourceFps: 25 }).fps, 25);
  assert.equal(webCodecs.resolveExportFps({ sourceFps: 29.97 }).fps, 30);
  assert.equal(webCodecs.resolveExportFps({ sourceFps: 50 }).fps, 50);
  assert.equal(webCodecs.resolveExportFps({ sourceFps: 59.94 }).fps, 60);
  assert.equal(webCodecs.resolveExportFps({ sourceFps: 24, requestedFps: 50 }).fps, 50);

  const fpsOptions = webCodecs.getFpsOptions(25);
  assert.deepEqual(fpsOptions.map(o => o.value), [24, 25, 30, 50, 60]);
  assert.equal(fpsOptions.find(o => o.value === 25).isSourceDefault, true);
});

test('quality profiles and VBR file-size estimator include audio and container overhead', () => {
  const profiles = webCodecs.getQualityProfiles();
  assert.deepEqual(profiles.map(p => p.id), ['recommended', 'higher', 'maximum']);

  const rec = webCodecs.estimateExportFileSize({
    width: 1920, height: 1080, fps: 30, durationSec: 60, qualityProfile: 'recommended', container: 'mp4'
  });
  const high = webCodecs.estimateExportFileSize({
    width: 1920, height: 1080, fps: 30, durationSec: 60, qualityProfile: 'higher', container: 'mp4'
  });
  const max = webCodecs.estimateExportFileSize({
    width: 1920, height: 1080, fps: 30, durationSec: 60, qualityProfile: 'maximum', container: 'mp4'
  });
  assert.ok(rec.audioBitrate > 0);
  assert.equal(rec.containerOverheadRatio, 1.015);
  assert.ok(rec.estimatedBytes < high.estimatedBytes);
  assert.ok(high.estimatedBytes < max.estimatedBytes);
  assert.match(rec.formattedSize, /MB$/);
});

test('customer-facing export panel contract uses MP4 normally, never exposes WebM as a normal option, and excludes internal/NLE clutter', () => {
  const mp4Format = webCodecs.resolveExportFormatContract({ webCodecsSupported: true });
  assert.equal(mp4Format.format, 'mp4');
  assert.equal(mp4Format.extension, 'mp4');
  assert.equal(mp4Format.mimeType, 'video/mp4');
  assert.equal(mp4Format.mp4Supported, true);
  assert.equal(mp4Format.canExportVideo, true);
  assert.equal(mp4Format.unsupportedReason, null);
  assert.equal(mp4Format.buttonLabel, 'Export Video (.MP4)');

  const unsupportedMp4 = webCodecs.resolveExportFormatContract({
    webCodecsSupported: false,
    recorder: { isTypeSupported: (mime) => mime.startsWith('video/webm') }
  });
  assert.equal(unsupportedMp4.format, 'mp4');
  assert.equal(unsupportedMp4.extension, 'mp4');
  assert.equal(unsupportedMp4.mimeType, 'video/mp4');
  assert.equal(unsupportedMp4.mp4Supported, false);
  assert.equal(unsupportedMp4.canExportVideo, false);
  assert.equal(unsupportedMp4.buttonLabel, 'Export Video (.MP4)');
  assert.match(unsupportedMp4.unsupportedReason, /MP4 video export is not supported/i);
  assert.doesNotMatch(unsupportedMp4.unsupportedReason, /webm/i);

  const panel = webCodecs.getExportPanelContract({
    webCodecsSupported: true,
    sourceWidth: 1280,
    sourceHeight: 720,
    sourceFps: 24,
    durationSec: 45,
    qualityProfile: 'recommended'
  });
  assert.equal(panel.primaryFormat.id, 'mp4');
  assert.equal(panel.resolution.width, 1280);
  assert.equal(panel.resolution.height, 720);
  assert.equal(panel.fps.fps, 24);
  for (const forbidden of ['srt', 'ass', 'premiere_xml', 'ae_jsx', 'web_render', 'webm', 'mediabunny', 'webcodecs', 'mediarecorder']) {
    assert.ok(panel.excludedFromStandardPanel.includes(forbidden));
  }
  const serializedLabels = JSON.stringify({
    primaryFormat: panel.primaryFormat,
    activeFormat: panel.activeFormat,
    resolutionOptions: panel.resolutionOptions,
    fpsOptions: panel.fpsOptions,
    qualityProfiles: panel.qualityProfiles,
    summary: panel.sizeEstimate.summary
  });
  assert.doesNotMatch(serializedLabels, /\b(SRT|ASS|Premiere|Web Render|WebM|Mediabunny|WebCodecs|MediaRecorder)\b/i);
});

test('js/export.js re-exports the Studio V2 export contract helpers', () => {
  const exportModule = require('../../js/export');
  assert.equal(typeof exportModule.resolveExportResolution, 'function');
  assert.equal(typeof exportModule.resolveExportFps, 'function');
  assert.equal(typeof exportModule.estimateExportFileSize, 'function');
  assert.equal(typeof exportModule.getExportPanelContract, 'function');
});

test('WebCodecs session uses AudioBufferSource when audioBuffer is provided and Studio V2 uses deterministic FPS stepping', async () => {
  const events = [];
  const library = {
    Output: class {
      constructor({ format, target }) { this.format = format; this.target = target; }
      addVideoTrack() { events.push('video-track'); }
      addAudioTrack() { events.push('audio-track'); }
      async start() { events.push('start'); }
      async finalize() { events.push('finalize'); this.target.buffer = new Uint8Array([1, 2, 3]); }
      async cancel() {}
    },
    BufferTarget: class { constructor() { this.buffer = null; } },
    CanvasSource: class {
      async add() {}
      close() { events.push('video-close'); }
    },
    AudioBufferSource: class {
      async add(buf) { events.push('audio-buffer-add:' + buf.duration); }
      close() { events.push('audio-close'); }
    },
    Quality: class {},
    Mp4OutputFormat: class {
      constructor() { this.mimeType = 'video/mp4'; this.fileExtension = '.mp4'; }
      getSupportedVideoCodecs() { return ['avc']; }
      getSupportedAudioCodecs() { return ['aac']; }
    },
    WebMOutputFormat: class {
      getSupportedVideoCodecs() { return ['vp9']; }
      getSupportedAudioCodecs() { return ['opus']; }
    },
    getFirstEncodableVideoCodec: async () => 'avc',
    getFirstEncodableAudioCodec: async () => 'aac'
  };
  const session = await webCodecs.createSession({
    canvas: {},
    width: 1280,
    height: 720,
    fps: 30,
    audioBuffer: { duration: 3 }
  }, {
    runtime: { VideoEncoder: function VideoEncoder() {}, OffscreenCanvas: function OffscreenCanvas() {} },
    importer: async () => library
  });
  assert.equal(session.supported, true);
  assert.equal(session.audioMode, 'buffer');
  await session.start();
  await session.addFrame(0, 1 / 30);
  const blob = await session.finalize();
  assert.equal(blob.size, 3);
  assert.deepEqual(events, ['video-track', 'audio-track', 'start', 'audio-buffer-add:3', 'video-close', 'audio-close', 'finalize']);

  const root = path.resolve(__dirname, '../..');
  const html = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
  assert.match(html, /normalizeFrameTimestamp\(\s*t,\s*lastWebCodecsTimestamp,\s*exportFps/);
  assert.match(html, /seekToFrameTime\(frameTime\)/);
  assert.match(html, /Video seek timed out at/);
  assert.match(html, /MAX_WEBCODECS_AUDIO_DECODE_BYTES/);
  assert.match(html, /MAX_WEBCODECS_AUDIO_DECODE_SEC/);

  const fiveTemplates = require('../../js/five-templates');
  assert.equal(fiveTemplates.getCustomerFacing().length, 5);
  assert.equal(fiveTemplates.getAll().length, 16);
});
