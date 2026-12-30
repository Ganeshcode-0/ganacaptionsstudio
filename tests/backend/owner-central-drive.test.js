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
const { createPlanCatalog } = require('../../backend/src/billing/plans');
const { requireVerifiedOwnerOnly } = require('../../backend/src/middleware/authorization');
const { createBackendApp } = require('../../backend/src/app');
const { CentralDriveSyncClient, LocalProjectIdb } = require('../../js/idb-project-store');


test('Drive retention uses 7 days for Free and 98 days for every approved paid plan code and alias', () => {
  const retention = new DriveRetentionService({ driveService: {} });
  const uploadedAt = new Date('2026-01-10T10:00:00.000Z');
  const freeExpiry = new Date(retention.computeExpiresAt({ planCode: 'free', uploadedAt }));
  const expectedFree = new Date(uploadedAt.getTime() + 7 * 24 * 60 * 60 * 1000);
  assert.equal(freeExpiry.toISOString(), expectedFree.toISOString());

  const paidCodes = ['creator', 'starter', 'creator_249', 'pro', 'pro_creator', 'agency', 'pro_plus', 'agency_plus', 'studio', 'team'];
  const expectedPaid = new Date(uploadedAt.getTime() + 98 * 24 * 60 * 60 * 1000);
  for (const planCode of paidCodes) {
    const expiry = retention.computeExpiresAt({ planCode, uploadedAt });
    assert.equal(expiry, expectedPaid.toISOString(), planCode + ' must receive the paid 98-day retention policy');
  }
});

test('Drive upload reservations enforce each plan storage and per-file limits using the server plan catalogue', async () => {
  const GB = 1024 * 1024 * 1024;
  const retention = new DriveRetentionService({
    driveService: {},
    planCatalog: createPlanCatalog(),
    appStorageCapBytes: 32 * GB
  });

  await retention.reserveUploadStorage({
    reservationId: 'creator-nine-gb',
    customerId: 'creator-1',
    planCode: 'starter',
    bytes: 9 * GB
  });
  await assert.rejects(
    () => retention.reserveUploadStorage({
      reservationId: 'creator-over-quota',
      customerId: 'creator-1',
      planCode: 'starter',
      bytes: 2 * GB
    }),
    /plan storage quota/i
  );

  await assert.rejects(
    () => retention.reserveUploadStorage({
      reservationId: 'agency-over-file',
      customerId: 'agency-1',
      planCode: 'agency',
      bytes: 2 * GB + 1
    }),
    /per-file limit/i
  );

  await assert.rejects(
    () => retention.reserveUploadStorage({
      reservationId: 'team-eleven-gb',
      customerId: 'team-1',
      planCode: 'team',
      bytes: 11 * GB
    }),
    /Team storage and per-file upload limits are not configured/i,
    'Team uploads must fail closed while the plan remains unapproved'
  );

  const approvedTeamRetention = new DriveRetentionService({
    driveService: {},
    planCatalog: {
      getPlan(code) {
        return code === 'team'
          ? { planCode: 'studio', maxStorageBytes: 20 * GB, maxFileUploadBytes: 4 * GB, teamStorageUploadStatus: 'APPROVED' }
          : null;
      }
    },
    appStorageCapBytes: 32 * GB
  });
  const approvedTeamUpload = await approvedTeamRetention.reserveUploadStorage({
    reservationId: 'team-approved-upload',
    customerId: 'team-approved',
    planCode: 'team',
    bytes: 3 * GB
  });
  assert.equal(approvedTeamUpload.reserved, true, 'Team uploads become available when approved storage and per-file caps are configured');
});

test('OwnerTokenVault encrypts with AES-256-GCM, persists across reloads, and reports durability honestly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-vault-'));
  const storePath = path.join(tmpDir, 'owner-token.enc');
  const encKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  const vault1 = new OwnerTokenVault({ storePath, encryptionKey: encKey, durableDiskConfirmed: false });
  assert.equal(vault1.getDurabilityReport().durablePersistenceAvailable, false);
  const noDatabaseVault = new OwnerTokenVault({
    db: { isConfigured: false, query: async () => { throw new Error('No database configured'); } },
    encryptionKey: encKey
  });
  assert.equal(noDatabaseVault.getDurabilityReport().databaseBacked, false);
  assert.equal(noDatabaseVault.getDurabilityReport().durablePersistenceAvailable, false);
  await vault1.saveTokens({
    refreshToken: '1//secret-refresh',
    accessToken: 'ya29.secret-access',
    expiresAt: Date.now() + 3600_000,
    ownerEmail: 'ganacaptionsstudio@gmail.com'
  });

  const rawFile = fs.readFileSync(storePath, 'utf8');
  assert.equal(rawFile.includes('secret-refresh'), false);
  assert.equal(rawFile.includes('secret-access'), false);

  // A temp directory is still ephemeral even when a caller accidentally marks it
  // as persistent. Test that the report refuses to make that false claim.
  const vault2 = new OwnerTokenVault({ storePath, encryptionKey: encKey, durableDiskConfirmed: true });
  assert.equal(vault2.getDurabilityReport().durablePersistenceAvailable, false);
  const loaded = await vault2.loadTokens();
  assert.equal(loaded.refreshToken, '1//secret-refresh');
  assert.equal(loaded.ownerEmail, 'ganacaptionsstudio@gmail.com');

  const confirmedDiskVault = new OwnerTokenVault({
    storePath: '/var/data/gana-owner-token.enc',
    encryptionKey: encKey,
    durableDiskConfirmed: true
  });
  assert.equal(confirmedDiskVault.getDurabilityReport().durablePersistenceAvailable, true);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('OwnerDriveOAuth permits verified Admin initiation but only accepts the separate verified Drive owner identity', async () => {
  let now = 1_700_000_000_000;
  let userinfoPayload = { email: 'storage-5tb@example.com', email_verified: true };
  let tokenPayload = { access_token: 'ya29.one', refresh_token: '1//initial-refresh', expires_in: 3600 };

  const vault = new OwnerTokenVault({ encryptionKey: 'test-encryption-key-gana' });
  const oauth = new OwnerDriveOAuth({
    clientId: 'cid-123',
    clientSecret: 'csec-456',
    redirectUri: 'https://ganacaptionsstudio.onrender.com/auth/google/callback',
    adminEmail: 'ganacaptionsstudio@gmail.com',
    ownerEmail: 'storage-5tb@example.com',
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

  // Only the verified Admin identity may initiate the Drive connection.
  assert.throws(() => oauth.startAuthorization({
    ownerUser: { id: 'u2', email: 'other@example.com', emailVerified: true }
  }));
  assert.throws(() => oauth.startAuthorization({
    ownerUser: { id: 'u1', email: 'ganacaptionsstudio@gmail.com', emailVerified: false }
  }));

  const adminUser = { id: 'u1', email: 'ganacaptionsstudio@gmail.com', emailVerified: true };
  const started = oauth.startAuthorization({ ownerUser: adminUser });
  const authUrl = new URL(started.authorizationUrl);
  assert.equal(authUrl.searchParams.get('login_hint'), 'storage-5tb@example.com');

  // OAuth callback independently verifies Google returned the configured Drive account.
  const { state } = started;
  const cb1 = await oauth.handleCallback({ code: 'auth-code-1', state });
  assert.equal(cb1.connected, true);
  assert.equal(cb1.ownerEmail, 'storage-5tb@example.com');

  // Replay same state must fail.
  await assert.rejects(() => oauth.handleCallback({ code: 'auth-code-1', state }), /replayed/i);

  // Expired state must fail.
  const { state: expState } = oauth.startAuthorization({ ownerUser: adminUser });
  now += 11 * 60 * 1000;
  await assert.rejects(() => oauth.handleCallback({ code: 'auth-code-2', state: expState }), /expired/i);

  // Reauth without new refresh_token preserves existing refresh_token.
  tokenPayload = { access_token: 'ya29.two', expires_in: 3600 };
  const { state: s2 } = oauth.startAuthorization({ ownerUser: adminUser });
  await oauth.handleCallback({ code: 'auth-code-3', state: s2 });
  assert.equal((await vault.loadTokens()).refreshToken, '1//initial-refresh');

  // A different Google account or an unverified Drive account is rejected.
  userinfoPayload = { email: 'ganacaptionsstudio@gmail.com', email_verified: true };
  const { state: s3 } = oauth.startAuthorization({ ownerUser: adminUser });
  await assert.rejects(() => oauth.handleCallback({ code: 'auth-code-4', state: s3 }), /rejected/i);
  userinfoPayload = { email: 'storage-5tb@example.com', email_verified: false };
  const { state: s4 } = oauth.startAuthorization({ ownerUser: adminUser });
  await assert.rejects(() => oauth.handleCallback({ code: 'auth-code-5', state: s4 }), /rejected/i);

  // Status never leaks tokens or clientSecret.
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
      const headerValue = (name) => typeof init.headers?.get === 'function'
        ? init.headers.get(name)
        : init.headers?.[name] ?? init.headers?.[name.toLowerCase()];
      assert.equal(headerValue('X-Upload-Session-Id'), 'opaque-sess-1');
      assert.equal(headerValue('X-Drive-Upload-Url'), null);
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

test('Second audit fixes: mig 005 signature, SHA-256 vs MD5, IDB v1->v2 migration, quota recovery, DB errors, cold retention, concurrent CAS & upload restart', async () => {
  const repoRoot = path.resolve(__dirname, '../..');

  // 1. Migration 005 exact 11-parameter signature match
  const mig005 = fs.readFileSync(path.join(repoRoot, 'backend/database/migrations/005_atomic_usage_and_admin_rpcs.sql'), 'utf8');
  const expectedSig = 'public.consume_usage_quota(UUID, UUID, TEXT, BIGINT, DATE, BIGINT, BOOLEAN, TEXT, TEXT, NUMERIC, NUMERIC)';
  assert.equal(mig005.includes(`REVOKE ALL ON FUNCTION ${expectedSig} FROM PUBLIC, anon, authenticated;`), true);
  assert.equal(mig005.includes(`GRANT EXECUTE ON FUNCTION ${expectedSig} TO service_role;`), true);

  // 2. DriveStateStore never swallows PostgreSQL write failures & OwnerTokenVault DB persistence + /tmp honesty
  const failingDb = {
    query: async () => { throw new Error('PG_WRITE_FAILED'); },
    connect: async () => { throw new Error('PG_CONNECT_FAILED'); }
  };
  const queryOnlyFailingStore = new DriveStateStore({
    db: { query: async () => { throw new Error('PG_WRITE_FAILED'); } }
  });
  await assert.rejects(() => queryOnlyFailingStore.save({ appUsedBytes: 100 }), /PG_WRITE_FAILED/);
  const failingStore = new DriveStateStore({ db: failingDb });
  await assert.rejects(() => failingStore.mutate(async s => s), /PG_CONNECT_FAILED/);

  const tmpVault = new OwnerTokenVault({
    storePath: '/tmp/ephemeral-owner-token.enc',
    encryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    durableDiskConfirmed: true
  });
  assert.equal(tmpVault.getDurabilityReport().durablePersistenceAvailable, false);

  let pgVaultRow = null;
  const mockVaultDb = {
    query: async (sql, params) => {
      if (sql.includes('INSERT INTO platform_settings')) {
        pgVaultRow = JSON.parse(params[0]);
        return { rows: [] };
      }
      if (sql.includes('SELECT value_json FROM platform_settings')) {
        return { rows: pgVaultRow ? [{ value_json: pgVaultRow }] : [] };
      }
      if (sql.includes('DELETE FROM platform_settings')) {
        pgVaultRow = null;
        return { rows: [] };
      }
      return { rows: [] };
    }
  };
  const dbVault1 = new OwnerTokenVault({
    db: mockVaultDb,
    encryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
  });
  assert.equal(dbVault1.getDurabilityReport().durablePersistenceAvailable, true);
  assert.equal(dbVault1.getDurabilityReport().mode, 'encrypted_postgresql_vault');
  await dbVault1.saveTokens({ refreshToken: 'ref_pg_1', accessToken: 'acc_pg_1', ownerEmail: 'ganacaptionsstudio@gmail.com' });
  const dbVault2 = new OwnerTokenVault({
    db: mockVaultDb,
    encryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
  });
  const loadedFromPg = await dbVault2.loadTokens();
  assert.equal(loadedFromPg.refreshToken, 'ref_pg_1');
  await dbVault1.clearTokens();
  const dbVault3 = new OwnerTokenVault({
    db: mockVaultDb,
    encryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
  });
  assert.equal(await dbVault3.loadTokens(), null, 'disconnect must delete the PostgreSQL token row across a fresh vault instance');

  // 3. Cold-start retention policy hydration
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-audit2-'));
  const statePath = path.join(tmpDir, 'drive-state.json');
  const store1 = new DriveStateStore({ storePath: statePath });
  const ret1 = new DriveRetentionService({ driveService: {}, stateStore: store1 });
  await ret1.updatePolicy({ id: 'own1', email: 'ganacaptionsstudio@gmail.com' }, { proRetentionMode: 'calendar_month_end' });

  const store2 = new DriveStateStore({ storePath: statePath });
  const retCold = new DriveRetentionService({ driveService: {}, stateStore: store2 });
  const coldExp = await retCold.computeExpiresAtAsync({ planCode: 'pro', uploadedAt: new Date('2026-01-10T10:00:00.000Z') });
  assert.equal(coldExp.startsWith('2026-01-31'), true);
  const freshDefault = new DriveRetentionService({ driveService: {} })
    .computeExpiresAt({ planCode: 'pro', uploadedAt: new Date('2026-01-10T10:00:00.000Z') });
  assert.equal(freshDefault, new Date(new Date('2026-01-10T10:00:00.000Z').getTime() + 98 * 24 * 60 * 60 * 1000).toISOString(),
    'new installations must default paid retention to 98 days');

  // 4. Quota recovery & idempotent deletion ledger + Drive inventory reconciliation
  await retCold.reserveUploadStorage({ reservationId: 'r-free', customerId: 'u-free', planCode: 'free', bytes: 150 * 1024 * 1024 });
  await retCold.commitReservation('r-free', 150 * 1024 * 1024);
  assert.equal(retCold.getQuotaSummary().appUsedBytes, 150 * 1024 * 1024);
  const duplicateCommit = await retCold.commitReservation('r-free', 150 * 1024 * 1024);
  assert.equal(duplicateCommit.alreadyCommitted, true);
  assert.equal(retCold.getQuotaSummary().appUsedBytes, 150 * 1024 * 1024, 'upload retries must not double count storage');
  await retCold.recordMediaDeletion({ fileId: 'f-1', customerId: 'u-free', bytes: 150 * 1024 * 1024 });
  // Second deletion of same fileId must be idempotent (never subtract twice)
  const dupDel = await retCold.recordMediaDeletion({ fileId: 'f-1', customerId: 'u-free', bytes: 150 * 1024 * 1024 });
  assert.equal(dupDel.alreadyRecorded, true);
  assert.equal(retCold.getQuotaSummary().appUsedBytes, 0);
  // Free user can now upload 150 MB again
  const freeAgain = await retCold.reserveUploadStorage({ reservationId: 'r-free-2', customerId: 'u-free', planCode: 'free', bytes: 150 * 1024 * 1024 });
  assert.equal(freeAgain.reserved, true);
  await retCold.releaseReservation('r-free-2');

  // 5. Concurrent Promise.all reservation race at 8 GB cap
  const GB = 1024 * 1024 * 1024;
  const raceResults = await Promise.allSettled([
    retCold.reserveUploadStorage({ reservationId: 'race-1', customerId: 'u-pro', planCode: 'pro', bytes: 5 * GB }),
    retCold.reserveUploadStorage({ reservationId: 'race-2', customerId: 'u-pro', planCode: 'pro', bytes: 5 * GB })
  ]);
  const fulfilledCount = raceResults.filter(r => r.status === 'fulfilled').length;
  const rejectedCount = raceResults.filter(r => r.status === 'rejected').length;
  assert.equal(fulfilledCount, 1);
  assert.equal(rejectedCount, 1);
  await retCold.releaseReservation('race-1');
  await retCold.releaseReservation('race-2');

  // 6. Dual SHA-256 + Google md5Checksum verification, persisted upload session across restart, and concurrent manifest CAS
  const payload = Buffer.from('ABCD');
  const expectedSha256 = crypto.createHash('sha256').update(payload).digest('hex');
  const realMd5 = crypto.createHash('md5').update(payload).digest('hex');
  let manifestFileContent = null;
  let manifestSeq = 0;
  let uploadedVideoBytes = Buffer.alloc(0);

  const mockDriveFetch = async (url, init) => {
    const u = String(url);
    if (u.includes('/files?q=')) {
      if (u.includes('project.json') && manifestFileContent) {
        return new Response(JSON.stringify({ files: [{ id: 'man-1', name: 'project.json', modifiedTime: '2026-12-22T00:00:00Z' }] }), { status: 200 });
      }
      if (u.includes('project.json')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ files: [{ id: 'fld-1', name: 'Gana Captions Studio' }] }), { status: 200 });
    }
    if (u.includes('/files/man-1?alt=media')) {
      return new Response(JSON.stringify(manifestFileContent), { status: 200 });
    }
    if (u.includes('/files/drv-vid-1?alt=media')) {
      return new Response(uploadedVideoBytes, { status: 200 });
    }
    if (u.includes('/files?uploadType=multipart') || (u.includes('/files/man-1?uploadType=media') && init?.method === 'PATCH')) {
      manifestFileContent = JSON.parse(u.includes('multipart') ? init.body.split('\r\n\r\n')[2].split('\r\n--')[0] : init.body);
      manifestSeq = manifestFileContent.saveSequence;
      return new Response(JSON.stringify({ id: 'man-1', name: 'project.json', modifiedTime: '2026-12-22T00:00:01Z' }), { status: 200 });
    }
    if (u.includes('uploadType=resumable')) {
      return new Response('', { status: 200, headers: { Location: 'https://upload.drive.test/sess-persist' } });
    }
    if (u === 'https://upload.drive.test/sess-persist') {
      const cr = init?.headers?.['Content-Range'] || init?.headers?.['content-range'] || '';
      if (cr === 'bytes */4') {
        return new Response('', { status: 308, headers: { Range: 'bytes=0-1' } });
      }
      if (cr === 'bytes 0-1/4') {
        uploadedVideoBytes = Buffer.from(init.body);
        return new Response('', { status: 308, headers: { Range: 'bytes=0-1' } });
      }
      if (cr === 'bytes 2-3/4') {
        uploadedVideoBytes = Buffer.concat([uploadedVideoBytes, Buffer.from(init.body)]);
        const md5Header = init?.headers?.['x-test-bad-md5'] ? '00000000000000000000000000000000' : realMd5;
        return new Response(JSON.stringify({ id: 'drv-vid-1', name: 'clip.mp4', size: '4', md5Checksum: md5Header }), { status: 200 });
      }
    }
    return new Response('{}', { status: 200 });
  };

  const fakeOAuth = { getValidAccessToken: async () => 'owner-tok' };
  const cds1 = new CentralDriveService({ ownerOAuth: fakeOAuth, stateStore: store2, fetchImpl: mockDriveFetch });

  // Concurrent manifest CAS: two simultaneous saves with expectedSequence: 0 -> 1 succeeds, 1 conflicts
  const [m1, m2] = await Promise.all([
    cds1.saveOwnedProjectManifest('c1', 'p1', { name: 'Edit A' }, { expectedSequence: 0 }),
    cds1.saveOwnedProjectManifest('c1', 'p1', { name: 'Edit B' }, { expectedSequence: 0 })
  ]);
  assert.equal([m1.conflict, m2.conflict].filter(Boolean).length, 1);
  assert.equal([m1.conflict, m2.conflict].filter(x => !x).length, 1);

  // Chunk upload + persisted session across backend restart
  const sessInit = await cds1.initiateResumableAssetUpload({
    customerId: 'c1',
    projectId: 'p1',
    role: 'source',
    filename: 'clip.mp4',
    mimeType: 'video/mp4',
    sizeBytes: 4,
    expectedChecksum: expectedSha256,
    checksumAlgorithm: 'sha256'
  });

  // Chunk mismatch (body length != range length) must fail
  await assert.rejects(() => cds1.uploadChunkToOpaqueSession({
    customerId: 'c1',
    projectId: 'p1',
    uploadSessionId: sessInit.uploadSessionId,
    chunkBuffer: Buffer.from('A'),
    contentRange: 'bytes 0-1/4'
  }), /does not match Content-Range/i);

  const c1Res = await cds1.uploadChunkToOpaqueSession({
    customerId: 'c1',
    projectId: 'p1',
    uploadSessionId: sessInit.uploadSessionId,
    chunkBuffer: Buffer.from('AB'),
    contentRange: 'bytes 0-1/4'
  });
  assert.equal(c1Res.uploadedBytes, 2);
  assert.equal(cds1.activeHashers.get(sessInit.uploadSessionId).hashedBytes, 2);

  // Simulate an ambiguous acknowledgement where the server-confirmed Drive
  // offset is ahead of the in-memory digest checkpoint. The digest must be dropped.
  cds1.activeHashers.get(sessInit.uploadSessionId).hashedBytes = 0;
  const statusAfterAmbiguousAck = await cds1.queryUploadSessionStatus('c1', 'p1', sessInit.uploadSessionId);
  assert.equal(statusAfterAmbiguousAck.uploadedBytes, 2);
  assert.equal(cds1.activeHashers.has(sessInit.uploadSessionId), false);

  // Simulate backend restart: brand-new CentralDriveService with empty in-memory Map
  const store3 = new DriveStateStore({ storePath: statePath });
  const cds2 = new CentralDriveService({ ownerOAuth: fakeOAuth, stateStore: store3, fetchImpl: mockDriveFetch });
  const statusAfterRestart = await cds2.queryUploadSessionStatus('c1', 'p1', sessInit.uploadSessionId);
  assert.equal(statusAfterRestart.uploadedBytes, 2);

  const c2Res = await cds2.uploadChunkToOpaqueSession({
    customerId: 'c1',
    projectId: 'p1',
    uploadSessionId: sessInit.uploadSessionId,
    chunkBuffer: Buffer.from('CD'),
    contentRange: 'bytes 2-3/4'
  });
  assert.equal(c2Res.completed, true);
  assert.equal(c2Res.file.md5Checksum, realMd5);
  assert.equal(c2Res.checksum.sha256, expectedSha256, 'checksum must be recomputed from full Drive file after backend restart');
  const completedStatus = await cds2.queryUploadSessionStatus('c1', 'p1', sessInit.uploadSessionId);
  assert.equal(completedStatus.completed, true, 'completed upload receipt must survive retry');
  await cds2.finalizeUploadSession(sessInit.uploadSessionId);
  const completedRetry = await cds2.queryUploadSessionStatus('c1', 'p1', sessInit.uploadSessionId);
  assert.equal(completedRetry.completed, true);
  assert.equal(completedRetry.quotaCommitted, true);

  // Test MD5 mismatch rejection on a fresh single-chunk upload when Google returns wrong md5Checksum
  const badMd5Fetch = async (url, init) => {
    const u = String(url);
    if (u === 'https://upload.drive.test/sess-bad-md5') {
      return new Response(JSON.stringify({ id: 'drv-vid-bad', name: 'bad.mp4', size: '4', md5Checksum: 'deadbeefdeadbeefdeadbeefdeadbeef' }), { status: 200 });
    }
    if (u.includes('uploadType=resumable')) {
      return new Response('', { status: 200, headers: { Location: 'https://upload.drive.test/sess-bad-md5' } });
    }
    return mockDriveFetch(url, init);
  };
  const cds3 = new CentralDriveService({ ownerOAuth: fakeOAuth, stateStore: store3, fetchImpl: badMd5Fetch });
  const badInit = await cds3.initiateResumableAssetUpload({
    customerId: 'c1',
    projectId: 'p1',
    role: 'source',
    filename: 'bad.mp4',
    mimeType: 'video/mp4',
    sizeBytes: 4,
    expectedChecksum: expectedSha256,
    checksumAlgorithm: 'sha256'
  });
  await assert.rejects(() => cds3.uploadChunkToOpaqueSession({
    customerId: 'c1',
    projectId: 'p1',
    uploadSessionId: badInit.uploadSessionId,
    chunkBuffer: Buffer.from('ABCD'),
    contentRange: 'bytes 0-3/4'
  }), /md5Checksum verification failed/i);

  // 7. IndexedDB v1 -> v2 upgrade preserves existing v1 media records
  const { LocalProjectIdb } = require('../../js/idb-project-store.js');
  const v1StoreData = new Map([
    ['p1:source', { key: 'p1:source', projectId: 'p1', role: 'source', blob: new Blob(['V1_VIDEO'], { type: 'video/mp4' }), updatedAt: 1700000000000 }]
  ]);
  let upgradedMediaStoreData = null;
  let upgradedMediaKeyPath = null;
  const fakeIdbFactory = {
    open() {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        const stores = new Map([['media', { keyPath: 'key', data: v1StoreData }]]);
        const makeStoreApi = (name) => ({
          get keyPath() { return stores.get(name)?.keyPath; },
          createIndex() {},
          getAll() {
            const gReq = { onsuccess: null, onerror: null };
            queueMicrotask(() => {
              const vals = Array.from(stores.get(name).data.values());
              gReq.onsuccess?.({ target: { result: vals } });
            });
            return gReq;
          },
          put(rec) {
            const pReq = { onsuccess: null, onerror: null };
            const s = stores.get(name);
            s.data.set(rec[s.keyPath], rec);
            queueMicrotask(() => pReq.onsuccess?.({ target: { result: rec[s.keyPath] } }));
            return pReq;
          }
        });
        const tx = {
          objectStore: (name) => makeStoreApi(name),
          abort() {},
          oncomplete: null,
          onerror: null,
          onabort: null
        };
        const db = {
          objectStoreNames: { contains: (n) => stores.has(n) },
          createObjectStore: (n, opts) => {
            stores.set(n, { keyPath: opts.keyPath, data: new Map() });
            return makeStoreApi(n);
          },
          deleteObjectStore: (n) => stores.delete(n),
          transaction: (storeNames) => {
            const first = Array.isArray(storeNames) ? storeNames[0] : storeNames;
            const localTx = {
              objectStore: (n) => {
                const api = makeStoreApi(n);
                return {
                  ...api,
                  index: () => ({
                    getAll: ([pid, r]) => {
                      const iReq = { onsuccess: null, onerror: null };
                      queueMicrotask(() => {
                        const vals = Array.from(stores.get(n).data.values()).filter(x => x.projectId === pid && x.role === r);
                        iReq.onsuccess?.({ target: { result: vals } });
                        localTx.oncomplete?.();
                      });
                      return iReq;
                    }
                  })
                };
              },
              oncomplete: null,
              onerror: null,
              onabort: null
            };
            return localTx;
          }
        };
        req.onupgradeneeded?.({ oldVersion: 1, newVersion: 2, target: { result: db, transaction: tx } });
        setTimeout(() => {
          upgradedMediaKeyPath = stores.get('media')?.keyPath;
          upgradedMediaStoreData = stores.get('media')?.data;
          req.onsuccess?.({ target: { result: db } });
        }, 20);
      });
      return req;
    }
  };
  const upgradedIdb = new LocalProjectIdb({ indexedDB: fakeIdbFactory });
  await upgradedIdb.readyPromise;
  assert.equal(upgradedMediaKeyPath, 'assetId');
  assert.equal(upgradedMediaStoreData.size, 1);
  const migratedBlob = await upgradedIdb.getMediaBlob('p1', 'source');
  assert.equal(await migratedBlob.text(), 'V1_VIDEO');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});


test('Drive quota recovery reconciles an already-completed customer file when its reservation is missing', async () => {
  let state = {
    appUsedBytes: 40,
    customerUsedBytes: { custA: 40 },
    reservations: {},
    committedReservations: {},
    deletionLedger: {},
    uploadSessions: {}
  };
  const stateStore = {
    async load() { return state; },
    async mutate(mutator) {
      const next = await mutator({ ...state });
      if (next && typeof next === 'object') state = next;
      return state;
    }
  };
  const completedFile = {
    id: 'drive-file-1',
    size: '123',
    trashed: false,
    appProperties: { customerId: 'custA', projectId: 'p2', assetRole: 'source' }
  };
  const driveService = {
    async _driveJson(url) {
      if (url.includes('/files/drive-file-1?')) return completedFile;
      if (url.includes('/files?q=')) return { files: [completedFile] };
      throw new Error('Unexpected Drive API request: ' + url);
    }
  };
  const retention = new DriveRetentionService({ driveService, stateStore });

  const recovered = await retention.recoverCompletedUploadReservation({
    reservationId: 'up_lost_reservation',
    customerId: 'custA',
    projectId: 'p2',
    fileId: 'drive-file-1',
    actualBytes: '123'
  });
  assert.equal(recovered.committed, true);
  assert.equal(recovered.reconciled, true);
  assert.equal(recovered.quota.appUsedBytes, 123);
  assert.equal(recovered.quota.appReservedBytes, 0);

  const retry = await retention.commitReservation('up_lost_reservation', 123);
  assert.equal(retry.committed, true);
  assert.equal(retry.alreadyCommitted, true);
  assert.equal(retention.getQuotaSummary().appUsedBytes, 123, 'recovered file must never be counted twice');
  assert.equal(state.committedReservations.up_lost_reservation.fileId, 'drive-file-1');
});

test('Drive quota recovery refuses files with missing or mismatched customer/project ownership tags', async () => {
  let state = {
    appUsedBytes: 0,
    customerUsedBytes: {},
    reservations: {},
    committedReservations: {},
    deletionLedger: {},
    uploadSessions: {}
  };
  const stateStore = {
    async load() { return state; },
    async mutate(mutator) {
      const next = await mutator({ ...state });
      if (next && typeof next === 'object') state = next;
      return state;
    }
  };
  const retention = new DriveRetentionService({
    stateStore,
    driveService: {
      async _driveJson(url) {
        if (url.includes('/files/private-file?')) {
          return {
            id: 'private-file',
            size: '900',
            trashed: false,
            appProperties: { customerId: 'custB', projectId: 'other-project', assetRole: 'source' }
          };
        }
        return { files: [] };
      }
    }
  });
  const result = await retention.recoverCompletedUploadReservation({
    reservationId: 'lost-private-reservation',
    customerId: 'custA',
    projectId: 'p2',
    fileId: 'private-file',
    actualBytes: 900
  });
  assert.equal(result.committed, false);
  assert.equal(result.reason, 'drive_file_ownership_not_verified');
  assert.equal(state.committedReservations.lost_private_reservation, undefined);
  assert.equal(retention.getQuotaSummary().appUsedBytes, 0);
});

test('Saving with a stale sequence and a missing project manifest returns a null-safe sync conflict', async () => {
  const cds = new CentralDriveService({
    ownerOAuth: { getValidAccessToken: async () => 'owner-token' },
    fetchImpl: async () => { throw new Error('Drive write must not occur for a stale sequence'); }
  });
  cds.ensureProjectFolders = async () => ({ projectFolderId: 'folder-empty' });
  cds._readManifestInFolder = async () => null;

  const result = await cds.saveOwnedProjectManifest(
    'custA',
    'project-without-manifest',
    { name: 'Recovered project' },
    { expectedSequence: 3 }
  );
  assert.equal(result.conflict, true);
  assert.equal(result.serverSequence, 0);
  assert.equal(result.serverManifest, null);
  assert.equal(result.manifestFileId, null);
});
