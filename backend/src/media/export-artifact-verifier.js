'use strict';

const CONTAINER_FORMATS = Object.freeze({
  mp4: new Set(['mov', 'mp4', 'm4a', '3gp', '3g2', 'mj2']),
  webm: new Set(['webm', 'matroska'])
});

function splitFormatNames(format) {
  if (Array.isArray(format)) {
    return format.flatMap(splitFormatNames);
  }
  return String(format || '')
    .toLowerCase()
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);
}

function getDimensions(video) {
  const width = Number(video?.width);
  const height = Number(video?.height);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return null;
  }
  return { width, height, shortEdge: Math.min(width, height), longEdge: Math.max(width, height) };
}

function addIssue(issues, code, message, actual, expected) {
  issues.push({ code, message, actual: actual ?? null, expected: expected ?? null });
}

/**
 * Verify ffprobe metadata against the export settings selected by the user.
 * This function is pure and can be used by browser-export QA or server-side QA.
 *
 * Supported expectations:
 *   container: 'mp4' | 'webm'
 *   width / height: exact output dimensions
 *   maxWidth / maxHeight: upper dimension bounds
 *   fps: expected frame rate (default tolerance: 0.1 FPS)
 *   requireVideo / requireAudio: stream-presence requirements
 *   videoCodec / audioCodec: expected stream codec names
 *   evenDimensions: require even video dimensions (useful for H.264 export)
 *   durationSec / durationToleranceSec: expected duration check
 *   sourceVideo: { width, height } to reject silent upscaling by default
 *   allowUpscale: explicitly opt out of the source-resolution cap
 */
function verifyExportMetadata(metadata, expected = {}) {
  const issues = [];
  if (!metadata || typeof metadata !== 'object') {
    addIssue(issues, 'INVALID_METADATA', 'Export metadata is missing or invalid.', metadata, 'ffprobe metadata object');
    return { ok: false, issues, metadata: null };
  }

  const formatNames = splitFormatNames(metadata.format);
  if (expected.container) {
    const target = String(expected.container).toLowerCase();
    const accepted = CONTAINER_FORMATS[target];
    if (!accepted) {
      addIssue(issues, 'UNSUPPORTED_EXPECTED_CONTAINER', `Unsupported expected container: ${target}.`, target, Object.keys(CONTAINER_FORMATS));
    } else if (!formatNames.some(name => accepted.has(name))) {
      addIssue(issues, 'CONTAINER_MISMATCH', `Export is not the requested ${target.toUpperCase()} container.`, formatNames, target);
    }
  }

  const hasVideo = Boolean(metadata.hasVideo && metadata.video);
  const hasAudio = Boolean(metadata.hasAudio && metadata.audio);
  if (expected.requireVideo && !hasVideo) {
    addIssue(issues, 'VIDEO_STREAM_MISSING', 'The export does not contain a video stream.', hasVideo, true);
  }
  if (expected.requireAudio && !hasAudio) {
    addIssue(issues, 'AUDIO_STREAM_MISSING', 'The export does not contain an audio stream.', hasAudio, true);
  }
  if (expected.videoCodec && hasVideo && String(metadata.video.codec || '').toLowerCase() !== String(expected.videoCodec).toLowerCase()) {
    addIssue(issues, 'VIDEO_CODEC_MISMATCH', 'The exported video codec does not match the requested codec.', metadata.video.codec || null, expected.videoCodec);
  }
  if (expected.audioCodec && hasAudio && String(metadata.audio.codec || '').toLowerCase() !== String(expected.audioCodec).toLowerCase()) {
    addIssue(issues, 'AUDIO_CODEC_MISMATCH', 'The exported audio codec does not match the requested codec.', metadata.audio.codec || null, expected.audioCodec);
  }

  const outputDimensions = hasVideo ? getDimensions(metadata.video) : null;
  if (hasVideo && !outputDimensions) {
    addIssue(issues, 'INVALID_VIDEO_DIMENSIONS', 'The exported video has invalid dimensions.', metadata.video, 'positive width and height');
  }

  if (outputDimensions) {
    if (expected.evenDimensions && (outputDimensions.width % 2 !== 0 || outputDimensions.height % 2 !== 0)) {
      addIssue(issues, 'ODD_VIDEO_DIMENSIONS', 'The exported dimensions must both be even.',
        { width: outputDimensions.width, height: outputDimensions.height }, 'even width and height');
    }
    if (Number.isFinite(expected.width) && Number.isFinite(expected.height)) {
      if (outputDimensions.width !== expected.width || outputDimensions.height !== expected.height) {
        addIssue(issues, 'RESOLUTION_MISMATCH', 'The exported dimensions do not match the selected resolution.',
          { width: outputDimensions.width, height: outputDimensions.height },
          { width: expected.width, height: expected.height });
      }
    }
    if (Number.isFinite(expected.maxWidth) && outputDimensions.width > expected.maxWidth) {
      addIssue(issues, 'MAX_WIDTH_EXCEEDED', 'The exported width exceeds the allowed maximum.', outputDimensions.width, expected.maxWidth);
    }
    if (Number.isFinite(expected.maxHeight) && outputDimensions.height > expected.maxHeight) {
      addIssue(issues, 'MAX_HEIGHT_EXCEEDED', 'The exported height exceeds the allowed maximum.', outputDimensions.height, expected.maxHeight);
    }

    if (expected.sourceVideo && expected.allowUpscale !== true) {
      const sourceDimensions = getDimensions(expected.sourceVideo);
      if (!sourceDimensions) {
        addIssue(issues, 'INVALID_SOURCE_DIMENSIONS', 'Source dimensions are required for the no-upscale check.', expected.sourceVideo, 'positive width and height');
      } else if (
        outputDimensions.shortEdge > sourceDimensions.shortEdge ||
        outputDimensions.longEdge > sourceDimensions.longEdge
      ) {
        addIssue(issues, 'SOURCE_UPSCALE_DETECTED', 'The export dimensions exceed the source video dimensions. This must not be presented as native source detail.',
          { width: outputDimensions.width, height: outputDimensions.height },
          { maxShortEdge: sourceDimensions.shortEdge, maxLongEdge: sourceDimensions.longEdge });
      }
    }
  }

  if (Number.isFinite(expected.fps)) {
    const actualFps = Number(metadata.video?.fps);
    const tolerance = Number.isFinite(expected.fpsTolerance) ? Math.max(0, expected.fpsTolerance) : 0.1;
    if (!Number.isFinite(actualFps) || Math.abs(actualFps - expected.fps) > tolerance) {
      addIssue(issues, 'FPS_MISMATCH', 'The exported frame rate does not match the selected frame rate.',
        Number.isFinite(actualFps) ? actualFps : null, { fps: expected.fps, tolerance });
    }
  }

  if (Number.isFinite(expected.durationSec)) {
    const actualDuration = Number(metadata.durationSec);
    const tolerance = Number.isFinite(expected.durationToleranceSec)
      ? Math.max(0, expected.durationToleranceSec)
      : 0.25;
    if (!Number.isFinite(actualDuration) || Math.abs(actualDuration - expected.durationSec) > tolerance) {
      addIssue(issues, 'DURATION_MISMATCH', 'The exported duration differs from the expected duration.',
        Number.isFinite(actualDuration) ? actualDuration : null,
        { durationSec: expected.durationSec, toleranceSec: tolerance });
    }
  }

  const actualSizeBytes = Number(metadata.sizeBytes);
  if (Number.isFinite(expected.minSizeBytes) && (!Number.isFinite(actualSizeBytes) || actualSizeBytes < expected.minSizeBytes)) {
    addIssue(issues, 'FILE_TOO_SMALL', 'The exported file is smaller than the configured minimum.', metadata.sizeBytes ?? null, expected.minSizeBytes);
  }
  if (Number.isFinite(expected.maxSizeBytes) && (!Number.isFinite(actualSizeBytes) || actualSizeBytes > expected.maxSizeBytes)) {
    addIssue(issues, 'FILE_TOO_LARGE', 'The exported file exceeds the configured maximum.', metadata.sizeBytes ?? null, expected.maxSizeBytes);
  }

  return {
    ok: issues.length === 0,
    issues,
    metadata: {
      format: metadata.format || '',
      durationSec: Number(metadata.durationSec) || 0,
      sizeBytes: Number(metadata.sizeBytes) || 0,
      hasVideo,
      hasAudio,
      video: outputDimensions ? {
        width: outputDimensions.width,
        height: outputDimensions.height,
        fps: Number(metadata.video?.fps) || null,
        codec: metadata.video?.codec || null
      } : null,
      audio: hasAudio ? {
        codec: metadata.audio?.codec || null,
        sampleRate: Number(metadata.audio?.sampleRate) || null,
        channels: Number(metadata.audio?.channels) || null
      } : null
    }
  };
}

/**
 * Probe an actual export artifact and compare it with the requested export contract.
 * `options.probeMedia` is injectable for tests; production defaults to the FFprobe
 * implementation already used by Gana's media pipeline.
 */
async function verifyExportArtifact(input, expected = {}, options = {}) {
  const probe = typeof options.probeMedia === 'function'
    ? options.probeMedia
    : require('./ffmpeg-pipeline').probeMedia;
  const metadata = await probe(input, options.probeOptions || {});
  return verifyExportMetadata(metadata, expected);
}

function assertValidExportMetadata(metadata, expected = {}) {
  const result = verifyExportMetadata(metadata, expected);
  if (!result.ok) {
    const summary = result.issues.map(issue => `${issue.code}: ${issue.message}`).join('; ');
    const err = new Error(`Exported artifact failed verification: ${summary}`);
    err.code = 'EXPORT_VERIFICATION_FAILED';
    err.issues = result.issues;
    err.verification = result;
    throw err;
  }
  return result;
}

async function assertValidExportArtifact(input, expected = {}, options = {}) {
  const result = await verifyExportArtifact(input, expected, options);
  if (!result.ok) {
    const summary = result.issues.map(issue => `${issue.code}: ${issue.message}`).join('; ');
    const err = new Error(`Exported artifact failed verification: ${summary}`);
    err.code = 'EXPORT_VERIFICATION_FAILED';
    err.issues = result.issues;
    err.verification = result;
    throw err;
  }
  return result;
}

module.exports = {
  verifyExportMetadata,
  verifyExportArtifact,
  assertValidExportMetadata,
  assertValidExportArtifact
};
