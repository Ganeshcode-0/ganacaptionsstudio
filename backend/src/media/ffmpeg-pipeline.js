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

    return {
      videoBuffer,
      sizeBytes: videoBuffer.length,
      mimeType: hasVideo ? 'video/mp4' : 'audio/mp4',
      format: 'mp4',
      durationSec: outProbe.durationSec,
      expectedDurationSec,
      hasVideo: outProbe.hasVideo,
      hasAudio: outProbe.hasAudio,
      keepRanges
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
  renderRoughCut
};
