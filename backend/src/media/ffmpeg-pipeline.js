/**
 * Gana Captions Studio — Video Processing Pipeline
 *
 * Implements media inspection (ffprobe) and audio extraction (ffmpeg)
 * with timeout enforcement, process kill fallbacks, AbortSignal support,
 * container/codec validation, and guaranteed temporary file cleanup.
 */

'use strict';

const { spawn, execFile } = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { ValidationError, AppError } = require('../errors/app-errors');
const { verifyExportMetadata } = require('./export-artifact-verifier');

// ─── Default Limits & Allowed Formats ──────────────────────────────────────────

const DEFAULT_LIMITS = {
  maxDurationSec: 3600,         // 60 minutes
  maxSizeBytes: 500 * 1024 * 1024, // 500 MB
  probeTimeoutMs: 30_000,        // 30 seconds
  extractTimeoutMs: 180_000,     // 3 minutes
  renderTimeoutMs: 600_000       // 10 minutes
};

const ALLOWED_FORMATS = new Set([
  'mov,mp4,m4a,3gp,3g2,mj2',
  'mp4',
  'matroska,webm',
  'webm',
  'wav',
  'mp3',
  'ogg',
  'flac',
  'aac'
]);

// ─── Binary Detection ──────────────────────────────────────────────────────────

let detectedBinaries = null;

function detectBinaries() {
  if (detectedBinaries) return detectedBinaries;
  detectedBinaries = {
    ffmpeg: process.env.FFMPEG_PATH || 'ffmpeg',
    ffprobe: process.env.FFPROBE_PATH || 'ffprobe'
  };
  return detectedBinaries;
}

function setBinaryPaths({ ffmpeg, ffprobe } = {}) {
  detectedBinaries = {
    ffmpeg: ffmpeg || 'ffmpeg',
    ffprobe: ffprobe || 'ffprobe'
  };
}

async function verifyBinariesAvailable() {
  const bins = detectBinaries();
  const check = (bin) => new Promise((resolve) => {
    execFile(bin, ['-version'], { timeout: 5000 }, (err) => {
      resolve(!err);
    });
  });
  const [ffmpegOk, ffprobeOk] = await Promise.all([
    check(bins.ffmpeg),
    check(bins.ffprobe)
  ]);
  return { ffmpeg: ffmpegOk, ffprobe: ffprobeOk };
}

// ─── Subprocess Runner with Timeouts & Kill Fallback ───────────────────────────

function runCommand(bin, args, options = {}) {
  const {
    timeoutMs = 60_000,
    signal,
    maxBuffer = 20 * 1024 * 1024 // 20 MB stdout/stderr limit
  } = options;

  return new Promise((resolve, reject) => {
    let killed = false;
    let timedOut = false;
    let stdoutData = '';
    let stderrData = '';
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timer = null;
    let killFallbackTimer = null;

    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });

    function cleanupTimers() {
      if (timer) { clearTimeout(timer); timer = null; }
      if (killFallbackTimer) { clearTimeout(killFallbackTimer); killFallbackTimer = null; }
    }

    function killProcess(reason) {
      if (killed) return;
      killed = true;
      try {
        proc.kill('SIGTERM');
      } catch (_) {}
      killFallbackTimer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch (_) {}
      }, 2000);
      if (typeof killFallbackTimer.unref === 'function') killFallbackTimer.unref();
    }

    if (signal) {
      if (signal.aborted) {
        killProcess('AbortSignal already triggered');
        return reject(new AppError('Media operation was aborted.', { code: 'OPERATION_ABORTED', statusCode: 499 }));
      }
      signal.addEventListener('abort', () => {
        killProcess('AbortSignal received');
        cleanupTimers();
        reject(new AppError('Media operation was cancelled.', { code: 'OPERATION_CANCELLED', statusCode: 499 }));
      }, { once: true });
    }

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        killProcess('Execution timed out');
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
    }

    proc.stdout.on('data', (chunk) => {
      stdoutBytes += chunk.length;
      if (stdoutBytes <= maxBuffer) {
        stdoutData += chunk.toString('utf8');
      }
    });

    proc.stderr.on('data', (chunk) => {
      stderrBytes += chunk.length;
      if (stderrBytes <= maxBuffer) {
        stderrData += chunk.toString('utf8');
      }
    });

    proc.on('error', (err) => {
      cleanupTimers();
      if (err.code === 'ENOENT') {
        reject(new AppError(`Binary "${bin}" was not found on PATH. Ensure FFmpeg is installed.`, {
          code: 'FFMPEG_NOT_FOUND',
          statusCode: 500
        }));
      } else {
        reject(err);
      }
    });

    proc.on('close', (code, closeSignal) => {
      cleanupTimers();
      if (timedOut) {
        return reject(new AppError(`Media processing command timed out after ${timeoutMs}ms.`, {
          code: 'MEDIA_PROCESSING_TIMEOUT',
          statusCode: 504
        }));
      }
      if (code !== 0) {
        const errMsg = stderrData.trim() || `Process exited with code ${code} (${closeSignal || 'no signal'})`;
        return reject(new AppError(`Media processing failed: ${errMsg}`, {
          code: 'MEDIA_PROCESS_ERROR',
          statusCode: 422,
          details: { code, stderr: stderrData.slice(-1000) }
        }));
      }
      resolve({ stdout: stdoutData, stderr: stderrData });
    });
  });
}

// ─── Temp File Management Helper ───────────────────────────────────────────────

async function createTempFile(prefix = 'gana-', ext = '.tmp') {
  const tmpDir = process.env.GANA_TEMP_DIR || path.join(os.tmpdir(), 'gana-captions');
  await fsp.mkdir(tmpDir, { recursive: true });
  const uniqueName = `${prefix}${crypto.randomUUID()}${ext}`;
  const filePath = path.join(tmpDir, uniqueName);
  return filePath;
}

async function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    await fsp.unlink(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      // Ignore cleanup error but log in debug
    }
  }
}

// ─── Input Normalizer (Buffer or Authorized Storage Adapter ONLY) ────────────────
// SECURITY RULE: Never accept arbitrary filesystem paths or remote URLs from callers.
// All media inputs must arrive either as in-memory Buffers or server-verified storage objectKeys.

function validateSafeObjectKey(objectKey) {
  if (!objectKey || typeof objectKey !== 'string' || objectKey.includes('\0') || objectKey.includes('\\')) {
    throw new ValidationError('Invalid storage object key.');
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(objectKey)) {
    throw new ValidationError('Remote URLs and protocol schemes are forbidden in media staging.');
  }
  const clean = objectKey.replace(/^\/+/, '');
  const segs = clean.split('/');
  if (segs.some(s => !s || s === '.' || s === '..')) {
    throw new ValidationError('Path traversal is forbidden in storage object key.');
  }
  return clean;
}

async function stageInputToDisk(input, storage) {
  if (typeof input === 'string' || (input && (input.filePath || input.url || input.mediaUrl))) {
    throw new ValidationError('Direct filesystem paths and remote URLs are forbidden in media pipeline. Provide a Buffer or authorized storage object.');
  }

  if (Buffer.isBuffer(input)) {
    const tempPath = await createTempFile('input-', '.tmp');
    await fsp.writeFile(tempPath, input);
    return { filePath: tempPath, isTemp: true };
  }

  if (input && Buffer.isBuffer(input.buffer)) {
    const tempPath = await createTempFile('input-', input.extension || '.tmp');
    await fsp.writeFile(tempPath, input.buffer);
    return { filePath: tempPath, isTemp: true };
  }

  if (input && input.objectKey && storage) {
    const safeKey = validateSafeObjectKey(input.objectKey);
    const tempPath = await createTempFile('input-', path.extname(safeKey) || '.tmp');
    const getArg = (input.bucket && storage.constructor && storage.constructor.name === 'R2StorageAdapter')
      ? { bucket: input.bucket, key: safeKey }
      : safeKey;
    const buffer = await storage.getObject(getArg);
    await fsp.writeFile(tempPath, buffer);
    return { filePath: tempPath, isTemp: true };
  }

  throw new ValidationError('Invalid input provided to media pipeline. Expected Buffer or authorized storage object.');
}

// ─── Probe Media (FFprobe) ────────────────────────────────────────────────────

/**
 * Inspects media file container, duration, video/audio streams, and validates limits.
 */
async function probeMedia(input, options = {}) {
  const bins = detectBinaries();
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const timeoutMs = options.timeoutMs || limits.probeTimeoutMs;
  let staged = null;

  try {
    staged = await stageInputToDisk(input, options.storage);
    const args = [
      '-v', 'error',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      staged.filePath
    ];

    const result = await runCommand(bins.ffprobe, args, {
      timeoutMs,
      signal: options.signal
    });

    let data;
    try {
      data = JSON.parse(result.stdout);
    } catch (parseErr) {
      throw new AppError('Invalid JSON returned by ffprobe.', {
        code: 'FFPROBE_PARSE_ERROR',
        statusCode: 422
      });
    }

    if (!data.format) {
      throw new ValidationError('Corrupt or unrecognized media file container.');
    }

    const formatName = data.format.format_name || '';
    const durationSec = parseFloat(data.format.duration) || 0;
    const sizeBytes = parseInt(data.format.size, 10) || 0;

    // Check size limit
    if (limits.maxSizeBytes && sizeBytes > limits.maxSizeBytes) {
      throw new ValidationError(
        `Media file size (${(sizeBytes / (1024 * 1024)).toFixed(1)}MB) exceeds limit of ${(limits.maxSizeBytes / (1024 * 1024)).toFixed(0)}MB.`
      );
    }

    // Check duration limit
    if (limits.maxDurationSec && durationSec > limits.maxDurationSec) {
      throw new ValidationError(
        `Media duration (${durationSec.toFixed(1)}s) exceeds maximum allowed duration (${limits.maxDurationSec}s).`
      );
    }

    const streams = data.streams || [];
    const videoStream = streams.find(s => s.codec_type === 'video') || null;
    const audioStream = streams.find(s => s.codec_type === 'audio') || null;

    if (!videoStream && !audioStream) {
      throw new ValidationError('Media file contains neither video nor audio streams.');
    }

    const info = {
      format: formatName,
      durationSec,
      sizeBytes,
      hasVideo: Boolean(videoStream),
      hasAudio: Boolean(audioStream),
      video: videoStream ? {
        codec: videoStream.codec_name,
        width: videoStream.width,
        height: videoStream.height,
        fps: evalFps(videoStream.r_frame_rate || videoStream.avg_frame_rate),
        bitrate: parseInt(videoStream.bit_rate, 10) || null
      } : null,
      audio: audioStream ? {
        codec: audioStream.codec_name,
        sampleRate: parseInt(audioStream.sample_rate, 10) || null,
        channels: audioStream.channels || null,
        bitrate: parseInt(audioStream.bit_rate, 10) || null
      } : null
    };

    return info;
  } finally {
    if (staged && staged.isTemp) {
      await safeUnlink(staged.filePath);
    }
  }
}

function evalFps(fpsString) {
  if (!fpsString) return 30;
  const parts = fpsString.split('/');
  if (parts.length === 2) {
    const num = parseFloat(parts[0]);
    const den = parseFloat(parts[1]);
    return den > 0 ? Math.round((num / den) * 100) / 100 : 30;
  }
  return parseFloat(fpsString) || 30;
}

// ─── Extract Audio to 16kHz Mono WAV (FFmpeg) ──────────────────────────────────

/**
 * Extracts audio track from video/audio to 16kHz mono 16-bit PCM WAV.
 * Optimal format for Google Gemini, Sarvam, Groq, and Whisper AI speech models.
 */
async function extractAudio(input, options = {}) {
  const bins = detectBinaries();
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const timeoutMs = options.timeoutMs || limits.extractTimeoutMs;
  let staged = null;
  let outWavPath = null;

  try {
    staged = await stageInputToDisk(input, options.storage);
    outWavPath = await createTempFile('audio-', '.wav');

    // ffmpeg -y -i <input> -vn -acodec pcm_s16le -ar 16000 -ac 1 <output.wav>
    const args = [
      '-y',
      '-i', staged.filePath,
      '-vn',
      '-acodec', 'pcm_s16le',
      '-ar', '16000',
      '-ac', '1',
      outWavPath
    ];

    await runCommand(bins.ffmpeg, args, {
      timeoutMs,
      signal: options.signal
    });

    const wavBuffer = await fsp.readFile(outWavPath);
    const stats = await fsp.stat(outWavPath);

    // Compute duration from 16kHz 16-bit mono PCM:
    // Sample rate: 16000 samples/sec * 2 bytes/sample * 1 channel = 32000 bytes/sec
    // WAV header is 44 bytes
    const pcmBytes = Math.max(0, stats.size - 44);
    const durationSec = Math.round((pcmBytes / 32000) * 100) / 100;

    const result = {
      audioBuffer: wavBuffer,
      sizeBytes: stats.size,
      durationSec,
      format: 'wav',
      sampleRate: 16000,
      channels: 1
    };

    // If storage destination is provided, upload the extracted WAV
    if (options.storage && options.targetKey) {
      await options.storage.putObject({
        bucket: options.targetBucket,
        key: options.targetKey,
        body: wavBuffer,
        contentType: 'audio/wav'
      });
      result.objectKey = options.targetKey;
    }

    return result;
  } finally {
    if (staged && staged.isTemp) {
      await safeUnlink(staged.filePath);
    }
    if (outWavPath) {
      await safeUnlink(outWavPath);
    }
  }
}

// ─── Render Export with Subtitles (FFmpeg) ────────────────────────────────────

/**
 * Server-side render export: burns subtitles or muxes audio/video into MP4.
 */
async function renderExport(payload, options = {}) {
  const bins = detectBinaries();
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const timeoutMs = options.timeoutMs || limits.renderTimeoutMs;
  let stagedVideo = null;
  let stagedSubtitles = null;
  let outMp4Path = null;

  try {
    stagedVideo = await stageInputToDisk(payload.videoInput, options.storage);
    outMp4Path = await createTempFile('export-', '.mp4');

    const args = ['-y', '-i', stagedVideo.filePath];

    // If subtitle file/content is provided, write to temp SRT and burn in
    if (payload.subtitles) {
      stagedSubtitles = await createTempFile('subs-', '.srt');
      const srtText = typeof payload.subtitles === 'string'
        ? payload.subtitles
        : payload.subtitles.toString('utf8');
      await fsp.writeFile(stagedSubtitles, srtText, 'utf8');

      // Windows paths in ffmpeg subtitle filter must escape colons and backslashes
      const escapedSubPath = stagedSubtitles.replace(/\\/g, '/').replace(/:/g, '\\:');
      args.push('-vf', `subtitles='${escapedSubPath}'`);
    }

    args.push(
      '-c:v', 'libx264',
      '-preset', 'fast',
      '-crf', '23',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-movflags', '+faststart',
      outMp4Path
    );

    if (options.onProgress) {
      await options.onProgress(30);
    }

    await runCommand(bins.ffmpeg, args, {
      timeoutMs,
      signal: options.signal
    });

    if (options.onProgress) {
      await options.onProgress(85);
    }

    const videoBuffer = await fsp.readFile(outMp4Path);
    const stats = await fsp.stat(outMp4Path);

    const result = {
      videoBuffer,
      sizeBytes: stats.size,
      mimeType: 'video/mp4',
      format: 'mp4'
    };

    if (options.storage && options.targetKey) {
      await options.storage.putObject({
        bucket: options.targetBucket,
        key: options.targetKey,
        body: videoBuffer,
        contentType: 'video/mp4'
      });
      result.objectKey = options.targetKey;
    }

    return result;
  } finally {
    if (stagedVideo && stagedVideo.isTemp) {
      await safeUnlink(stagedVideo.filePath);
    }
    if (stagedSubtitles) {
      await safeUnlink(stagedSubtitles);
    }
    if (outMp4Path) {
      await safeUnlink(outMp4Path);
    }
  }
}

// ─── Silence Detection (silencedetect) ────────────────────────────────────────

/**
 * Detects silence periods in media using FFmpeg's silencedetect audio filter.
 *
 * @param {string|Buffer|object} input File path, Buffer, or storage object descriptor
 * @param {object} options
 * @param {number} [options.noiseThresholdDb=-30] Silence noise threshold in dB
 * @param {number} [options.minDurationSec=0.5] Minimum silence duration in seconds
 * @param {AbortSignal} [options.signal] Abort signal for cancellation
 * @param {object} [options.storage] Storage adapter for resolving objectKeys
 * @param {number} [options.sourceDurationSec] Total source duration in seconds
 * @param {number} [options.timeoutMs=60000] Subprocess timeout in ms
 * @returns {Promise<Array<{startSec: number, endSec: number, durationSec: number, reason: string, confidence: number}>>}
 */
async function detectSilence(input, options = {}) {
  const {
    noiseThresholdDb = -30,
    minDurationSec = 0.5,
    signal,
    storage,
    sourceDurationSec,
    timeoutMs = 60_000
  } = options;

  const bins = detectBinaries();
  let staged = null;

  try {
    staged = await stageInputToDisk(input, storage);

    // Run ffmpeg silencedetect filter; output to null sink
    const args = [
      '-y',
      '-i', staged.filePath,
      '-af', `silencedetect=noise=${noiseThresholdDb}dB:d=${minDurationSec}`,
      '-f', 'null',
      '-'
    ];

    const result = await runCommand(bins.ffmpeg, args, { signal, timeoutMs });
    const stderr = result.stderr || '';

    const lines = stderr.split(/\r?\n/);
    const cuts = [];
    let currentStart = null;

    for (const line of lines) {
      const startMatch = line.match(/silence_start:\s*([0-9]+(?:\.[0-9]+)?)/);
      if (startMatch) {
        currentStart = parseFloat(startMatch[1]);
        continue;
      }

      const endMatch = line.match(/silence_end:\s*([0-9]+(?:\.[0-9]+)?)(?:\s*\|\s*silence_duration:\s*([0-9]+(?:\.[0-9]+)?))?/);
      if (endMatch && currentStart !== null) {
        const endSec = parseFloat(endMatch[1]);
        const durSec = endMatch[2] ? parseFloat(endMatch[2]) : Math.max(0, endSec - currentStart);
        const roundedStart = Math.round(currentStart * 1000) / 1000;
        const roundedEnd = Math.round(endSec * 1000) / 1000;
        const roundedDur = Math.round(durSec * 1000) / 1000;

        if (roundedEnd > roundedStart) {
          cuts.push({
            startSec: roundedStart,
            endSec: roundedEnd,
            durationSec: roundedDur,
            reason: 'silence_pause',
            confidence: 0.95
          });
        }
        currentStart = null;
      }
    }

    if (currentStart !== null && typeof sourceDurationSec === 'number' && sourceDurationSec > currentStart) {
      const roundedStart = Math.round(currentStart * 1000) / 1000;
      const roundedEnd = Math.round(sourceDurationSec * 1000) / 1000;
      cuts.push({
        startSec: roundedStart,
        endSec: roundedEnd,
        durationSec: Math.round((roundedEnd - roundedStart) * 1000) / 1000,
        reason: 'silence_pause',
        confidence: 0.95
      });
    }

    return cuts;
  } finally {
    if (staged && staged.isTemp) {
      await safeUnlink(staged.filePath);
    }
  }
}

// ─── Visual Scene Change Detection (FFmpeg select/showinfo) ──────────────────

/**
 * Detects visual shot/scene boundaries using FFmpeg's `select='gt(scene, threshold)'` filter.
 * Returns array of scene-change timestamps in seconds.
 */
async function detectSceneChanges(input, options = {}) {
  const {
    sceneThreshold = 0.35,
    signal,
    storage,
    timeoutMs = 60_000
  } = options;

  const bins = detectBinaries();
  let staged = null;

  try {
    staged = await stageInputToDisk(input, storage);
    const args = [
      '-y',
      '-i', staged.filePath,
      '-vf', `select='gt(scene,${sceneThreshold})',showinfo`,
      '-f', 'null',
      '-'
    ];
    const result = await runCommand(bins.ffmpeg, args, { signal, timeoutMs });
    const stderr = result.stderr || '';
    const timestamps = [];
    for (const line of stderr.split(/\r?\n/)) {
      const m = line.match(/pts_time:\s*([0-9]+(?:\.[0-9]+)?)/);
      if (m) {
        timestamps.push(Math.round(parseFloat(m[1]) * 1000) / 1000);
      }
    }
    return timestamps;
  } finally {
    if (staged && staged.isTemp) {
      await safeUnlink(staged.filePath);
    }
  }
}

// ─── Real Rough Cut MP4 Rendering (Keep-Ranges + A/V Sync Concat) ────────────

/**
 * Renders a real playable MP4 from validated keepRanges using FFmpeg filter_complex.
 * Synchronizes video and audio streams (or renders audio-only/video-only if source lacks a stream),
 * applies tiny audio micro-fades at cut boundaries to avoid clicks, probes the rendered file
 * to guarantee real duration & playability, and cleans up all temp files on every exit path.
 */
async function renderRoughCut(input, keepRanges = [], options = {}) {
  if (!Array.isArray(keepRanges) || keepRanges.length === 0) {
    throw new ValidationError('At least one non-empty keep range is required to render a rough cut.');
  }

  for (let i = 0; i < keepRanges.length; i++) {
    const r = keepRanges[i];
    if (typeof r.startSec !== 'number' || typeof r.endSec !== 'number' || r.startSec < 0 || r.endSec <= r.startSec) {
      throw new ValidationError(`Invalid keepRange at index ${i}: startSec=${r.startSec}, endSec=${r.endSec}`);
    }
    if (i > 0 && r.startSec < keepRanges[i - 1].endSec - 0.001) {
      throw new ValidationError(`keepRanges must be sorted and non-overlapping (index ${i}).`);
    }
  }

  const bins = detectBinaries();
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const timeoutMs = options.timeoutMs || limits.renderTimeoutMs;
  let staged = null;
  let outMp4Path = null;

  try {
    staged = await stageInputToDisk(input, options.storage);
    const probe = await probeMedia(await fsp.readFile(staged.filePath), {
      timeoutMs: limits.probeTimeoutMs,
      signal: options.signal
    });

    if (options.onProgress) await options.onProgress(15);

    const hasVideo = probe.hasVideo;
    const hasAudio = probe.hasAudio;
    if (!hasVideo && !hasAudio) {
      throw new ValidationError('Source media has neither video nor audio streams.');
    }

    const filterParts = [];
    const concatInputs = [];
    const fadeSec = 0.015;

    keepRanges.forEach((seg, idx) => {
      const s = seg.startSec.toFixed(3);
      const e = seg.endSec.toFixed(3);
      const segDur = Math.max(0.05, seg.endSec - seg.startSec);

      if (hasVideo) {
        filterParts.push(`[0:v]trim=start=${s}:end=${e},setpts=PTS-STARTPTS[v${idx}]`);
        concatInputs.push(`[v${idx}]`);
      }
      if (hasAudio) {
        const fadeOutStart = Math.max(0, segDur - fadeSec).toFixed(3);
        const fadeClause = segDur > fadeSec * 3
          ? `,afade=t=in:st=0:d=${fadeSec},afade=t=out:st=${fadeOutStart}:d=${fadeSec}`
          : '';
        filterParts.push(`[0:a]atrim=start=${s}:end=${e},asetpts=PTS-STARTPTS${fadeClause}[a${idx}]`);
        concatInputs.push(`[a${idx}]`);
      }
    });

    const vCount = hasVideo ? 1 : 0;
    const aCount = hasAudio ? 1 : 0;
    const outPads = [hasVideo ? '[outv]' : '', hasAudio ? '[outa]' : ''].filter(Boolean).join('');
    filterParts.push(`${concatInputs.join('')}concat=n=${keepRanges.length}:v=${vCount}:a=${aCount}${outPads}`);

    outMp4Path = await createTempFile('roughcut-', '.mp4');
    const args = ['-y', '-i', staged.filePath, '-filter_complex', filterParts.join(';')];

    if (hasVideo) {
      args.push('-map', '[outv]', '-c:v', 'libx264', '-preset', 'fast', '-crf', '23', '-pix_fmt', 'yuv420p');
    }
    if (hasAudio) {
      args.push('-map', '[outa]', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000');
    }
    args.push('-movflags', '+faststart', outMp4Path);

    if (options.onProgress) await options.onProgress(40);

    await runCommand(bins.ffmpeg, args, {
      timeoutMs,
      signal: options.signal
    });

    if (options.onProgress) await options.onProgress(85);

    const videoBuffer = await fsp.readFile(outMp4Path);
    const outProbe = await probeMedia(videoBuffer, {
      timeoutMs: limits.probeTimeoutMs,
      signal: options.signal
    });

    const expectedDurationSec = Math.round(
      keepRanges.reduce((sum, r) => sum + (r.endSec - r.startSec), 0) * 1000
    ) / 1000;

    const verification = verifyExportMetadata(outProbe, {
      container: 'mp4',
      requireVideo: hasVideo,
      requireAudio: hasAudio,
      evenDimensions: hasVideo,
      durationSec: expectedDurationSec,
      durationToleranceSec: Math.max(0.5, expectedDurationSec * 0.05),
      minSizeBytes: 1,
      sourceVideo: probe?.video || undefined,
      allowUpscale: Boolean(options.allowUpscale)
    });
    if (!verification.ok) {
      throw new ValidationError(
        `Rough-cut export failed verification: ${verification.issues.map(i => i.code).join(', ')}`,
        { code: 'EXPORT_VERIFICATION_FAILED', issues: verification.issues }
      );
    }

    return {
      videoBuffer,
      sizeBytes: videoBuffer.length,
      mimeType: hasVideo ? 'video/mp4' : 'audio/mp4',
      format: 'mp4',
      durationSec: outProbe.durationSec,
      expectedDurationSec,
      hasVideo: outProbe.hasVideo,
      hasAudio: outProbe.hasAudio,
      keepRanges,
      verification
    };
  } finally {
    if (staged && staged.isTemp) {
      await safeUnlink(staged.filePath);
    }
    if (outMp4Path) {
      await safeUnlink(outMp4Path);
    }
  }
}

// ─── Multi-Track & Jump-Cut Composited Rough Cut MP4 Rendering ────────────────

function makeEvenInt(num, minVal = 16) {
  const rounded = Math.max(minVal, Math.round(Number(num) || minVal));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

/**
 * Renders a multi-track timeline compositing plan (from buildCompositingPlan) with:
 *   - Base V1 cuts & punch-in zoom/pan transforms
 *   - V2/V3+ overlays (PiP, Full-screen B-roll, Split Screen, Cutaway, Images)
 *   - Audio tracks (A1, A2, unmuted B-roll) synchronized via micro-fades, volume, adelay & amix
 *   - Real ffprobe output verification & guaranteed temp scratch cleanup
 */
async function renderMultiTrackRoughCut(plan, assetInputs = {}, options = {}) {
  if (!plan || !Array.isArray(plan.videoLayers)) {
    throw new ValidationError('Valid compositing plan with videoLayers is required.');
  }
  const totalDur = Math.max(0, Number(plan.durationSec) || 0);
  if (totalDur <= 0.05) {
    throw new ValidationError('Timeline duration must exceed 0.05s to render.');
  }

  const assetMap = assetInputs instanceof Map
    ? assetInputs
    : new Map(Object.entries(assetInputs || {}));

  const bins = detectBinaries();
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const timeoutMs = options.timeoutMs || limits.renderTimeoutMs;

  const stagedAssets = new Map(); // assetId -> { filePath, isTemp, inputIndex, probe, isImage }
  const orderedInputs = [];
  let outMp4Path = null;

  try {
    // 1. Collect and stage every referenced asset once
    const referencedIds = new Set([
      ...plan.videoLayers.map(l => l.assetId),
      ...(plan.audioSegments || []).map(a => a.assetId)
    ]);

    for (const assetId of referencedIds) {
      if (options.signal?.aborted) {
        throw new AppError('Multi-track render aborted.', { code: 'OPERATION_ABORTED', statusCode: 499 });
      }
      const rawSpec = assetMap.get(assetId);
      if (!rawSpec) {
        throw new ValidationError(`Missing media input buffer/asset for timeline assetId "${assetId}".`);
      }
      const staged = await stageInputToDisk(rawSpec, options.storage);
      const isImageLayer = plan.videoLayers.some(l => l.assetId === assetId && l.kind === 'image');
      const inputIndex = orderedInputs.length;
      const entry = {
        assetId,
        filePath: staged.filePath,
        isTemp: staged.isTemp,
        inputIndex,
        probe: { hasVideo: true, hasAudio: false, width: plan.width, height: plan.height },
        isImage: isImageLayer
      };
      // Register staged entry IMMEDIATELY so finally cleanup unlinks it even if probe/signal throws!
      stagedAssets.set(assetId, entry);
      orderedInputs.push(entry);

      if (!isImageLayer) {
        const buf = await fsp.readFile(staged.filePath);
        entry.probe = await probeMedia(buf, { timeoutMs: limits.probeTimeoutMs, signal: options.signal });
      }
    }

    if (options.onProgress) await options.onProgress(20);

    // Resolve output resolution from options or primary video layer probe
    const primaryAssetId = plan.videoLayers.find(l => l.trackId === 'V1')?.assetId || plan.videoLayers[0]?.assetId;
    const primaryEntry = primaryAssetId ? stagedAssets.get(primaryAssetId) : null;
    const outW = makeEvenInt(options.width || primaryEntry?.probe?.width || plan.width || 1280);
    const outH = makeEvenInt(options.height || primaryEntry?.probe?.height || plan.height || 720);
    const fps = Math.max(12, Math.min(60, Number(options.fps || plan.fps || 30)));

    const args = ['-y'];
    for (const inp of orderedInputs) {
      if (inp.isImage) {
        args.push('-loop', '1', '-i', inp.filePath);
      } else {
        args.push('-i', inp.filePath);
      }
    }

    const filterParts = [];
    const hasVideoOut = plan.videoLayers.length > 0;
    const activeVideoLayers = plan.videoLayers.filter(l => {
      const st = stagedAssets.get(l.assetId);
      return st && (st.isImage || st.probe.hasVideo);
    });

    let currentCanvasPad = null;
    if (hasVideoOut && activeVideoLayers.length > 0) {
      filterParts.push(`color=c=black:s=${outW}x${outH}:r=${fps}:d=${totalDur.toFixed(3)}[canvas0]`);
      currentCanvasPad = '[canvas0]';

      activeVideoLayers.forEach((layer, idx) => {
        const st = stagedAssets.get(layer.assetId);
        const inIdx = st.inputIndex;
        const tf = layer.transform || {};
        const crop = tf.crop || { x: 0, y: 0, width: 1, height: 1 };
        const sIn = Math.max(0, Number(layer.sourceInSec) || 0).toFixed(3);
        const sOut = Math.max(Number(layer.sourceInSec) + 0.05, Number(layer.sourceOutSec) || layer.durationSec).toFixed(3);
        const tlStart = Math.max(0, Number(layer.timelineStartSec) || 0);
        const tlEnd = Math.max(tlStart + 0.05, Number(layer.timelineEndSec) || (tlStart + layer.durationSec));

        const clipDuration = Math.max(0.05, Number(layer.durationSec) || (tlEnd - tlStart));
        const fadeInSec = Math.min(Math.max(0, Number(layer.fadeInSec) || 0), clipDuration / 3);
        const fadeOutSec = Math.min(Math.max(0, Number(layer.fadeOutSec) || 0), clipDuration / 3);
        const chain = st.isImage
          ? [`trim=duration=${clipDuration.toFixed(3)},setpts=PTS-STARTPTS,fps=${fps}`]
          : [`trim=start=${sIn}:end=${sOut},setpts=PTS-STARTPTS,fps=${fps}`];

        // Fade transitions are applied in clip-local time before the timeline offset,
        // so browser preview and FFmpeg export use the same clip-relative boundaries.
        if (fadeInSec > 0.002 || fadeOutSec > 0.002) {
          chain.push('format=rgba');
          if (fadeInSec > 0.002) chain.push(`fade=t=in:st=0:d=${fadeInSec.toFixed(3)}:alpha=1`);
          if (fadeOutSec > 0.002) chain.push(`fade=t=out:st=${Math.max(0, clipDuration - fadeOutSec).toFixed(3)}:d=${fadeOutSec.toFixed(3)}:alpha=1`);
        }
        chain.push(`setpts=PTS+${tlStart.toFixed(3)}/TB`);

        // Explicit clip crop before scaling
        if (crop.width < 0.999 || crop.height < 0.999 || crop.x > 0.001 || crop.y > 0.001) {
          chain.push(`crop=iw*${crop.width.toFixed(3)}:ih*${crop.height.toFixed(3)}:iw*${crop.x.toFixed(3)}:ih*${crop.y.toFixed(3)}`);
        }

        let boxX = 0;
        let boxY = 0;
        const mode = layer.overlayMode || 'base';

        if (mode === 'base' || mode === 'fullscreen_broll' || mode === 'cutaway') {
          chain.push(`scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2,setsar=1`);
          const zScale = Math.max(1.0, Math.min(2.5, Number(tf.scale ?? 1.0)));
          if (zScale > 1.005) {
            const zW = makeEvenInt(outW * zScale, outW);
            const zH = makeEvenInt(outH * zScale, outH);
            const panX = Math.max(0, Math.min(zW - outW, Math.round(((zW - outW) / 2) + (Number(tf.x || 0) * (zW - outW)))));
            const panY = Math.max(0, Math.min(zH - outH, Math.round(((zH - outH) / 2) + (Number(tf.y || 0) * (zH - outH)))));
            chain.push(`scale=${zW}:${zH},crop=${outW}:${outH}:${panX}:${panY}`);
          }
        } else {
          const boxW = makeEvenInt(Math.max(16, outW * (tf.widthNorm ?? (mode === 'split_screen' ? 0.5 : 0.3))), 16);
          const boxH = makeEvenInt(Math.max(16, outH * (tf.heightNorm ?? (mode === 'split_screen' ? 1.0 : 0.3))), 16);
          boxX = Math.max(0, Math.min(outW - boxW, Math.round(outW * (tf.x ?? (mode === 'split_screen' ? 0.5 : 0.66)))));
          boxY = Math.max(0, Math.min(outH - boxH, Math.round(outH * (tf.y ?? 0.04))));
          if (tf.fitMode === 'contain') {
            chain.push(`scale=${boxW}:${boxH}:force_original_aspect_ratio=decrease,pad=${boxW}:${boxH}:(ow-iw)/2:(oh-ih)/2,setsar=1`);
          } else {
            chain.push(`scale=${boxW}:${boxH}:force_original_aspect_ratio=increase,crop=${boxW}:${boxH},setsar=1`);
          }
        }

        const opacity = Number(tf.opacity ?? 1.0);
        if (opacity < 0.99) {
          chain.push(`format=rgba,colorchannelmixer=aa=${Math.max(0.05, opacity).toFixed(2)}`);
        }

        const layerPad = `[vlay${idx}]`;
        const nextCanvasPad = `[canvas${idx + 1}]`;
        filterParts.push(`[${inIdx}:v]${chain.join(',')}${layerPad}`);
        filterParts.push(`${currentCanvasPad}${layerPad}overlay=x=${boxX}:y=${boxY}:enable='between(t,${tlStart.toFixed(3)},${tlEnd.toFixed(3)})'${nextCanvasPad}`);
        currentCanvasPad = nextCanvasPad;
      });
    }

    // Build mixed audio graph
    const activeAudio = (plan.audioSegments || []).filter(seg => {
      const st = stagedAssets.get(seg.assetId);
      return st && !st.isImage && st.probe.hasAudio;
    });

    let outAudioPad = null;
    if (activeAudio.length > 0) {
      const audioPads = [];
      activeAudio.forEach((seg, aIdx) => {
        const st = stagedAssets.get(seg.assetId);
        const sIn = Math.max(0, Number(seg.sourceInSec) || 0).toFixed(3);
        const sOut = Math.max(Number(seg.sourceInSec) + 0.05, Number(seg.sourceOutSec) || seg.durationSec).toFixed(3);
        const segDur = Math.max(0.05, Number(seg.durationSec) || 0.05);
        const fadeIn = Math.min(Number(seg.fadeInSec ?? 0.015), segDur / 3);
        const fadeOut = Math.min(Number(seg.fadeOutSec ?? 0.015), segDur / 3);
        const delayMs = Math.max(0, Math.round((Number(seg.timelineStartSec) || 0) * 1000));
        const vol = Math.max(0, Math.min(2.0, Number(seg.volume ?? 1.0)));

        const aChain = [`atrim=start=${sIn}:end=${sOut},asetpts=PTS-STARTPTS`];
        if (fadeIn > 0.002) aChain.push(`afade=t=in:st=0:d=${fadeIn.toFixed(3)}`);
        if (fadeOut > 0.002) aChain.push(`afade=t=out:st=${Math.max(0, segDur - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}`);
        aChain.push(`volume=${vol.toFixed(3)}`);
        aChain.push('aformat=channel_layouts=stereo:sample_rates=48000');
        if (delayMs > 0) aChain.push(`adelay=${delayMs}|${delayMs}`);

        const pad = `[aud${aIdx}]`;
        audioPads.push(pad);
        filterParts.push(`[${st.inputIndex}:a]${aChain.join(',')}${pad}`);
      });

      filterParts.push(
        `${audioPads.join('')}amix=inputs=${audioPads.length}:duration=longest:dropout_transition=0:normalize=0,atrim=0:${totalDur.toFixed(3)},asetpts=PTS-STARTPTS[outa]`
      );
      outAudioPad = '[outa]';
    }

    if (!currentCanvasPad && !outAudioPad) {
      throw new ValidationError('No playable video or audio streams found for multi-track render.');
    }

    outMp4Path = await createTempFile('roughcut-mt-', '.mp4');
    args.push('-filter_complex', filterParts.join(';'));
    if (currentCanvasPad) {
      args.push('-map', currentCanvasPad, '-c:v', 'libx264', '-preset', 'fast', '-crf', '23', '-pix_fmt', 'yuv420p');
    }
    if (outAudioPad) {
      args.push('-map', outAudioPad, '-c:a', 'aac', '-b:a', '128k', '-ar', '48000');
    }
    args.push('-t', totalDur.toFixed(3), '-movflags', '+faststart', outMp4Path);

    if (options.onProgress) await options.onProgress(45);

    await runCommand(bins.ffmpeg, args, {
      timeoutMs,
      signal: options.signal
    });

    if (options.onProgress) await options.onProgress(85);

    const videoBuffer = await fsp.readFile(outMp4Path);
    const outProbe = await probeMedia(videoBuffer, {
      timeoutMs: limits.probeTimeoutMs,
      signal: options.signal
    });

    const verification = verifyExportMetadata(outProbe, {
      container: 'mp4',
      requireVideo: Boolean(currentCanvasPad),
      requireAudio: Boolean(outAudioPad),
      evenDimensions: Boolean(currentCanvasPad),
      width: currentCanvasPad ? outW : undefined,
      height: currentCanvasPad ? outH : undefined,
      durationSec: totalDur,
      durationToleranceSec: Math.max(0.5, totalDur * 0.05),
      minSizeBytes: 1
    });
    if (!verification.ok) {
      throw new ValidationError(
        `Multi-track export failed verification: ${verification.issues.map(i => i.code).join(', ')}`,
        { code: 'EXPORT_VERIFICATION_FAILED', issues: verification.issues }
      );
    }

    return {
      videoBuffer,
      sizeBytes: videoBuffer.length,
      mimeType: outProbe.hasVideo ? 'video/mp4' : 'audio/mp4',
      format: 'mp4',
      durationSec: outProbe.durationSec,
      expectedDurationSec: totalDur,
      width: outProbe.width || outW,
      height: outProbe.height || outH,
      hasVideo: outProbe.hasVideo,
      hasAudio: outProbe.hasAudio,
      compositingPlan: plan,
      verification
    };
  } finally {
    for (const entry of stagedAssets.values()) {
      if (entry.isTemp) {
        await safeUnlink(entry.filePath);
      }
    }
    if (outMp4Path) {
      await safeUnlink(outMp4Path);
    }
  }
}

// ─── Module Exports ────────────────────────────────────────────────────────────

module.exports = {
  DEFAULT_LIMITS,
  ALLOWED_FORMATS,
  detectBinaries,
  setBinaryPaths,
  verifyBinariesAvailable,
  runCommand,
  createTempFile,
  safeUnlink,
  probeMedia,
  extractAudio,
  renderExport,
  detectSilence,
  detectSceneChanges,
  renderRoughCut,
  renderMultiTrackRoughCut
};
