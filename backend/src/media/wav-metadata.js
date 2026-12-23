'use strict';

/**
 * Read the actual data chunk and byte rate from a RIFF/WAVE file.
 * Handles non-44-byte headers (for example LIST/JUNK metadata chunks),
 * stereo audio, and non-16kHz sample rates.
 */
function parseWavMetadata(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input || []);
  if (buffer.length < 12 || buffer.toString('ascii', 0, 4) !== 'RIFF' ||
      buffer.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }

  const riffSize = buffer.readUInt32LE(4);
  const riffEnd = 8 + riffSize;
  if (riffSize < 4 || riffEnd > buffer.length) {
    throw new Error('Invalid WAV RIFF size.');
  }

  let offset = 12;
  let format = null;
  let dataBytes = 0;
  let dataChunks = 0;

  while (offset + 8 <= riffEnd) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkSize;

    if (chunkEnd > riffEnd || chunkEnd > buffer.length) {
      throw new Error(`Invalid WAV ${chunkId} chunk size.`);
    }

    if (chunkId === 'fmt ') {
      if (chunkSize < 16) throw new Error('Invalid WAV fmt chunk.');
      format = {
        audioFormat: buffer.readUInt16LE(chunkStart),
        channels: buffer.readUInt16LE(chunkStart + 2),
        sampleRate: buffer.readUInt32LE(chunkStart + 4),
        byteRate: buffer.readUInt32LE(chunkStart + 8),
        blockAlign: buffer.readUInt16LE(chunkStart + 12),
        bitsPerSample: buffer.readUInt16LE(chunkStart + 14)
      };
    } else if (chunkId === 'data') {
      dataBytes += chunkSize;
      dataChunks += 1;
    }

    offset = chunkEnd + (chunkSize & 1);
  }

  if (!format || !format.channels || !format.sampleRate ||
      !format.byteRate || !format.blockAlign || !format.bitsPerSample ||
      dataChunks === 0 || dataBytes <= 0) {
    throw new Error('WAV file is missing valid fmt or data chunks.');
  }

  const durationSec = dataBytes / format.byteRate;
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error('WAV file has an invalid audio duration.');
  }

  return {
    ...format,
    dataBytes,
    dataChunks,
    durationSec
  };
}

module.exports = { parseWavMetadata };
