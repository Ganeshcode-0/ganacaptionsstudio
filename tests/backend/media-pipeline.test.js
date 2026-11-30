/**
 * Automated tests for FFmpeg & FFprobe media processing pipeline.
 *
 * Verifies:
 *   1. Binary availability & path configuration
 *   2. Container, stream, and metadata probing
 *   3. Enforcing file size and duration limits
 *   4. Extracting audio to 16kHz mono WAV format
 *   5. Temp file tracking and guaranteed cleanup
 *   6. Subprocess timeout enforcement and AbortSignal cancellation
 *   7. Graceful failure on corrupt or unsupported media
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {
  probeMedia,
  extractAudio,
  renderExport,
  verifyBinariesAvailable,
  detectBinaries,
  setBinaryPaths,
  createTempFile,
  safeUnlink
} = require('../../backend/src/media/ffmpeg-pipeline');

// ─── Synthetic Test Media Generator (WAV PCM 16kHz Mono) ──────────────────────

function createSyntheticWav(durationSeconds = 1, sampleRate = 16000) {
  const numSamples = Math.floor(sampleRate * durationSeconds);
  const dataBytes = numSamples * 2; // 16-bit = 2 bytes per sample
  const buffer = Buffer.alloc(44 + dataBytes);

  // RIFF chunk descriptor
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);

  // 'fmt ' sub-chunk
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);          // Subchunk1Size (16 for PCM)
  buffer.writeUInt16LE(1, 20);           // AudioFormat (1 = PCM)
  buffer.writeUInt16LE(1, 22);           // NumChannels (1 = mono)
  buffer.writeUInt32LE(sampleRate, 24);  // SampleRate
  buffer.writeUInt32LE(sampleRate * 2, 28); // ByteRate (SampleRate * NumChannels * BitsPerSample/8)
  buffer.writeUInt16LE(2, 32);           // BlockAlign (NumChannels * BitsPerSample/8)
  buffer.writeUInt16LE(16, 34);          // BitsPerSample

  // 'data' sub-chunk
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);

  // Generate 440Hz sine wave tone
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const sample = Math.sin(2 * Math.PI * 440 * t) * 16000;
    buffer.writeInt16LE(Math.floor(sample), 44 + i * 2);
  }

  return buffer;
}

// ─── Tests ───────────────────────────────────────────────────────────────────

test('media-pipeline: binary detection identifies system ffmpeg & ffprobe', async () => {
  const detected = detectBinaries();
  assert.ok(detected.ffmpeg);
  assert.ok(detected.ffprobe);

  const available = await verifyBinariesAvailable();
  assert.strictEqual(typeof available.ffmpeg, 'boolean');
  assert.strictEqual(typeof available.ffprobe, 'boolean');
});

test('media-pipeline: temp file management creates and cleans up uniquely', async () => {
  const tempPath = await createTempFile('test-', '.dat');
  assert.ok(fs.existsSync(path.dirname(tempPath)));
  await fsp.writeFile(tempPath, 'temporary payload');
  assert.ok(fs.existsSync(tempPath));

  await safeUnlink(tempPath);
  assert.strictEqual(fs.existsSync(tempPath), false);

  // safeUnlink on nonexistent file must not throw
  await safeUnlink(tempPath);
});

test('media-pipeline: probeMedia correctly inspects container and audio streams', async () => {
  const wavBuffer = createSyntheticWav(1.5, 16000);
  const info = await probeMedia(wavBuffer);

  assert.ok(info.format.includes('wav'));
  assert.ok(info.hasAudio);
  assert.strictEqual(info.hasVideo, false);
  assert.ok(info.durationSec >= 1.4 && info.durationSec <= 1.6);
  assert.strictEqual(info.audio.sampleRate, 16000);
  assert.strictEqual(info.audio.channels, 1);
});

test('media-pipeline: probeMedia enforces duration limit', async () => {
  const wavBuffer = createSyntheticWav(2.0, 16000);
  await assert.rejects(
    probeMedia(wavBuffer, { limits: { maxDurationSec: 1.0 } }),
    /exceeds maximum allowed duration/
  );
});

test('media-pipeline: probeMedia enforces max file size limit', async () => {
  const wavBuffer = createSyntheticWav(1.0, 16000);
  await assert.rejects(
    probeMedia(wavBuffer, { limits: { maxSizeBytes: 100 } }),
    /exceeds limit/
  );
});

test('media-pipeline: probeMedia rejects corrupt media payload', async () => {
  const corruptBuffer = Buffer.from('NOT_A_VALID_MEDIA_FILE_HEADER_GARBAGE_DATA');
  await assert.rejects(
    probeMedia(corruptBuffer),
    /Corrupt or unrecognized|Media processing failed/
  );
});

test('media-pipeline: extractAudio produces 16kHz mono PCM WAV', async () => {
  // Input: 1-second 8kHz mono WAV
  const input8k = createSyntheticWav(1.0, 8000);
  const result = await extractAudio(input8k);

  assert.ok(Buffer.isBuffer(result.audioBuffer));
  assert.strictEqual(result.format, 'wav');
  assert.strictEqual(result.sampleRate, 16000);
  assert.strictEqual(result.channels, 1);
  assert.ok(result.durationSec >= 0.9 && result.durationSec <= 1.1);

  // Probe the output WAV to verify it is valid 16kHz mono
  const probeOutput = await probeMedia(result.audioBuffer);
  assert.strictEqual(probeOutput.audio.sampleRate, 16000);
  assert.strictEqual(probeOutput.audio.channels, 1);
});

test('media-pipeline: extractAudio uploads to storage when targetKey is provided', async () => {
  const inputWav = createSyntheticWav(0.5, 16000);
  const uploads = [];
  const mockStorage = {
    async putObject({ bucket, key, body, contentType }) {
      uploads.push({ bucket, key, size: body.length, contentType });
    }
  };

  const res = await extractAudio(inputWav, {
    storage: mockStorage,
    targetBucket: 'media-test',
    targetKey: 'audio/extracted.wav'
  });

  assert.strictEqual(res.objectKey, 'audio/extracted.wav');
  assert.strictEqual(uploads.length, 1);
  assert.strictEqual(uploads[0].key, 'audio/extracted.wav');
  assert.strictEqual(uploads[0].contentType, 'audio/wav');
});

test('media-pipeline: AbortSignal cancels in-flight media processing', async () => {
  const controller = new AbortController();
  const inputWav = createSyntheticWav(1.0, 16000);

  // Abort immediately
  controller.abort();

  await assert.rejects(
    extractAudio(inputWav, { signal: controller.signal }),
    /aborted|cancelled/i
  );
});

test('media-pipeline: timeout kills hung subprocess and reports timeout error', async () => {
  const inputWav = createSyntheticWav(1.0, 16000);

  // 1ms timeout triggers timeout handling
  await assert.rejects(
    extractAudio(inputWav, { timeoutMs: 1 }),
    /timed out/i
  );
});
