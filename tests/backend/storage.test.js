const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const { buildOwnedObjectKey, validateMediaBuffer } = require('../../backend/src/storage/storage-interface');
const { LocalStorageAdapter } = require('../../backend/src/storage/local.storage');
const { R2StorageAdapter } = require('../../backend/src/storage/r2.storage');
const { NotFoundError, ForbiddenError, ValidationError } = require('../../backend/src/errors/app-errors');

test('validateMediaBuffer verifies MP4/WAV/SVG signatures and blocks mismatched or scripted content', () => {
  const mp4Header = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  const res = validateMediaBuffer(mp4Header, 'clip.mp4', 'video/mp4');
  assert.equal(res.detectedSignature, 'mp4_or_mov');
  assert.equal(res.sha256.length, 64);

  assert.throws(() => validateMediaBuffer(Buffer.from('not-an-mp4-script'), 'fake.mp4', 'video/mp4'), ValidationError);
  assert.throws(() => validateMediaBuffer(mp4Header, 'clip.mp4', 'image/png'), ValidationError);
  assert.throws(
    () => validateMediaBuffer(Buffer.from('<svg><script>alert(1)</script></svg>'), 'logo.svg', 'image/svg+xml'),
    ValidationError
  );
});

test('LocalStorageAdapter supports signed URLs, multipart checksums, traversal blocking, and symlink containment', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gana-store-'));
  const adapter = new LocalStorageAdapter({ baseDir: dir, signingSecret: 'local-test-secret' });

  const key = buildOwnedObjectKey({
    userId: 'u1',
    projectId: 'p1',
    assetRole: 'source_video',
    assetId: 'a1',
    fileName: '../../evil name.mp4'
  });
  assert.ok(!key.includes('..'));

  // Path traversal and dotfile rejection
  assert.throws(() => adapter.resolveSafePath('../outside.mp4'), ForbiddenError);
  assert.throws(() => adapter.resolveSafePath('users/.env.local'), ForbiddenError);

  // Multipart upload -> assembly
  const { uploadId } = await adapter.initiateMultipartUpload({ key });
  const p1 = await adapter.uploadPart({ uploadId, partNumber: 1, buffer: Buffer.from('PART1-') });
  const p2 = await adapter.uploadPart({ uploadId, partNumber: 2, buffer: Buffer.from('PART2') });

  const assembled = await adapter.completeMultipartUpload({ key, uploadId, parts: [p2, p1] });
  assert.equal(assembled.sizeBytes, 11);
  assert.equal((await adapter.getObject(key)).toString('utf8'), 'PART1-PART2');

  // Signed URL verification & tamper rejection
  const signedGet = await adapter.createSignedDownloadUrl({ key, expiresInSec: 60 });
  assert.equal(adapter.verifySignedUrl(signedGet.url, 'get'), key);
  const tampered = signedGet.url.replace('sig=', 'sig=00');
  assert.throws(() => adapter.verifySignedUrl(tampered, 'get'), ForbiddenError);

  // Symlink / junction escape blocked
  const outsideDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gana-outside-'));
  await fsp.writeFile(path.join(outsideDir, 'secret.txt'), 'secret');
  const escapedLink = path.join(dir, 'escaped_dir');
  await fsp.symlink(outsideDir, escapedLink, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => adapter.resolveSafePath('escaped_dir/secret.txt', false), /escape|Found|not allowed/i);

  await adapter.deleteObject(key);
  await assert.rejects(adapter.headObject(key), NotFoundError);
  await fsp.rm(outsideDir, { recursive: true, force: true });
  await fsp.rm(dir, { recursive: true, force: true });
});

test('R2StorageAdapter generates deterministic AWS4-HMAC-SHA256 presigned URLs and signed multipart flows', async () => {
  const seenRequests = [];
  const r2 = new R2StorageAdapter({
    endpoint: 'https://account123.r2.cloudflarestorage.com',
    accessKeyId: 'TEST_ACCESS_KEY',
    secretAccessKey: 'TEST_SECRET_KEY',
    bucketMedia: 'gana-media-private',
    bucketExports: 'gana-exports-private',
    fetchImpl: async (url, init) => {
      seenRequests.push({ url, method: init.method, auth: init.headers.Authorization, body: init.body });
      if (url.includes('?uploads=')) {
        return new Response('<InitiateMultipartUploadResult><UploadId>up_999</UploadId></InitiateMultipartUploadResult>', { status: 200 });
      }
      return new Response('', { status: 200, headers: { 'content-length': '1024', etag: '"abc"' } });
    }
  });

  const fixedDate = new Date('2026-11-29T12:00:00.000Z');
  const put1 = await r2.createSignedUploadUrl({ key: 'users/u1/clip.mp4', expiresInSec: 300, now: fixedDate });
  const put2 = await r2.createSignedUploadUrl({ key: 'users/u1/clip.mp4', expiresInSec: 300, now: fixedDate });
  assert.equal(put1.url, put2.url);
  assert.ok(put1.url.includes('X-Amz-Algorithm=AWS4-HMAC-SHA256'));
  assert.ok(put1.url.includes('X-Amz-Signature='));

  const mp = await r2.initiateMultipartUpload({ key: 'users/u1/clip.mp4' });
  assert.equal(mp.uploadId, 'up_999');
  const partUrl = await r2.createMultipartPartUrl({ key: 'users/u1/clip.mp4', uploadId: mp.uploadId, partNumber: 1, now: fixedDate });
  assert.ok(partUrl.url.includes('partNumber=1'));
  await r2.completeMultipartUpload({ key: 'users/u1/clip.mp4', uploadId: mp.uploadId, parts: [{ partNumber: 1, etag: '"abc"' }] });
  assert.ok(seenRequests.some(r => r.auth.startsWith('AWS4-HMAC-SHA256 Credential=TEST_ACCESS_KEY/')));
});
