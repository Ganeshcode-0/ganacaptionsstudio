const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const { OwnerTokenVault } = require('../../backend/src/drive/owner-token-vault');
const { OwnerDriveOAuth } = require('../../backend/src/drive/owner-oauth');
const { CentralDriveService } = require('../../backend/src/drive/central-drive-service');
const { DriveStateStore } = require('../../backend/src/drive/drive-state-store');
const { DriveChangesSync } = require('../../backend/src/drive/drive-changes-sync');
const { DriveRetentionService } = require('../../backend/src/drive/retention-cleanup');
const { requireVerifiedOwnerOnly } = require('../../backend/src/middleware/authorization');
const { createBackendApp } = require('../../backend/src/app');
const { CentralDriveSyncClient, LocalProjectIdb } = require('../../js/idb-project-store');

test('OwnerTokenVault encrypts with AES-256-GCM, persists across reloads, and reports durability honestly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-vault-'));
  const storePath = path.join(tmpDir, 'owner-token.enc');
  const encKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  const vault1 = new OwnerTokenVault({ storePath, encryptionKey: encKey, durableDiskConfirmed: false });
  assert.equal(vault1.getDurabilityReport().durablePersistenceAvailable, false);
  await vault1.saveTokens({
    refreshToken: '1//secret-refresh',
    accessToken: 'ya29.secret-access',
    expiresAt: Date.now() + 3600_000,
    ownerEmail: 'ganacaptionsstudio@gmail.com'
  });

  const rawFile = fs.readFileSync(storePath, 'utf8');
  assert.equal(rawFile.includes('secret-refresh'), false);
  assert.equal(rawFile.includes('secret-access'), false);

  const vault2 = new OwnerTokenVault({ storePath, encryptionKey: encKey, durableDiskConfirmed: true });
  assert.equal(vault2.getDurabilityReport().durablePersistenceAvailable, true);
  const loaded = await vault2.loadTokens();
  assert.equal(loaded.refreshToken, '1//secret-refresh');
  assert.equal(loaded.ownerEmail, 'ganacaptionsstudio@gmail.com');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('OwnerDriveOAuth: state replay/expiry, wrong/unverified owner rejection, refresh token preservation, and secret-safe status', async () => {
  let now = 1_700_000_000_000;
  let userinfoPayload = { email: 'ganacaptionsstudio@gmail.com', email_verified: true };
  let tokenPayload = { access_token: 'ya29.one', refresh_token: '1//initial-refresh', expires_in: 3600 };

  const vault = new OwnerTokenVault({ encryptionKey: 'test-encryption-key-gana' });
  const oauth = new OwnerDriveOAuth({
    clientId: 'cid-123',
    clientSecret: 'csec-456',
    redirectUri: 'https://ganacaptionsstudio.onrender.com/auth/google/callback',
    ownerEmail: 'ganacaptionsstudio@gmail.com',
    vault,
    nowMs: () => now,
    fetchImpl: async (url) => {
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify(tokenPayload), { status: 200 });
      }
      if (url.includes('openidconnect.googleapis.com/v1/userinfo')) {
        return new Response(JSON.stringify(userinfoPayload), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }
  });

  // Reject non-owner starting auth
  assert.throws(() => oauth.startAuthorization({ ownerUser: { id: 'u2', email: 'other@example.com' } }));

  // Start & exchange valid owner auth
  const { state } = oauth.startAuthorization({ ownerUser: { id: 'u1', email: 'ganacaptionsstudio@gmail.com' } });
  const cb1 = await oauth.handleCallback({ code: 'auth-code-1', state });
  assert.equal(cb1.connected, true);
  assert.equal(cb1.ownerEmail, 'ganacaptionsstudio@gmail.com');

  // Replay same state must fail
  await assert.rejects(() => oauth.handleCallback({ code: 'auth-code-1', state }), /replayed/i);

  // Expired state must fail
  const { state: expState } = oauth.startAuthorization({ ownerUser: { id: 'u1', email: 'ganacaptionsstudio@gmail.com' } });
  now += 11 * 60 * 1000;
  await assert.rejects(() => oauth.handleCallback({ code: 'auth-code-2', state: expState }), /expired/i);

  // Reauth without new refresh_token preserves existing refresh_token
  tokenPayload = { access_token: 'ya29.two', expires_in: 3600 };
  const { state: s2 } = oauth.startAuthorization({ ownerUser: { id: 'u1', email: 'ganacaptionsstudio@gmail.com' } });
  await oauth.handleCallback({ code: 'auth-code-3', state: s2 });
  assert.equal((await vault.loadTokens()).refreshToken, '1//initial-refresh');

  // Wrong or unverified email must be rejected
  userinfoPayload = { email: 'ganacaptionsstudio@gmail.com', email_verified: false };
  const { state: s3 } = oauth.startAuthorization({ ownerUser: { id: 'u1', email: 'ganacaptionsstudio@gmail.com' } });
  await assert.rejects(() => oauth.handleCallback({ code: 'auth-code-4', state: s3 }), /rejected/i);

  // Status never leaks tokens or clientSecret
  const statusStr = JSON.stringify(await oauth.getStatus());
  assert.equal(statusStr.includes('1//initial-refresh'), false);
  assert.equal(statusStr.includes('ya29.'), false);
  assert.equal(statusStr.includes('csec-456'), false);
});

test('CentralDriveService + HTTP API: customer isolation, manifest-only save, resumable upload, streaming & retention cleanup', async () => {
  const driveFiles = new Map();
  let seq = 1;

  const mockFetch = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    // Folder / file query
    if (url.includes('/drive/v3/files?q=')) {
      const q = decodeURIComponent(url.split('q=')[1].split('&')[0]);
      const matches = [];
      for (const f of driveFiles.values()) {
        if (f.trashed) continue;
        if (q.includes("name = 'project.json'") && f.name === 'project.json') {
          const parentMatch = q.match(/'([^']+)' in parents/);
          if (!parentMatch || (f.parents || []).includes(parentMatch[1])) matches.push(f);
        } else if (!q.includes('!=') && q.includes('application/vnd.google-apps.folder')) {
          const nameMatch = q.match(/name = '([^']+)'/);
          const parentMatch = q.match(/'([^']+)' in parents/);
          if (f.mimeType === 'application/vnd.google-apps.folder') {
            if (nameMatch && f.name !== nameMatch[1]) continue;
            if (parentMatch && !(f.parents || []).includes(parentMatch[1])) continue;
            matches.push(f);
          }
        } else {
          if (f.mimeType !== 'application/vnd.google-apps.folder') matches.push(f);
        }
      }
      return new Response(JSON.stringify({ files: matches }), { status: 200 });
    }
    // Create folder
    if (url.includes('/drive/v3/files?fields=id,name') && method === 'POST') {
      const body = JSON.parse(init.body);
      const id = `f_${seq++}`;
      const rec = { id, ...body, trashed: false, createdTime: '2026-01-01T00:00:00.000Z', modifiedTime: new Date().toISOString() };
      driveFiles.set(id, rec);
      return new Response(JSON.stringify(rec), { status: 200 });
    }
    // Multipart manifest upload
    if (url.includes('uploadType=multipart')) {
      const raw = String(init.body);
      const parts = raw.split('\r\n\r\n');
      const meta = JSON.parse(parts[1].split('\r\n--')[0]);
      const content = parts[2].split('\r\n--')[0];
      const id = `f_${seq++}`;
      const rec = { id, ...meta, content, trashed: false, modifiedTime: new Date().toISOString() };
      driveFiles.set(id, rec);
      return new Response(JSON.stringify({ id, name: rec.name, modifiedTime: rec.modifiedTime }), { status: 200 });
    }
    // Resumable init
    if (url.includes('uploadType=resumable')) {
      const meta = JSON.parse(init.body);
      const id = `vid_${seq++}`;
      driveFiles.set(`pending_${id}`, meta);
      return new Response('', { status: 200, headers: { Location: `https://upload.drive.test/${id}` } });
    }
    // Resumable PUT
    if (url.startsWith('https://upload.drive.test/') && method === 'PUT') {
      const id = url.split('/').pop();
      const meta = driveFiles.get(`pending_${id}`) || { name: 'video.mp4', appProperties: {} };
      if (String(init.headers?.['Content-Range'] || '').startsWith('bytes 0-1/')) {
        return new Response('', { status: 308, headers: { Range: 'bytes=0-1' } });
      }
      const rec = { id, ...meta, mimeType: 'video/mp4', size: '11', content: 'VIDEO_BYTES', trashed: false, createdTime: '2026-01-01T00:00:00.000Z' };
      driveFiles.delete(`pending_${id}`);
      driveFiles.set(id, rec);
      return new Response(JSON.stringify({ id, name: rec.name, size: '4' }), { status: 200 });
    }
    // Media download / meta / patch / delete
    const fileMatch = url.match(/\/drive\/v3\/files\/([^?]+)/);
    if (fileMatch) {
      const fid = decodeURIComponent(fileMatch[1]);
      const f = driveFiles.get(fid);
      if (!f) return new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404 });
      if (method === 'DELETE') {
        driveFiles.delete(fid);
        return new Response(null, { status: 204 });
      }
      if (method === 'PATCH' && url.includes('uploadType=media')) {
        f.content = String(init.body);
        f.modifiedTime = new Date().toISOString();
        return new Response(JSON.stringify({ id: f.id, name: f.name, modifiedTime: f.modifiedTime }), { status: 200 });
      }
      if (method === 'PATCH') {
        const patch = JSON.parse(init.body);
        Object.assign(f, patch);
        return new Response(JSON.stringify(f), { status: 200 });
      }
      if (url.includes('alt=media')) {
        return new Response(f.content || '', { status: 200 });
      }
      return new Response(JSON.stringify(f), { status: 200 });
    }
    if (url.includes('/drive/v3/about')) {
      return new Response(JSON.stringify({
        user: { emailAddress: 'ganacaptionsstudio@gmail.com' },
        storageQuota: { limit: String(5 * 1024 ** 4), usage: String(100 * 1024 ** 3), usageInDrive: String(90 * 1024 ** 3) }
      }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };

  const fakeOAuth = {
    getValidAccessToken: async () => 'owner-token',
    getStatus: async () => ({ configured: true, connected: true, ownerEmail: 'ganacaptionsstudio@gmail.com', durability: { durablePersistenceAvailable: false } })
  };
  const centralDrive = new CentralDriveService({ ownerOAuth: fakeOAuth, fetchImpl: mockFetch });
  const retention = new DriveRetentionService({ driveService: centralDrive });

  // Build HTTP server with custA, custB, and owner
  const users = {
    tokA: { id: 'custA', email: 'a@example.com', emailVerified: true, role: 'user' },
    tokB: { id: 'custB', email: 'b@example.com', emailVerified: true, role: 'user' },
    tokOwner: { id: 'owner1', email: 'ganacaptionsstudio@gmail.com', emailVerified: true, role: 'user' }
  };
  const app = createBackendApp({
    authMiddleware: {
      async authenticateRequest(req) {
        const t = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
        req.user = users[t];
        if (!req.user) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });
        return req.user;
      }
    },
    ownerDriveOAuth: fakeOAuth,
    centralDriveService: centralDrive,
    driveRetentionService: retention,
    fetchImpl: mockFetch
  });
  const server = http.createServer((req, res) => app.handleRequest(req, res));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. custA saves project manifest (no video re-upload)
    const put1 = await fetch(`${baseUrl}/api/drive/projects/p1/manifest`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer tokA', 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Telugu Reel', captions: [{ id: 'c1', text: 'nenu baagunnaanu' }] })
    }).then(r => r.json());
    assert.equal(put1.success, true);
    assert.equal(put1.manifest.saveSequence, 1);

    // 2. custB CANNOT read custA's project or list it
    const listB = await fetch(`${baseUrl}/api/drive/projects`, { headers: { Authorization: 'Bearer tokB' } }).then(r => r.json());
    assert.equal(listB.projects.length, 0);
    const getB = await fetch(`${baseUrl}/api/drive/projects/p1`, { headers: { Authorization: 'Bearer tokB' } });
    assert.equal(getB.status, 404);

    // 3. Resumable upload for custA (308 then 200) via opaque uploadSessionId
    const initUp = await fetch(`${baseUrl}/api/drive/projects/p1/assets/resumable-init`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tokA', 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: 'source', filename: 'reel.mp4', mimeType: 'video/mp4', sizeBytes: 4 })
    }).then(r => r.json());
    assert.ok(initUp.uploadSessionId);
    assert.ok(initUp.assetId);
    assert.equal(initUp.sessionUrl, undefined);

    // Raw X-Drive-Upload-Url must be rejected
    const rawUrlRes = await fetch(`${baseUrl}/api/drive/projects/p1/assets/chunk`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer tokA', 'Content-Range': 'bytes 0-1/4', 'X-Drive-Upload-Url': 'https://evil.example/upload' },
      body: Buffer.from('VI')
    });
    assert.equal(rawUrlRes.status, 400);

    const ch1 = await fetch(`${baseUrl}/api/drive/projects/p1/assets/chunk`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer tokA', 'Content-Range': 'bytes 0-1/4', 'X-Upload-Session-Id': initUp.uploadSessionId },
      body: Buffer.from('VI')
    }).then(r => r.json());
    assert.equal(ch1.completed, false);
    assert.equal(ch1.status, 308);

    const ch2 = await fetch(`${baseUrl}/api/drive/projects/p1/assets/chunk`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer tokA', 'Content-Range': 'bytes 2-3/4', 'X-Upload-Session-Id': initUp.uploadSessionId },
      body: Buffer.from('DE')
    }).then(r => r.json());
    assert.equal(ch2.completed, true);
    const videoFileId = ch2.file.id;

    // 4. custB is FORBIDDEN from streaming custA's video
    const streamB = await fetch(`${baseUrl}/api/drive/projects/p1/assets/${videoFileId}/stream`, {
      headers: { Authorization: 'Bearer tokB' }
    });
    assert.equal(streamB.status, 403);

    // custA streams their own video cleanly
    const streamA = await fetch(`${baseUrl}/api/drive/projects/p1/assets/${videoFileId}/stream`, {
      headers: { Authorization: 'Bearer tokA' }
    });
    assert.equal(streamA.status, 200);
    assert.equal(await streamA.text(), 'VIDEO_BYTES');

    // 5. Retention cleanup after 8 days deletes Free user's video permanently but PRESERVES project.json & captions!
    const future = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000);
    const cleanRes = await fetch(`${baseUrl}/api/admin/google-drive/retention/run`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tokOwner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ dryRun: false })
    });
    // Note: route uses current Date(), so call retention.runCleanup directly with future date to test 8-day expiry
    assert.equal(cleanRes.status, 200);
    const expiredRun = await retention.runCleanup({ now: future });
    assert.equal(expiredRun.deletedCount, 1, `Expected 1 deleted, got: ${JSON.stringify(expiredRun)}`);

    const afterExpiry = await centralDrive.getOwnedProject('custA', 'p1');
    assert.equal(afterExpiry.manifest.mediaExpired, true);
    assert.equal(afterExpiry.manifest.captions[0].text, 'nenu baagunnaanu');
  } finally {
    await new Promise(r => server.close(r));
  }
});

test('DriveChangesSync: pagination, webhook token validation, external edit & conflict preservation', async () => {
  let pageCalls = 0;
  const mockDrive = {
    _driveJson: async (url) => {
      if (url.includes('startPageToken')) return { startPageToken: 'tok_1' };
      if (url.includes('/changes/watch')) return { id: 'ch_1', resourceId: 'res_1', expiration: String(Date.now() + 86400000) };
      if (url.includes('/changes?pageToken=')) {
        pageCalls += 1;
        if (pageCalls === 1) {
          return {
            nextPageToken: 'tok_2',
            changes: [{ fileId: 'f1', time: 't1', file: { id: 'f1', name: 'project.json', appProperties: { customerId: 'c1', projectId: 'p1' } } }]
          };
        }
        return { newStartPageToken: 'tok_3', changes: [] };
      }
      return {};
    }
  };

  const sync = new DriveChangesSync({ driveService: mockDrive, webhookToken: 'secret-hook' });
  await sync.registerWatchChannel();
  assert.throws(() => sync.verifyWebhookHeaders({ 'x-goog-channel-token': 'wrong' }));
  sync.verifyWebhookHeaders({ 'x-goog-channel-token': 'secret-hook', 'x-goog-channel-id': 'ch_1' });

  const polled = await sync.pollChanges();
  assert.equal(polled.processedCount, 1);
  assert.equal(polled.pageToken, 'tok_3');
  assert.equal(sync.getCustomerUpdates('c1')[0].projectId, 'p1');

  // Conflict preservation: dirty local + newer Drive revision preserves conflictCopy
  const conflict = sync.resolveConflict(
    { saveSequence: 2, pendingCloudSync: true, contentHash: 'aaa', captions: [{ text: 'local edit' }] },
    { saveSequence: 4, contentHash: 'bbb', captions: [{ text: 'drive edit' }] }
  );
  assert.equal(conflict.action, 'conflict_preserved');
  assert.equal(conflict.conflictCopy.captions[0].text, 'local edit');
  assert.equal(conflict.manifest.captions[0].text, 'drive edit');
});

test('CentralDriveSyncClient: IndexedDB immediate save, offline outbox preservation, and reconnect replay', async () => {
  let online = false;
  const idb = new LocalProjectIdb();
  const syncedPayloads = [];
  const client = new CentralDriveSyncClient({
    idb,
    apiBaseUrl: 'http://127.0.0.1:9999',
    getToken: () => 'jwt-1',
    isOnlineFn: () => online,
    debounceMs: 10,
    fetchImpl: async (url, init) => {
      syncedPayloads.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ success: true, manifestFileId: 'm1', manifest: { saveSequence: 1 } }), { status: 200 });
    }
  });

  // Offline edit saves locally & keeps outbox
  const saveRes = await client.saveEditLocallyAndQueue({ id: 'p_off', name: 'Offline Reel', captions: [{ text: 'edit 1' }] });
  assert.equal(saveRes.localSaved, true);
  assert.equal(saveRes.online, false);
  assert.equal((await idb.listOutbox()).length, 1);

  // Reconnect & replay outbox
  online = true;
  const replay = await client.replayPendingOutbox();
  assert.equal(replay.replayed, 1);
  assert.equal(replay.remaining, 0);
  assert.equal(syncedPayloads[0].manifest.captions[0].text, 'edit 1');
});

test('Critical fixes: strict owner-only auth, IDB in-flight race protection, DriveStateStore persistence & no customer Drive BYOS', async () => {
  // 1. General admin (non-owner) must be rejected by requireVerifiedOwnerOnly
  assert.throws(() => requireVerifiedOwnerOnly({ user: { id: 'adm1', email: 'other-admin@example.com', emailVerified: true, role: 'admin' } }));
  assert.doesNotThrow(() => requireVerifiedOwnerOnly({ user: { id: 'own1', email: 'ganacaptionsstudio@gmail.com', emailVerified: true, role: 'user' } }));

  // 2. IDB in-flight race protection: rev 2 created while rev 1 is uploading must NOT be overwritten
  const idb = new LocalProjectIdb();
  let resolveUpload1;
  let signalUpload1Started;
  const upload1Started = new Promise((r) => { signalUpload1Started = r; });
  let uploadCalls = 0;
  const client = new CentralDriveSyncClient({
    idb,
    apiBaseUrl: 'http://127.0.0.1:9999',
    getToken: () => 'jwt-race',
    isOnlineFn: () => true,
    debounceMs: 60_000,
    fetchImpl: async (url, init) => {
      uploadCalls += 1;
      if (uploadCalls === 1) {
        return await new Promise((resolve) => {
          resolveUpload1 = () => resolve(new Response(JSON.stringify({ success: true, manifestFileId: 'm1', manifest: { saveSequence: 1 } }), { status: 200 }));
          signalUpload1Started();
        });
      }
      return new Response(JSON.stringify({ success: true, manifestFileId: 'm2', manifest: { saveSequence: 2 } }), { status: 200 });
    }
  });

  await client.saveEditLocallyAndQueue({ id: 'p_race', name: 'Rev 1', captions: [{ text: 'v1' }] });
  const flush1Promise = client.flushProject('p_race');
  await upload1Started;
  // While rev 1 is in flight, user creates rev 2 locally
  await client.saveEditLocallyAndQueue({ id: 'p_race', name: 'Rev 2', captions: [{ text: 'v2' }] });
  resolveUpload1();
  const flush1Res = await flush1Promise;
  assert.equal(flush1Res.supersededByNewerLocalEdit, true);

  const afterFlush1 = await idb.getProject('p_race');
  assert.equal(afterFlush1.name, 'Rev 2');
  assert.equal(afterFlush1.captions[0].text, 'v2');
  assert.equal(afterFlush1.pendingCloudSync, true);
  assert.equal((await idb.listOutbox()).length, 1);

  // 3. DriveStateStore persists Changes cursor & Retention policy across backend restarts
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-state-'));
  const statePath = path.join(tmpDir, 'drive-state.json');
  const store1 = new DriveStateStore({ storePath: statePath });
  const ret1 = new DriveRetentionService({ driveService: {}, stateStore: store1 });
  await ret1.updatePolicy({ id: 'own1', email: 'ganacaptionsstudio@gmail.com' }, { freeRetentionDays: 14, proRetentionDays: 120 });

  const store2 = new DriveStateStore({ storePath: statePath });
  const ret2 = new DriveRetentionService({ driveService: {}, stateStore: store2 });
  const loadedPolicy = await ret2.getPolicy();
  assert.equal(loadedPolicy.freeRetentionDays, 14);
  assert.equal(loadedPolicy.proRetentionDays, 120);
  fs.rmSync(tmpDir, { recursive: true, force: true });

  // 4. Customer UI must not load gdrive-byos.js or requestDriveScope: true
  const repoRoot = path.resolve(__dirname, '../..');
  const studioHtml = fs.readFileSync(path.join(repoRoot, 'studio-v2.html'), 'utf8');
  const cloudUi = fs.readFileSync(path.join(repoRoot, 'js/cloud-ui.js'), 'utf8');
  assert.equal(studioHtml.includes('js/gdrive-byos.js'), false);
  assert.equal(studioHtml.includes('js/studio-drive-sync.js'), false);
  assert.equal(cloudUi.includes('requestDriveScope: true'), false);

  // 5. Migration 005 must lock down SECURITY DEFINER RPCs to service_role only
  const mig005 = fs.readFileSync(path.join(repoRoot, 'backend/database/migrations/005_atomic_usage_and_admin_rpcs.sql'), 'utf8');
  assert.match(mig005, /REVOKE ALL ON FUNCTION public\.consume_usage_quota.*FROM PUBLIC, anon, authenticated/i);
  assert.match(mig005, /GRANT EXECUTE ON FUNCTION public\.consume_usage_quota.*TO service_role/i);
  assert.match(mig005, /REVOKE ALL ON FUNCTION public\.refund_usage_quota.*FROM PUBLIC, anon, authenticated/i);
});

test('Priority 1-5 repair: JWKS RS256 ID-token verification, upload validation, quota caps & alerts, asset reconciliation, and mediaOutbox resume', async () => {
  // A. RS256 JWKS verification in OwnerDriveOAuth
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = publicKey.export({ format: 'jwk' });
  jwk.kid = 'test-key-1';
  jwk.alg = 'RS256';

  const makeJwt = (payload, kid = 'test-key-1') => {
    const hdr = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid })).toString('base64url');
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.sign('RSA-SHA256', Buffer.from(`${hdr}.${body}`), privateKey).toString('base64url');
    return `${hdr}.${body}.${sig}`;
  };

  const oauth = new OwnerDriveOAuth({
    clientId: 'cid-123',
    clientSecret: 'csec-123',
    redirectUri: 'https://ganacaptionsstudio.onrender.com/auth/google/callback',
    ownerEmail: 'ganacaptionsstudio@gmail.com',
    staticJwks: [jwk]
  });

  const validJwt = makeJwt({
    iss: 'https://accounts.google.com',
    aud: 'cid-123',
    email: 'ganacaptionsstudio@gmail.com',
    email_verified: true,
    exp: Math.floor(Date.now() / 1000) + 300
  });
  const verifiedClaims = await oauth._verifyIdTokenSignature(validJwt);
  assert.equal(verifiedClaims.email, 'ganacaptionsstudio@gmail.com');

  const wrongAudJwt = makeJwt({
    iss: 'https://accounts.google.com',
    aud: 'other-client',
    email: 'ganacaptionsstudio@gmail.com',
    email_verified: true,
    exp: Math.floor(Date.now() / 1000) + 300
  });
  await assert.rejects(() => oauth._verifyIdTokenSignature(wrongAudJwt), /audience mismatch/i);

  // B. Atomic quota reservations: 200 MB Free cap + 8 GB app cap + alerts at 6 / 7 / 7.5 GB
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-quota-'));
  const stateStore = new DriveStateStore({ storePath: path.join(tmpDir, 'drive-state.json') });
  const retention = new DriveRetentionService({ driveService: {}, stateStore });

  const freeOk = await retention.reserveUploadStorage({
    customerId: 'u-free',
    planCode: 'free',
    bytes: 150 * 1024 * 1024,
    reservationId: 's1'
  });
  assert.equal(freeOk.reserved, true);

  await assert.rejects(() => retention.reserveUploadStorage({
    customerId: 'u-free',
    planCode: 'free',
    bytes: 60 * 1024 * 1024,
    reservationId: 's2'
  }), /200 MB/i);

  await retention.releaseReservation('s1');
  const statusAfterRelease = retention.getQuotaSummary();
  assert.equal(statusAfterRelease.effectiveAppBytes, 0);

  // Test 6 GB, 7 GB, 7.5 GB alerts and 8 GB block
  const GB = 1024 * 1024 * 1024;
  await retention.reserveUploadStorage({ customerId: 'u-pro-1', planCode: 'pro', bytes: 6.2 * GB, reservationId: 's6' });
  await retention.commitReservation('s6', 6.2 * GB);
  let q = retention.getQuotaSummary();
  assert.equal(q.activeAlerts.includes('6GB'), true);

  await retention.reserveUploadStorage({ customerId: 'u-pro-2', planCode: 'pro', bytes: 1.4 * GB, reservationId: 's75' });
  await retention.commitReservation('s75', 1.4 * GB);
  q = retention.getQuotaSummary();
  assert.equal(q.activeAlerts.includes('7.5GB'), true);

  await assert.rejects(() => retention.reserveUploadStorage({
    customerId: 'u-pro-3',
    planCode: 'pro',
    bytes: 0.6 * GB,
    reservationId: 's8'
  }), /8 GB/i);

  // C. Calendar month-end Pro retention
  await retention.updatePolicy({ id: 'own1', email: 'ganacaptionsstudio@gmail.com' }, { proRetentionMode: 'calendar_month_end' });
  const jan10 = new Date('2026-01-10T10:00:00.000Z');
  const expIso = retention.computeExpiresAt({ planCode: 'pro', uploadedAt: jan10 });
  assert.equal(expIso.startsWith('2026-01-31'), true);
  fs.rmSync(tmpDir, { recursive: true, force: true });

  // D. Upload validation (MIME, role, traversal filename)
  const cds = new CentralDriveService({ oauth: {}, stateStore: { load: async () => ({}), mutate: async (fn) => fn({}) } });
  await assert.rejects(() => cds.initiateResumableAssetUpload({ customerId: 'c1', projectId: 'p1', role: 'badrole', filename: 'a.mp4', mimeType: 'video/mp4', sizeBytes: 10 }), /Unsupported asset role/i);
  await assert.rejects(() => cds.initiateResumableAssetUpload({ customerId: 'c1', projectId: 'p1', role: 'source', filename: '../evil.mp4', mimeType: 'video/mp4', sizeBytes: 10 }), /Invalid asset filename/i);
  await assert.rejects(() => cds.initiateResumableAssetUpload({ customerId: 'c1', projectId: 'p1', role: 'source', filename: 'a.exe', mimeType: 'application/x-msdownload', sizeBytes: 10 }), /Unsupported MIME/i);

  // E. IDB mediaOutbox interrupted upload resume
  const { LocalProjectIdb, CentralDriveSyncClient } = require('../../js/idb-project-store.js');
  const sharedIdb = new LocalProjectIdb();
  let chunkAttempt = 0;
  const mockFetch = async (url, init) => {
    if (url.endsWith('/resumable-init')) {
      return { ok: true, status: 200, json: async () => ({ uploadSessionId: 'opaque-sess-1', assetId: 'asset-1', expiresAt: null }) };
    }
    if (url.endsWith('/assets/chunk')) {
      chunkAttempt += 1;
      if (chunkAttempt === 1) {
        return { ok: false, status: 503, json: async () => ({ error: { message: 'Temporary drop' } }) };
      }
      assert.equal(init.headers['X-Upload-Session-Id'], 'opaque-sess-1');
      assert.equal(init.headers['X-Drive-Upload-Url'], undefined);
      return { ok: true, status: 200, json: async () => ({ completed: true, file: { id: 'drive-file-99', name: 'clip.mp4' } }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  const client1 = new CentralDriveSyncClient({ idb: sharedIdb, getToken: () => 'tok', fetchImpl: mockFetch, isOnlineFn: () => true });
  const fakeBlob = new Blob([Buffer.from('hello-video')], { type: 'video/mp4' });
  fakeBlob.name = 'clip.mp4';
  await assert.rejects(() => client1.uploadAssetToCentralDrive('p1', fakeBlob, { assetId: 'asset-1', role: 'source' }), /Temporary drop/);

  // Outbox must STILL contain asset-1!
  const pendingBefore = await sharedIdb.listMediaOutbox();
  assert.equal(pendingBefore.length, 1);
  assert.equal(pendingBefore[0].uploadSessionId, 'opaque-sess-1');

  // Simulated browser reload using same IDB
  const client2 = new CentralDriveSyncClient({ idb: sharedIdb, getToken: () => 'tok', fetchImpl: mockFetch, isOnlineFn: () => true });
  const resumed = await client2.resumePendingMediaUploads();
  assert.equal(resumed.resumed, 1);
  assert.equal(resumed.remaining, 0);
});
