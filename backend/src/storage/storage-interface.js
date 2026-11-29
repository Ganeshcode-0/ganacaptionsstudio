/**
 * Shared storage interface, safe object key builder, SHA-256 helper,
 * and magic-byte media file signature validator.
 */

const crypto = require('crypto');
const { ValidationError, StorageError } = require('../errors/app-errors');

const EXTENSION_MIME_ALLOWLIST = Object.freeze({
  '.mp4': ['video/mp4'],
  '.webm': ['video/webm'],
  '.mov': ['video/quicktime', 'video/mp4'],
  '.wav': ['audio/wav', 'audio/x-wav', 'audio/wave'],
  '.mp3': ['audio/mpeg', 'audio/mp3'],
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.svg': ['image/svg+xml']
});

function sanitizeFileName(rawName) {
  const base = String(rawName || 'file.bin').split(/[\\/]/).pop();
  const clean = base.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
  if (!clean) throw new ValidationError('Invalid fileName.');
  return clean.slice(0, 120);
}

function buildOwnedObjectKey({ userId, projectId, assetRole, assetId, fileName }) {
  if (!userId || !projectId || !assetId) {
    throw new ValidationError('userId, projectId, and assetId are required to build object keys.');
  }
  const safeName = sanitizeFileName(fileName);
  return `users/${userId}/projects/${projectId}/${assetRole}/${assetId}_${safeName}`;
}

function computeSha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function detectMagicSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return 'unknown';

  if (buffer.toString('ascii', 4, 8) === 'ftyp') return 'mp4_or_mov';
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return 'webm';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  if (buffer.toString('ascii', 0, 3) === 'ID3' || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) return 'mp3';
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) return 'png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';

  const headText = buffer.slice(0, 512).toString('utf8').trimStart();
  if (headText.startsWith('<svg') || headText.startsWith('<?xml')) {
    if (/<script[\s>]|on[a-z]+\s*=/i.test(headText)) {
      throw new ValidationError('SVG logos containing scripts or event handlers are rejected.');
    }
    return 'svg';
  }
  return 'unknown';
}

function validateMediaBuffer(buffer, fileName, expectedMime) {
  const dotIdx = fileName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? fileName.slice(dotIdx).toLowerCase() : '';
  const allowedMimes = EXTENSION_MIME_ALLOWLIST[ext];
  if (!allowedMimes) {
    throw new ValidationError(`Unsupported media file extension "${ext}".`);
  }
  if (expectedMime && !allowedMimes.includes(expectedMime.toLowerCase())) {
    throw new ValidationError(`Extension "${ext}" does not match MIME type "${expectedMime}".`);
  }
  const detected = detectMagicSignature(buffer);
  const extToMagic = {
    '.mp4': 'mp4_or_mov',
    '.mov': 'mp4_or_mov',
    '.webm': 'webm',
    '.wav': 'wav',
    '.mp3': 'mp3',
    '.png': 'png',
    '.jpg': 'jpeg',
    '.jpeg': 'jpeg',
    '.svg': 'svg'
  };
  if (detected !== extToMagic[ext]) {
    throw new ValidationError(`File binary signature "${detected}" does not match declared extension "${ext}".`);
  }
  return { ext, detectedSignature: detected, sha256: computeSha256Hex(buffer) };
}

class StorageAdapter {
  async createSignedUploadUrl(_params) { throw new StorageError('Not implemented'); }
  async createSignedDownloadUrl(_params) { throw new StorageError('Not implemented'); }
  async initiateMultipartUpload(_params) { throw new StorageError('Not implemented'); }
  async createMultipartPartUrl(_params) { throw new StorageError('Not implemented'); }
  async completeMultipartUpload(_params) { throw new StorageError('Not implemented'); }
  async abortMultipartUpload(_params) { throw new StorageError('Not implemented'); }
  async headObject(_key) { throw new StorageError('Not implemented'); }
  async deleteObject(_key) { throw new StorageError('Not implemented'); }
}

module.exports = {
  StorageAdapter,
  EXTENSION_MIME_ALLOWLIST,
  sanitizeFileName,
  buildOwnedObjectKey,
  computeSha256Hex,
  detectMagicSignature,
  validateMediaBuffer
};
