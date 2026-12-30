'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  verifyExportMetadata,
  verifyExportArtifact,
  assertValidExportMetadata
} = require('../../backend/src/media/export-artifact-verifier');
const { createJobHandlers } = require('../../backend/src/workers/job-processor');
const { detectBinaries, probeMedia } = require('../../backend/src/media/ffmpeg-pipeline');

function makeMp4Metadata(overrides = {}) {
  return {
    format: 'mov,mp4,m4a,3gp,3g2,mj2',
    durationSec: 12.5,
    sizeBytes: 4_200_000,
    hasVideo: true,
    hasAudio: true,
    video: { codec: 'h264', width: 1920, height: 1080, fps: 29.97, bitrate: 2_000_000 },
    audio: { codec: 'aac', sampleRate: 48000, channels: 2, bitrate: 128000 },
    ...overrides
  };
}

test('export verifier accepts an MP4 matching the selected resolution and FPS', () => {
  const result = verifyExportMetadata(makeMp4Metadata(), {
    container: 'mp4', width: 1920, height: 1080, fps: 30,
    requireVideo: true, requireAudio: true, durationSec: 12.5
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.issues, []);
  assert.equal(result.metadata.video.codec, 'h264');
});

test('export verifier rejects a WebM artifact when MP4 was selected', () => {
  const result = verifyExportMetadata(makeMp4Metadata({ format: 'matroska,webm' }), { container: 'mp4' });
  assert.equal(result.ok, false);
  assert.ok(result.issues.some(issue => issue.code === 'CONTAINER_MISMATCH'));
});

test('export verifier rejects an unexpected codec', () => {
  const result = verifyExportMetadata(makeMp4Metadata(), { videoCodec: 'hevc', audioCodec: 'opus' });
  assert.ok(result.issues.some(issue => issue.code === 'VIDEO_CODEC_MISMATCH'));
  assert.ok(result.issues.some(issue => issue.code === 'AUDIO_CODEC_MISMATCH'));
});

test('export verifier rejects odd dimensions when even dimensions are required', () => {
  const result = verifyExportMetadata(makeMp4Metadata({
    video: { codec: 'h264', width: 1919, height: 1080, fps: 30 }
  }), { evenDimensions: true });
  assert.ok(result.issues.some(issue => issue.code === 'ODD_VIDEO_DIMENSIONS'));
});

test('export verifier rejects resolution mismatch', () => {
  const result = verifyExportMetadata(makeMp4Metadata(), { width: 3840, height: 2160 });
  assert.ok(result.issues.some(issue => issue.code === 'RESOLUTION_MISMATCH'));
});

test('export verifier accepts common fractional frame-rate equivalents', () => {
  const result = verifyExportMetadata(makeMp4Metadata({
    video: { codec: 'h264', width: 1920, height: 1080, fps: 59.94 }
  }), { fps: 60 });
  assert.equal(result.ok, true);
});

test('export verifier rejects a frame rate outside tolerance', () => {
  const result = verifyExportMetadata(makeMp4Metadata(), { fps: 60, fpsTolerance: 0.1 });
  assert.ok(result.issues.some(issue => issue.code === 'FPS_MISMATCH'));
});

test('export verifier rejects silent upscaling beyond source dimensions', () => {
  const result = verifyExportMetadata(makeMp4Metadata(), {
    sourceVideo: { width: 640, height: 360 }
  });
  assert.ok(result.issues.some(issue => issue.code === 'SOURCE_UPSCALE_DETECTED'));
});

test('export verifier permits explicitly authorized upscaling', () => {
  const result = verifyExportMetadata(makeMp4Metadata(), {
    sourceVideo: { width: 640, height: 360 }, allowUpscale: true
  });
  assert.equal(result.ok, true);
});

test('export verifier reports missing audio when audio is required', () => {
  const result = verifyExportMetadata(makeMp4Metadata({ hasAudio: false, audio: null }), { requireAudio: true });
  assert.ok(result.issues.some(issue => issue.code === 'AUDIO_STREAM_MISSING'));
});

test('export verifier checks duration within a configurable tolerance', () => {
  const result = verifyExportMetadata(makeMp4Metadata({ durationSec: 13 }), {
    durationSec: 12.5, durationToleranceSec: 0.1
  });
  assert.ok(result.issues.some(issue => issue.code === 'DURATION_MISMATCH'));
});

test('verifyExportArtifact probes the supplied artifact and returns verification', async () => {
  let receivedInput;
  let receivedProbeOptions;
  const result = await verifyExportArtifact(Buffer.from('test'), { container: 'mp4' }, {
    probeOptions: { timeoutMs: 1234 },
    probeMedia: async (input, options) => {
      receivedInput = input;
      receivedProbeOptions = options;
      return makeMp4Metadata();
    }
  });
  assert.equal(receivedInput.toString(), 'test');
  assert.deepEqual(receivedProbeOptions, { timeoutMs: 1234 });
  assert.equal(result.ok, true);
});

test('verifyExportArtifact propagates probe failures', async () => {
  await assert.rejects(
    verifyExportArtifact(Buffer.from('bad'), {}, {
      probeMedia: async () => { throw new Error('ffprobe failed'); }
    }),
    /ffprobe failed/
  );
});

test('export verifier reports invalid metadata safely', () => {
  const result = verifyExportMetadata(null);
  assert.equal(result.ok, false);
  assert.equal(result.issues[0].code, 'INVALID_METADATA');
});

test('export verifier reports unsupported expected container without throwing', () => {
  const result = verifyExportMetadata(makeMp4Metadata(), { container: 'avi' });
  assert.equal(result.ok, false);
  const issue = result.issues.find(i => i.code === 'UNSUPPORTED_EXPECTED_CONTAINER');
  assert.ok(issue);
  assert.deepEqual(issue.expected, ['mp4', 'webm']);
});

test('export verifier checks missing video stream, invalid source dimensions, and missing sizeBytes', () => {
  const noVideo = verifyExportMetadata(makeMp4Metadata({ hasVideo: false, video: null }), {
    requireVideo: true
  });
  assert.ok(noVideo.issues.some(i => i.code === 'VIDEO_STREAM_MISSING'));

  const badSource = verifyExportMetadata(makeMp4Metadata(), {
    sourceVideo: { width: 0, height: 1080 }
  });
  assert.ok(badSource.issues.some(i => i.code === 'INVALID_SOURCE_DIMENSIONS'));

  const missingSize = verifyExportMetadata(makeMp4Metadata({ sizeBytes: undefined }), {
    minSizeBytes: 100
  });
  assert.ok(missingSize.issues.some(i => i.code === 'FILE_TOO_SMALL'));

  assert.throws(
    () => assertValidExportMetadata(makeMp4Metadata({ format: 'matroska,webm' }), { container: 'mp4' }),
    err => err.code === 'EXPORT_VERIFICATION_FAILED' && Array.isArray(err.issues)
  );
});

test('job-processor export handler rejects invalid exports and attaches verification for valid exports', async () => {
  const handlers = createJobHandlers({
    mediaTools: {
      async renderExport(payload) {
        return { videoBuffer: Buffer.from(payload.bad ? 'bad' : 'good') };
      },
      async probeMedia(buf) {
        return buf.toString() === 'bad'
          ? makeMp4Metadata({ format: 'matroska,webm' })
          : makeMp4Metadata({ video: { codec: 'h264', width: 1280, height: 720, fps: 30 } });
      }
    }
  });

  await assert.rejects(
    handlers.export({ id: 'job-bad', userId: 'u1', payload: { bad: true, container: 'mp4' } }, { reportProgress: async () => {} }),
    err => err.code === 'VALIDATION_ERROR' && err.details?.code === 'EXPORT_VERIFICATION_FAILED'
  );

  const okOut = await handlers.export(
    { id: 'job-ok', userId: 'u1', payload: { bad: false, container: 'mp4', width: 1280, height: 720, fps: 30 } },
    { reportProgress: async () => {} }
  );
  assert.equal(okOut.verification.ok, true);
  assert.equal(okOut.verification.metadata.video.width, 1280);
});

test('verifyExportArtifact validates a real FFmpeg-generated MP4 file via ffprobe', async t => {
  let bins;
  try {
    bins = detectBinaries();
  } catch (_) {
    t.skip('ffmpeg/ffprobe binaries not installed');
    return;
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-verifier-real-'));
  const mp4Path = path.join(tmpDir, 'sample.mp4');
  try {
    execFileSync(bins.ffmpeg, [
      '-y',
      '-f', 'lavfi', '-i', 'color=c=orange:s=640x360:r=30:d=1',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:d=1',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-shortest',
      mp4Path
    ], { stdio: 'pipe' });

    const buf = fs.readFileSync(mp4Path);
    const passResult = await verifyExportArtifact(buf, {
      container: 'mp4',
      width: 640,
      height: 360,
      fps: 30,
      requireVideo: true,
      requireAudio: true,
      videoCodec: 'h264',
      audioCodec: 'aac',
      evenDimensions: true,
      durationSec: 1,
      durationToleranceSec: 0.25,
      minSizeBytes: 1000,
      sourceVideo: { width: 640, height: 360 }
    }, { probeMedia });

    assert.equal(passResult.ok, true, `Expected real MP4 to pass, got issues: ${JSON.stringify(passResult.issues)}`);
    assert.equal(passResult.metadata.video.width, 640);
    assert.equal(passResult.metadata.video.height, 360);

    const failUpscale = await verifyExportArtifact(buf, {
      container: 'mp4',
      sourceVideo: { width: 320, height: 180 }
    }, { probeMedia });
    assert.equal(failUpscale.ok, false);
    assert.ok(failUpscale.issues.some(i => i.code === 'SOURCE_UPSCALE_DETECTED'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
