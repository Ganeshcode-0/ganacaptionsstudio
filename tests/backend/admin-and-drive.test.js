const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const {
  isVerifiedOwnerAdmin,
  resolveEffectiveRole,
  requireOwnerAdmin,
  requireRole
} = require('../../backend/src/middleware/authorization');
const { EntitlementService } = require('../../backend/src/billing/entitlement-service');
const { AdminService } = require('../../backend/src/admin/admin-service');
const { createBackendApp } = require('../../backend/src/app');
const { GanaDriveBYOS } = require('../../js/gdrive-byos');

const REPO_ROOT = path.resolve(__dirname, '../..');

function createTestServer(userMap) {
  const entitlementService = new EntitlementService();
  const adminService = new AdminService({ entitlementService });
  const authMiddleware = {
    async authenticateRequest(req) {
      const auth = req.headers.authorization || '';
      const token = auth.replace(/^Bearer\s+/i, '').trim();
      const user = userMap[token];
      if (!user) {
        const err = new Error('Unauthorized');
        err.statusCode = 401;
        err.code = 'UNAUTHENTICATED';
        throw err;
      }
      req.user = user;
      return user;
    }
  };
  const app = createBackendApp({ authMiddleware, entitlementService, adminService });
  const server = http.createServer((req, res) => app.handleRequest(req, res));
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        entitlementService,
        adminService
      });
    });
  });
}

async function reqJson(url, opts = {}) {
  const res = await fetch(url, opts);
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

test('Stage 1 migration and rollback SQL files exist, preserve groq, and contain no secrets', () => {
  const upPath = path.join(REPO_ROOT, 'backend/database/migrations/004_drive_storage_and_admin_center.sql');
  const downPath = path.join(REPO_ROOT, 'backend/database/migrations/004_drive_storage_and_admin_center.down.sql');
  const up = fs.readFileSync(upPath, 'utf8');
  const down = fs.readFileSync(downPath, 'utf8');

  assert.match(up, /drive_folder_id/);
  assert.match(up, /source_video_drive_id/);
  assert.match(up, /manifest_drive_id/);
  assert.match(up, /CREATE TABLE IF NOT EXISTS platform_settings/);
  assert.match(up, /CREATE TABLE IF NOT EXISTS admin_knowledge_docs/);
  assert.match(up, /CREATE TABLE IF NOT EXISTS admin_integrations/);
  assert.match(up, /rough_cut_minutes_used/);
  assert.match(up, /'groq'/);
  assert.match(up, /ENABLE ROW LEVEL SECURITY/);

  assert.match(down, /DROP TABLE IF EXISTS admin_integrations/);
  assert.match(down, /DROP TABLE IF EXISTS admin_knowledge_docs/);
  assert.match(down, /DROP TABLE IF EXISTS platform_settings/);

  // Ensure no hardcoded real secrets leaked
  assert.doesNotMatch(up, /sk_rh3io|sb_secret_|AIzaSy|gsk_/);
});

test('Owner/admin verification rejects unverified or spoofed emails and accepts verified owner', () => {
  const owner = { id: 'u-owner', email: 'ganacaptionsstudio@gmail.com', emailVerified: true, role: 'user' };
  const unverified = { id: 'u-spoof1', email: 'ganacaptionsstudio@gmail.com', emailVerified: false, role: 'user' };
  const regular = { id: 'u-reg', email: 'creator@example.com', emailVerified: true, role: 'user' };
  const adminRole = { id: 'u-adm', email: 'ops@example.com', emailVerified: true, role: 'admin' };

  assert.equal(isVerifiedOwnerAdmin(owner), true);
  assert.equal(resolveEffectiveRole(owner), 'owner_admin');
  assert.equal(isVerifiedOwnerAdmin(unverified), false);
  assert.equal(resolveEffectiveRole(unverified), 'user');
  assert.equal(isVerifiedOwnerAdmin(regular), false);

  assert.doesNotThrow(() => requireOwnerAdmin({ user: owner }));
  assert.doesNotThrow(() => requireRole({ user: owner }, 'admin'));
  assert.doesNotThrow(() => requireOwnerAdmin({ user: adminRole }));
  assert.throws(() => requireOwnerAdmin({ user: unverified }));
  assert.throws(() => requireOwnerAdmin({ user: regular }));
});

test('Entitlements: owner unlimited bypass, failed jobs do not deduct, retry deduplication, rough_cut_minutes', async () => {
  const svc = new EntitlementService();
  svc.store.setUserPlan('u-free', 'pro_creator', 'active');

  const ownerEnt = await svc.getUserEntitlements('u-owner', undefined, { isOwnerAdmin: true });
  assert.equal(ownerEnt.planCode, 'owner_admin');
  assert.equal(ownerEnt.unlimited, true);

  const ownerConsume = await svc.assertAndConsumeQuota({
    userId: 'u-owner',
    jobId: 'job-owner-1',
    metricType: 'ai_minutes',
    units: 500,
    isOwnerAdmin: true
  });
  assert.equal(ownerConsume.ownerBypass, true);
  assert.equal(ownerConsume.deducted, false);

  // Failed job must not deduct
  const failRes = await svc.assertAndConsumeQuota({
    userId: 'u-free',
    jobId: 'job-fail-1',
    metricType: 'ai_minutes',
    units: 5,
    jobSucceeded: false
  });
  assert.equal(failRes.deducted, false);
  assert.equal(svc.store.getCounter('u-free').aiMinutesUsed, 0);

  // Retry deduplication
  const first = await svc.assertAndConsumeQuota({ userId: 'u-free', jobId: 'job-ok-1', metricType: 'ai_minutes', units: 2 });
  const retry = await svc.assertAndConsumeQuota({ userId: 'u-free', jobId: 'job-ok-1', metricType: 'ai_minutes', units: 2 });
  assert.equal(first.deducted, true);
  assert.equal(retry.deduplicated, true);
  assert.equal(svc.store.getCounter('u-free').aiMinutesUsed, 2);

  // Separate rough_cut_minutes metric
  await svc.assertAndConsumeQuota({ userId: 'u-free', jobId: 'job-rc-1', metricType: 'rough_cut_minutes', units: 3 });
  assert.equal(svc.store.getCounter('u-free').roughCutMinutesUsed, 3);
  assert.equal(svc.store.getCounter('u-free').aiMinutesUsed, 2);
});

test('/api/admin/* strictly returns 403 for non-admin and supports full CRUD + audit logs for verified owner', async () => {
  const ctx = await createTestServer({
    'tok-owner': { id: 'u-owner', email: 'ganacaptionsstudio@gmail.com', emailVerified: true, role: 'user' },
    'tok-spoof': { id: 'u-spoof', email: 'ganacaptionsstudio@gmail.com', emailVerified: false, role: 'user' },
    'tok-user': { id: 'u-user', email: 'creator@example.com', emailVerified: true, role: 'user' }
  });

  try {
    const blockedEndpoints = [
      ['GET', '/api/admin/overview'],
      ['GET', '/api/admin/users'],
      ['GET', '/api/admin/subscriptions'],
      ['GET', '/api/admin/payments'],
      ['GET', '/api/admin/usage'],
      ['GET', '/api/admin/providers'],
      ['PATCH', '/api/admin/providers'],
      ['GET', '/api/admin/knowledge'],
      ['POST', '/api/admin/knowledge'],
      ['GET', '/api/admin/integrations'],
      ['POST', '/api/admin/integrations'],
      ['GET', '/api/admin/audit-logs'],
      ['POST', '/api/admin/billing/reconcile']
    ];

    for (const [method, ep] of blockedEndpoints) {
      const r1 = await reqJson(`${ctx.baseUrl}${ep}`, { method, headers: { Authorization: 'Bearer tok-user' } });
      assert.equal(r1.status, 403, `Expected 403 for regular user on ${method} ${ep}`);
      const r2 = await reqJson(`${ctx.baseUrl}${ep}`, { method, headers: { Authorization: 'Bearer tok-spoof' } });
      assert.equal(r2.status, 403, `Expected 403 for unverified spoof email on ${method} ${ep}`);
    }

    // Owner overview & provider preservation
    const ov = await reqJson(`${ctx.baseUrl}/api/admin/overview`, {
      headers: { Authorization: 'Bearer tok-owner' }
    });
    assert.equal(ov.status, 200);
    assert.equal(ov.json.overview.activeTranscriptionProvider, 'elevenlabs');
    assert.equal(ov.json.overview.runtimeRoutingProvider, 'elevenlabs');

    const providerStatus = await reqJson(`${ctx.baseUrl}/api/admin/providers`, {
      headers: { Authorization: 'Bearer tok-owner' }
    });
    assert.equal(providerStatus.status, 200);
    assert.equal(providerStatus.json.providers.activeProvider, 'elevenlabs');
    assert.equal(providerStatus.json.providers.activeModel, 'scribe_v1');
    assert.equal(providerStatus.json.providers.fallbackEnabled, false);
    assert.deepEqual(providerStatus.json.providers.providers.map(p => p.id), ['elevenlabs']);

    const rejectedGroq = await reqJson(`${ctx.baseUrl}/api/admin/providers`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ activeProvider: 'groq' })
    });
    assert.equal(rejectedGroq.status, 400);

    const rejectedFallback = await reqJson(`${ctx.baseUrl}/api/admin/providers`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fallbackEnabled: true })
    });
    assert.equal(rejectedFallback.status, 400);

    const fixedPolicy = await reqJson(`${ctx.baseUrl}/api/admin/providers`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ activeProvider: 'elevenlabs', fallbackEnabled: false })
    });
    assert.equal(fixedPolicy.status, 200);
    assert.equal(fixedPolicy.json.providers.activeProvider, 'elevenlabs');
    assert.equal(fixedPolicy.json.providers.fallbackEnabled, false);

    const integrations = await reqJson(`${ctx.baseUrl}/api/admin/integrations`, {
      headers: { Authorization: 'Bearer tok-owner' }
    });
    assert.equal(integrations.status, 200);
    assert.equal(integrations.json.integrations.find(i => i.serviceKey === 'elevenlabs')?.status, 'active');
    for (const id of ['groq', 'deepgram', 'sarvam']) {
      assert.equal(integrations.json.integrations.find(i => i.serviceKey === id)?.status, 'disabled');
    }

    const driveIntegration = integrations.json.integrations.find(i => i.serviceKey === 'google_drive');
    assert.equal(driveIntegration?.displayName, 'Central Owner Google Drive');
    assert.ok(driveIntegration?.envVarNames.includes('GOOGLE_DRIVE_OWNER_EMAIL'));
    assert.ok(driveIntegration?.envVarNames.includes('GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY'));
    assert.ok(!driveIntegration?.envVarNames.includes('GOOGLE_CLIENT_ID'));
    assert.match(driveIntegration?.purpose || '', /customer projects/);

    const knowledge = await reqJson(`${ctx.baseUrl}/api/admin/knowledge`, {
      headers: { Authorization: 'Bearer tok-owner' }
    });
    assert.equal(knowledge.status, 200);
    const storageDoc = knowledge.json.docs.find(doc => doc.slug === 'three-layer-storage-architecture');
    assert.match(storageDoc?.contentMd || '', /Central Owner Google Drive/);
    assert.match(storageDoc?.contentMd || '', /Browser IndexedDB/);
    assert.match(storageDoc?.contentMd || '', /GOOGLE_DRIVE_OWNER_EMAIL/);
    assert.doesNotMatch(storageDoc?.contentMd || '', /User Google Drive \(drive\.file\)/);

    assert.equal(ov.json.overview.moduleStatus.coupons, 'excluded');
    assert.equal(ov.json.overview.moduleStatus.userProblemReports, 'on_hold');

    // Knowledge Base CRUD
    const createdKb = await reqJson(`${ctx.baseUrl}/api/admin/knowledge`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Drive Sync Note', category: 'storage', contentMd: 'Resumable upload enabled.' })
    });
    assert.equal(createdKb.status, 201);
    const kbId = createdKb.json.doc.id;

    const patchedKb = await reqJson(`${ctx.baseUrl}/api/admin/knowledge/${kbId}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer tok-owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Drive Sync Note v2' })
    });
    assert.equal(patchedKb.status, 200);
    assert.equal(patchedKb.json.doc.title, 'Drive Sync Note v2');

    const delKb = await reqJson(`${ctx.baseUrl}/api/admin/knowledge/${kbId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-owner' }
    });
    assert.equal(delKb.status, 200);

    // Integrations CRUD
    const createdInt = await reqJson(`${ctx.baseUrl}/api/admin/integrations`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ serviceKey: 'test_svc', displayName: 'Test Service', envVarNames: ['TEST_KEY'], status: 'planned' })
    });
    assert.equal(createdInt.status, 201);
    const intId = createdInt.json.integration.id;

    const delInt = await reqJson(`${ctx.baseUrl}/api/admin/integrations/${intId}`, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok-owner' }
    });
    assert.equal(delInt.status, 200);

    // Audit logs recorded all mutations
    const logs = await reqJson(`${ctx.baseUrl}/api/admin/audit-logs`, {
      headers: { Authorization: 'Bearer tok-owner' }
    });
    assert.equal(logs.status, 200);
    assert.ok(logs.json.logs.length >= 5);
  } finally {
    await new Promise(resolve => ctx.server.close(resolve));
  }
});

test('GanaDriveBYOS: folder tree, resumable upload with 308 resume, manifest save/reopen, replace, delete & quota error', async () => {
  const calls = [];
  let folderSeq = 1;
  let chunkCall = 0;

  const mockFetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET' });
    // Folder search -> empty so it creates
    if (url.includes('/drive/v3/files?q=') && !url.includes('project.json')) {
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    }
    // Create folder
    if (url.endsWith('/drive/v3/files?fields=id,name') && init.method === 'POST') {
      return new Response(JSON.stringify({ id: `fld_${folderSeq++}` }), { status: 200 });
    }
    // Resumable init
    if (url.includes('uploadType=resumable')) {
      return new Response('', {
        status: 200,
        headers: { Location: 'https://upload.example/session/123' }
      });
    }
    // Resumable PUT chunk: first returns 308, second returns 200
    if (url === 'https://upload.example/session/123' && init.method === 'PUT') {
      chunkCall += 1;
      if (chunkCall === 1) {
        return new Response('', {
          status: 308,
          headers: { Range: 'bytes=0-262143' }
        });
      }
      return new Response(JSON.stringify({ id: 'vid_1', name: 'source.mp4', size: '524288' }), { status: 200 });
    }
    // Multipart upload
    if (url.includes('uploadType=multipart')) {
      return new Response(JSON.stringify({ id: 'man_1', name: 'project.json' }), { status: 200 });
    }
    // Replace file
    if (url.includes('uploadType=media') && init.method === 'PATCH') {
      return new Response(JSON.stringify({ id: 'man_1', name: 'project.json' }), { status: 200 });
    }
    // Delete (trash)
    if (url.includes('/drive/v3/files/man_1') && init.method === 'PATCH') {
      return new Response(JSON.stringify({ id: 'man_1', trashed: true }), { status: 200 });
    }
    // Open manifest search
    if (url.includes('project.json') && url.includes('/drive/v3/files?q=')) {
      return new Response(JSON.stringify({ files: [{ id: 'man_1', name: 'project.json' }] }), { status: 200 });
    }
    // Download manifest
    if (url.includes('/drive/v3/files/man_1?alt=media')) {
      return new Response(JSON.stringify({ id: 'proj_1', name: 'Demo', originalVideoDriveId: 'vid_1', captions: [{ text: 'hello' }] }), { status: 200 });
    }
    // Quota error simulation
    if (url.includes('quota-test')) {
      return new Response(JSON.stringify({ error: { message: 'Storage quota exceeded', errors: [{ reason: 'storageQuotaExceeded' }] } }), { status: 403 });
    }
    return new Response('{}', { status: 200 });
  };

  const drive = new GanaDriveBYOS({
    authManager: { getProviderToken: () => 'fake-drive-token', getState: () => ({ isAuthenticated: true, user: { email: 'u@example.com' } }) },
    fetchImpl: mockFetch
  });

  // 1. Folder tree
  const folders = await drive.ensureProjectFolders('proj_1');
  assert.ok(folders.rootId && folders.projectsId && folders.projectFolderId);
  assert.ok(folders.captionsId && folders.audioId && folders.templatesId && folders.exportsId);

  // 2. Resumable upload with 308 + progress
  const progressEvents = [];
  const bigBlob = new Blob([new Uint8Array(524288)], { type: 'video/mp4' });
  const uploaded = await drive.resumableUpload({
    name: 'source.mp4',
    blob: bigBlob,
    mimeType: 'video/mp4',
    parentId: folders.projectFolderId,
    chunkSize: 262144,
    onProgress: (p) => progressEvents.push(p.percent)
  });
  assert.equal(uploaded.id, 'vid_1');
  assert.ok(progressEvents.includes(100));
  assert.equal(drive.getSyncState().status, 'synced');

  // 3. Manifest strips raw Blobs
  const manifest = drive.buildProjectManifest({ id: 'proj_1', title: 'Test', videoBlob: bigBlob, captions: [{ text: 'hi' }] });
  assert.equal(manifest.videoBlob, undefined);
  assert.equal(manifest.captions.length, 1);

  // 4. Open project manifest
  const opened = await drive.openProjectFromDrive(folders.projectFolderId);
  assert.equal(opened.manifestFileId, 'man_1');
  assert.equal(opened.manifest.originalVideoDriveId, 'vid_1');

  // 5. Replace & delete
  const replaced = await drive.replaceFile({ fileId: 'man_1', blob: new Blob(['{}']), mimeType: 'application/json' });
  assert.equal(replaced.id, 'man_1');
  const trashed = await drive.deleteFile('man_1');
  assert.equal(trashed.trashed, true);

  // 6. Quota error classification
  await assert.rejects(
    () => drive._request('https://www.googleapis.com/drive/v3/files?quota-test=1'),
    (err) => err.code === 'DRIVE_QUOTA_EXCEEDED'
  );
});
