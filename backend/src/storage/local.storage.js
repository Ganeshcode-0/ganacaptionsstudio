/**
 * Isolated local development filesystem storage adapter with canonical containment,
 * HMAC-signed URLs, multipart staging/assembly, SHA-256 verification, and expiry cleanup.
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { StorageAdapter, computeSha256Hex } = require('./storage-interface');
const { ForbiddenError, NotFoundError, ValidationError } = require('../errors/app-errors');

class LocalStorageAdapter extends StorageAdapter {
  constructor(options = {}) {
    super();
    if (!options.baseDir) {
      throw new ValidationError('LocalStorageAdapter requires explicit baseDir.');
    }
    this.baseDir = path.resolve(options.baseDir);
    fs.mkdirSync(this.baseDir, { recursive: true });
    this.canonicalBaseDir = fs.realpathSync(this.baseDir);
    this.signingSecret = options.signingSecret || crypto.randomBytes(32).toString('hex');
    this.baseUrl = options.baseUrl || 'http://127.0.0.1:3000/local-storage';
  }

  resolveSafePath(objectKey, allowMissing = true) {
    if (!objectKey || typeof objectKey !== 'string' || objectKey.includes('\0') || objectKey.includes('\\')) {
      throw new ValidationError('Invalid storage object key.');
    }
    const cleanRel = objectKey.replace(/^\/+/, '');
    if (cleanRel.split('/').some(seg => !seg || seg === '.' || seg === '..' || seg.startsWith('.'))) {
      throw new ForbiddenError('Path traversal or hidden segment not allowed in object key.');
    }
    const candidate = path.resolve(this.canonicalBaseDir, cleanRel);
    const rel = path.relative(this.canonicalBaseDir, candidate);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new ForbiddenError('Object key escapes local storage directory.');
    }

    // Check symlink containment along existing path components
    if (fs.existsSync(candidate)) {
      const real = fs.realpathSync(candidate);
      const realRel = path.relative(this.canonicalBaseDir, real);
      if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
        throw new ForbiddenError('Symlink escape detected in local storage.');
      }
    } else if (!allowMissing) {
      throw new NotFoundError('Stored object not found.');
    }
    return candidate;
  }

  signToken(payload) {
    const expiresAt = Math.floor(Date.now() / 1000) + (payload.expiresInSec || 300);
    const data = `${payload.op}:${payload.key}:${expiresAt}`;
    const sig = crypto.createHmac('sha256', this.signingSecret).update(data).digest('hex');
    return { expiresAt, sig };
  }

  verifySignedUrl(urlString, expectedOp) {
    const u = new URL(urlString);
    const op = u.searchParams.get('op');
    const key = u.searchParams.get('key');
    const exp = Number(u.searchParams.get('exp'));
    const sig = u.searchParams.get('sig') || '';
    if (op !== expectedOp || !key || !Number.isInteger(exp)) {
      throw new ForbiddenError('Invalid signed storage URL parameters.');
    }
    if (exp < Math.floor(Date.now() / 1000)) {
      throw new ForbiddenError('Signed storage URL has expired.');
    }
    const expectedSig = crypto.createHmac('sha256', this.signingSecret).update(`${op}:${key}:${exp}`).digest('hex');
    const actualBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      throw new ForbiddenError('Invalid storage URL signature.');
    }
    return key;
  }

  async createSignedUploadUrl({ key, expiresInSec = 300 }) {
    this.resolveSafePath(key, true);
    const { expiresAt, sig } = this.signToken({ op: 'put', key, expiresInSec });
    return {
      url: `${this.baseUrl}?op=put&key=${encodeURIComponent(key)}&exp=${expiresAt}&sig=${sig}`,
      key,
      expiresAt
    };
  }

  async createSignedDownloadUrl({ key, expiresInSec = 300 }) {
    this.resolveSafePath(key, false);
    const { expiresAt, sig } = this.signToken({ op: 'get', key, expiresInSec });
    return {
      url: `${this.baseUrl}?op=get&key=${encodeURIComponent(key)}&exp=${expiresAt}&sig=${sig}`,
      key,
      expiresAt
    };
  }

  async putObject(key, buffer) {
    const dest = this.resolveSafePath(key, true);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.writeFile(dest, buffer);
    return {
      key,
      sizeBytes: buffer.length,
      sha256: computeSha256Hex(buffer)
    };
  }

  async getObject(key) {
    const src = this.resolveSafePath(key, false);
    return fsp.readFile(src);
  }

  async headObject(key) {
    const target = this.resolveSafePath(key, false);
    const stat = await fsp.stat(target);
    const buf = await fsp.readFile(target);
    return { key, sizeBytes: stat.size, sha256: computeSha256Hex(buf), modifiedAt: stat.mtime };
  }

  async deleteObject(key) {
    const target = this.resolveSafePath(key, true);
    try {
      await fsp.unlink(target);
      return { deleted: true, key };
    } catch (err) {
      if (err && err.code === 'ENOENT') return { deleted: false, key };
      throw err;
    }
  }

  async initiateMultipartUpload({ key }) {
    this.resolveSafePath(key, true);
    const uploadId = crypto.randomUUID();
    const stagingDir = path.join(this.canonicalBaseDir, '_multipart', uploadId);
    await fsp.mkdir(stagingDir, { recursive: true });
    await fsp.writeFile(path.join(stagingDir, 'manifest.json'), JSON.stringify({ key, uploadId }));
    return { uploadId, key };
  }

  async uploadPart({ uploadId, partNumber, buffer }) {
    if (!/^[0-9a-f-]{36}$/i.test(uploadId) || !Number.isInteger(partNumber) || partNumber < 1) {
      throw new ValidationError('Invalid uploadId or partNumber.');
    }
    const stagingDir = path.join(this.canonicalBaseDir, '_multipart', uploadId);
    if (!fs.existsSync(stagingDir)) throw new NotFoundError('Multipart upload not found.');
    const partPath = path.join(stagingDir, `part_${String(partNumber).padStart(6, '0')}`);
    await fsp.writeFile(partPath, buffer);
    return { partNumber, etag: computeSha256Hex(buffer), sizeBytes: buffer.length };
  }

  async completeMultipartUpload({ key, uploadId, parts }) {
    if (!/^[0-9a-f-]{36}$/i.test(uploadId)) throw new ValidationError('Invalid uploadId.');
    const stagingDir = path.join(this.canonicalBaseDir, '_multipart', uploadId);
    const manifestPath = path.join(stagingDir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) throw new NotFoundError('Multipart upload session not found.');
    const manifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8'));
    if (manifest.key !== key) throw new ForbiddenError('Multipart key mismatch.');

    const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
    const buffers = [];
    for (const part of sorted) {
      const pFile = path.join(stagingDir, `part_${String(part.partNumber).padStart(6, '0')}`);
      const buf = await fsp.readFile(pFile);
      if (part.etag && computeSha256Hex(buf) !== part.etag) {
        throw new ValidationError(`Checksum mismatch on part ${part.partNumber}.`);
      }
      buffers.push(buf);
    }

    const merged = Buffer.concat(buffers);
    const res = await this.putObject(key, merged);
    await fsp.rm(stagingDir, { recursive: true, force: true });
    return res;
  }

  async abortMultipartUpload({ uploadId }) {
    if (!/^[0-9a-f-]{36}$/i.test(uploadId)) throw new ValidationError('Invalid uploadId.');
    const stagingDir = path.join(this.canonicalBaseDir, '_multipart', uploadId);
    await fsp.rm(stagingDir, { recursive: true, force: true });
    return { aborted: true, uploadId };
  }
}

module.exports = { LocalStorageAdapter };
