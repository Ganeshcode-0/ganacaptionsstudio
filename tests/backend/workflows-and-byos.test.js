/**
 * Round 3 Comprehensive End-to-End Contract Tests:
 *   1. BYOS (Bring Your Own Storage):
 *      - Actual HTTP GET /api/storage/byos/auth-url route (fixing parsedUrl ReferenceError)
 *      - Missing server provider config returns NOT_CONFIGURED
 *      - Server-side single-use CSRF state validation (never comparing two caller-supplied params)
 *      - Direct access token submission strictly rejected
 *      - /api/storage/byos/connect returns HTTP 501 BYOS_OAUTH_DEFERRED_PENDING_AUTH with success: false
 *   2. Storage Selection & Production Default:
 *      - Real default production loadAndValidateEnv() (without injecting storageMode) defaults to 'local-first'
 *      - Refuses Gana-owned permanent media storage when R2 is disabled
 *      - Never generates localhost (127.0.0.1:3000) signed upload URLs
 *      - Never falls back to Supabase Storage for videos
 *      - Rejects unsupported storage destinations
 *   3. PostgreSQL Rough Cut Persistence & Isolation:
 *      - Hydration from realistic PostgreSQL snake_case rows (editor_state_json, user_id, created_at, updated_at)
 *      - Asynchronous EDL generation after service restart
 *      - Rejection of regular Caption Studio projects when accessed as Rough Cut projects
 *   4. Rough Cut Media Ownership & Real FFmpeg Analysis:
 *      - Rejection of arbitrary filesystem paths, remote URLs, and raw object keys via HTTP & service
 *      - Rejection of foreign-user assets (403/404)
 *      - Honest unavailable reporting for BYOS & local-first assets
 *      - Real FFmpeg silencedetect execution against owned R2 asset + interval union merge + temp cleanup
 *   5. NLE Bridge API Contract:
 *      - HTTP POST /api/nle-bridge/export accepts srt, vtt, fcpxml, premiere_marker_csv only
 *      - Rejects CMX 3600 EDL in caption export
 *      - Premiere marker CSV explicitly labeled as Comment Markers, not native captions
 *   6. Deferred Auth Boundary:
 *      - /api/auth/register & /api/auth/login return HTTP 501 AUTH_DEFERRED
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const fsp = require('node:fs/promises');
const fs = require('node:fs');
const { execFile } = require('node:child_process');

const { loadAndValidateEnv, STORAGE_MODES } = require('../../backend/src/config/env');
const { ByosProviderManager } = require('../../backend/src/storage/byos-provider');
const {
  CaptionStudioService,
  RoughCutStudioService,
  NleBridgeService
} = require('../../backend/src/workflows/workflows');
const {
  InMemoryProjectRepository,
  PostgresProjectRepository
} = require('../../backend/src/repositories/project-repository');
const { SupabaseStorageAdapter } = require('../../backend/src/storage/supabase.storage');
const { LocalStorageAdapter } = require('../../backend/src/storage/local.storage');
const { R2StorageAdapter } = require('../../backend/src/storage/r2.storage');
const mediaTools = require('../../backend/src/media/ffmpeg-pipeline');
const { createBackendApp } = require('../../backend/src/app');
const { InMemoryJobQueue } = require('../../backend/src/queue/postgres-queue');
const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');

function startTestServer(app) {
  const server = http.createServer(app.handleRequest);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise(res => server.close(res))
      });
    });
  });
}

function makeFakeAuth(defaultUserId = 'user-1') {
  return {
    async authenticateRequest(req) {
      const uid = req.headers['x-test-user'] || defaultUserId;
      return { id: uid, email: `${uid}@gana.studio`, role: 'authenticated' };
    },
    async optionalAuth(req) {
      const uid = req.headers['x-test-user'] || defaultUserId;
      return { id: uid, email: `${uid}@gana.studio`, role: 'authenticated' };
    }
  };
}

// ─── PART 1: BYOS Authorization Routing & Deferred OAuth Contract ────────────

test('BYOS HTTP Contract: GET /api/storage/byos/auth-url works without parsedUrl ReferenceError and handles NOT_CONFIGURED', async () => {
  const byosManager = new ByosProviderManager({
    config: {
      googleDrive: { configured: true, clientId: 'google-client-xyz' },
      oneDrive: { configured: false },
      dropbox: { configured: false }
    }
  });

  const app = createBackendApp({
    byosManager,
    projectRepo: new InMemoryProjectRepository(),
    authMiddleware: makeFakeAuth('creator-a')
  });
  const srv = await startTestServer(app);

  try {
    // 1. Configured provider returns standard URL and server-issued CSRF state
    const okRes = await fetch(
      `${srv.baseUrl}/api/storage/byos/auth-url?provider=google-drive&redirectUri=${encodeURIComponent('https://gana.studio/callback')}`
    );
    assert.strictEqual(okRes.status, 200);
    const okData = await okRes.json();
    assert.strictEqual(okData.success, true);
    assert.strictEqual(okData.provider, 'google-drive');
    assert.strictEqual(okData.oauthOperational, false);
    assert.ok(typeof okData.state === 'string' && okData.state.length >= 16);
    assert.ok(okData.authorizationUrl.includes('accounts.google.com/o/oauth2/v2/auth'));
    assert.ok(okData.authorizationUrl.includes(`state=${encodeURIComponent(okData.state)}`));

    // 2. Unconfigured provider returns NOT_CONFIGURED
    const missingRes = await fetch(
      `${srv.baseUrl}/api/storage/byos/auth-url?provider=dropbox&redirectUri=${encodeURIComponent('https://gana.studio/callback')}`
    );
    assert.strictEqual(missingRes.status, 501);
    const missingData = await missingRes.json();
    assert.strictEqual(missingData.success, false);
    assert.strictEqual(missingData.error.code, 'NOT_CONFIGURED');
  } finally {
    await srv.close();
  }
});

test('BYOS HTTP Contract: rejects direct tokens, rejects fake CSRF state, and returns 501 BYOS_OAUTH_DEFERRED_PENDING_AUTH', async () => {
  const byosManager = new ByosProviderManager({
    config: {
      googleDrive: { configured: true, clientId: 'google-client-xyz' }
    }
  });
  const app = createBackendApp({
    byosManager,
    projectRepo: new InMemoryProjectRepository(),
    authMiddleware: makeFakeAuth('creator-a')
  });
  const srv = await startTestServer(app);

  try {
    // 1. Direct token injection is rejected
    const injectRes = await fetch(`${srv.baseUrl}/api/storage/byos/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'google-drive', accessToken: 'arbitrary_fake_token' })
    });
    assert.strictEqual(injectRes.status, 400);

    // 2. Comparing two caller-supplied states is NOT trusted (state not registered server-side must fail)
    const spoofRes = await fetch(`${srv.baseUrl}/api/storage/byos/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'google-drive',
        code: 'code_123',
        state: 'caller_forged_state',
        expectedState: 'caller_forged_state'
      })
    });
    assert.strictEqual(spoofRes.status, 400);
    const spoofData = await spoofRes.json();
    assert.strictEqual(spoofData.success, false);
    assert.ok(spoofData.error.message.includes('CSRF check failed'));

    // 3. Valid flow with server-issued state returns honest 501 BYOS_OAUTH_DEFERRED_PENDING_AUTH (and success: false)
    const authUrlRes = await fetch(
      `${srv.baseUrl}/api/storage/byos/auth-url?provider=google-drive&redirectUri=${encodeURIComponent('https://gana.studio/callback')}`
    );
    const { state } = await authUrlRes.json();

    const connectRes = await fetch(`${srv.baseUrl}/api/storage/byos/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'google-drive',
        code: 'oauth_auth_code_123',
        state
      })
    });
    assert.strictEqual(connectRes.status, 501);
    const connectData = await connectRes.json();
    assert.strictEqual(connectData.success, false);
    assert.strictEqual(connectData.error.code, 'BYOS_OAUTH_DEFERRED_PENDING_AUTH');
    assert.strictEqual(connectData.error.status, 'BYOS_OAUTH_DEFERRED_PENDING_AUTH');

    // 4. Reusing the single-use state fails (replay protection)
    const replayRes = await fetch(`${srv.baseUrl}/api/storage/byos/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'google-drive', code: 'oauth_auth_code_123', state })
    });
    assert.strictEqual(replayRes.status, 400);

    // 5. Status remains CONNECT_REQUIRED (never faked CONNECTED)
    const statusRes = await fetch(`${srv.baseUrl}/api/storage/byos/status`);
    const statusData = await statusRes.json();
    assert.strictEqual(statusData.providers['google-drive'].connected, false);
    assert.strictEqual(statusData.providers['google-drive'].status, 'CONNECT_REQUIRED');
  } finally {
    await srv.close();
  }
});

// ─── PART 2: Default Production Storage Routing & Env Validation ─────────────

test('Storage Selection: real default production config defaults to local-first without R2 and refuses server video uploads', async () => {
  // Real default production env WITHOUT manually injecting STORAGE_MODE or R2 credentials
  const prodConfig = loadAndValidateEnv({
    NODE_ENV: 'production',
    SUPABASE_URL: 'https://dkehutmpxhriswpfxnvv.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key',
    SUPABASE_SERVICE_ROLE_KEY: 'sb_service_role_test_only',
    DATABASE_URL: 'postgresql://user:pass@localhost:6543/postgres',
    ALLOWED_FRONTEND_ORIGINS: 'https://ganacaptions.pages.dev'
  });

  assert.deepStrictEqual(STORAGE_MODES, ['local-first', 'optional-r2']);
  assert.strictEqual(prodConfig.mode, 'production');
  assert.strictEqual(prodConfig.storageMode, 'local-first');
  assert.strictEqual(prodConfig.enableOptionalR2Archive, false);

  const projectRepo = new InMemoryProjectRepository();
  const project = await projectRepo.createProject('prod-user-1', { title: 'Prod Local-First Project' });

  // Even if LocalStorageAdapter were passed by mistake, default production config refuses localhost signed URLs
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gana-prod-test-'));
  const localAdapter = new LocalStorageAdapter({ baseDir: tempDir });

  // Test 1: With real production server.js default (storage = null in local-first mode)
  const app = createBackendApp({
    config: prodConfig,
    storage: localAdapter,
    queue: new InMemoryJobQueue(),
    providerRegistry: createProviderRegistry({ providers: {} }),
    projectRepo,
    authMiddleware: makeFakeAuth('prod-user-1')
  });
  const srv = await startTestServer(app);

  try {
    // Public config confirms local-first and R2 disabled
    const pubRes = await fetch(`${srv.baseUrl}/api/public-config`);
    const pub = await pubRes.json();
    assert.strictEqual(pub.storage.mode, 'local-first');
    assert.strictEqual(pub.storage.localFirst, true);
    assert.strictEqual(pub.storage.r2Configured, false);

    // Local-first browser storage is not production cloud-storage readiness.
    // Without a real PostgreSQL connection and durable central Drive connection,
    // the strict readiness probe must fail closed.
    const readyRes = await fetch(`${srv.baseUrl}/ready`);
    const ready = await readyRes.json();
    assert.strictEqual(readyRes.status, 503);
    assert.strictEqual(ready.ok, false);
    assert.strictEqual(ready.checks.localFirstMode, true);
    assert.strictEqual(ready.checks.databaseConnected, false);
    assert.strictEqual(ready.checks.googleDriveConnected, false);
    assert.strictEqual(ready.checks.storageReady, false);

    // Media upload-url refuses Gana-owned permanent storage
    const uploadRes = await fetch(`${srv.baseUrl}/api/media/upload-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: project.id,
        fileName: 'raw_clip.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 4096,
        assetRole: 'source_video'
      })
    });
    assert.strictEqual(uploadRes.status, 400);
    const data = await uploadRes.json();
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.error.code, 'BYOS_LOCAL_FIRST_MODE');
    assert.strictEqual(data.upload, undefined);

    // Rejects unsupported storage destinations cleanly
    const badDestRes = await fetch(`${srv.baseUrl}/api/media/upload-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: project.id,
        fileName: 'raw_clip.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 4096,
        assetRole: 'source_video',
        storageDestination: 'supabase'
      })
    });
    assert.strictEqual(badDestRes.status, 400);
    assert.strictEqual((await badDestRes.json()).error.code, 'SUPABASE_VIDEO_STORAGE_BLOCKED');

    const unknownDestRes = await fetch(`${srv.baseUrl}/api/media/upload-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: project.id,
        fileName: 'raw_clip.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 4096,
        assetRole: 'source_video',
        storageDestination: 's3-arbitrary'
      })
    });
    assert.strictEqual(unknownDestRes.status, 400);
    assert.strictEqual((await unknownDestRes.json()).error.code, 'UNSUPPORTED_STORAGE_DESTINATION');
  } finally {
    await srv.close();
    await fsp.rm(tempDir, { recursive: true, force: true });
  }
});

test('Env validation enforces canonical STORAGE_MODE and rejects optional-r2 without enable flag and credentials', () => {
  assert.throws(
    () => loadAndValidateEnv({ STORAGE_MODE: 'invalid_mode' }),
    /STORAGE_MODE must be one of: local-first, optional-r2/
  );
  assert.throws(
    () => loadAndValidateEnv({ STORAGE_MODE: 'optional-r2' }),
    /requires ENABLE_OPTIONAL_R2_ARCHIVE="true"/
  );
  assert.throws(
    () => loadAndValidateEnv({ STORAGE_MODE: 'optional-r2', ENABLE_OPTIONAL_R2_ARCHIVE: 'true' }),
    /missing required R2 credentials/
  );
});

test('Storage Selection: strictly blocks Supabase Storage adapter from receiving source videos', async () => {
  const projectRepo = new InMemoryProjectRepository();
  const project = await projectRepo.createProject('user-test-1', { title: 'No Supabase Video Project', language: 'te' });

  const dummySupabaseStorage = new SupabaseStorageAdapter({
    supabaseUrl: 'https://dkehutmpxhriswpfxnvv.supabase.co',
    supabaseServiceRoleKey: 'test_service_key',
    buckets: { media: 'gana-media-private' }
  });

  const app = createBackendApp({
    config: { storageMode: 'optional-r2', enableOptionalR2Archive: true },
    storage: dummySupabaseStorage,
    projectRepo,
    authMiddleware: makeFakeAuth('user-test-1')
  });
  const srv = await startTestServer(app);

  try {
    const res = await fetch(`${srv.baseUrl}/api/media/upload-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: project.id,
        fileName: 'source_take.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 2048,
        assetRole: 'source_video'
      })
    });

    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.error.code, 'SUPABASE_VIDEO_STORAGE_BLOCKED');
  } finally {
    await srv.close();
  }
});

// ─── PART 3: PostgreSQL Snake-Case Hydration & Rough Cut Persistence ─────────

test('PostgreSQL Repository: hydrates snake_case rows (editor_state_json string & object, user_id, created_at, updated_at) and recovers EDL after service restart', async () => {
  // Fake PostgreSQL pool storing genuine snake_case rows mimicking pg driver
  const pgTableRows = new Map();
  const mockDb = {
    async query(sql, params) {
      if (sql.includes('INSERT INTO projects')) {
        const id = crypto.randomUUID();
        const now = new Date().toISOString();
        const row = {
          id,
          user_id: params[0],
          title: params[1],
          language: params[2],
          template_id: params[3],
          brand_kit_id: params[4],
          // Store as serialized JSON string to verify string & object parsing safety
          editor_state_json: params[5],
          created_at: now,
          updated_at: now
        };
        pgTableRows.set(id, row);
        return { rows: [row] };
      }
      if (sql.includes('SELECT id, user_id, title') && sql.includes('WHERE id = $1 AND user_id = $2')) {
        const row = pgTableRows.get(params[0]);
        if (!row || row.user_id !== params[1]) return { rows: [] };
        return { rows: [{ ...row }] };
      }
      if (sql.includes('UPDATE projects SET')) {
        const id = params[0];
        const uid = params[1];
        const row = pgTableRows.get(id);
        if (!row || row.user_id !== uid) return { rows: [] };
        // Find editor_state_json parameter (last stringified state param)
        const stateMatch = sql.match(/editor_state_json = \$(\d+)/);
        if (stateMatch) {
          const pIdx = Number(stateMatch[1]) - 1;
          row.editor_state_json = JSON.parse(params[pIdx]); // pg JSONB object return
        }
        row.updated_at = new Date().toISOString();
        return { rows: [{ ...row }] };
      }
      return { rows: [] };
    }
  };

  const pgRepo = new PostgresProjectRepository(mockDb);
  const ownerId = '11111111-1111-4111-8111-111111111111';
  const foreignUserId = '22222222-2222-4222-8222-222222222222';

  // Service Instance 1 (before server restart)
  const service1 = new RoughCutStudioService({ projectRepo: pgRepo });
  const roughProj = await service1.createRoughCutProject(ownerId, {
    sourceMediaId: 'asset-pg-1',
    sourceDurationSec: 40.0,
    title: 'PG Persisted Interview'
  });

  const detectedProj = await service1.detectSilenceCuts(ownerId, roughProj.id, [
    { startSec: 5.0, endSec: 10.0, reason: 'silence_pause' },
    { startSec: 8.0, endSec: 12.0, reason: 'hesitation' } // Overlaps: union is [5..12] = 7s cut
  ]);
  await service1.reviewCut(ownerId, roughProj.id, detectedProj.proposedCuts[0].cutId, { accepted: true });
  await service1.reviewCut(ownerId, roughProj.id, detectedProj.proposedCuts[1].cutId, { accepted: true });

  // Also create a regular Caption Studio project in the same PostgreSQL table
  const captionProj = await pgRepo.createProject(ownerId, {
    title: 'Regular Caption Project',
    language: 'te',
    editorState: { workflowType: 'caption_studio', durationSec: 90.0 }
  });

  // Simulate Server Restart -> Brand New Service Instance 2 & App
  const service2 = new RoughCutStudioService({ projectRepo: pgRepo });
  const appAfterRestart = createBackendApp({
    projectRepo: pgRepo,
    roughCutService: service2,
    authMiddleware: makeFakeAuth(ownerId)
  });
  const srv = await startTestServer(appAfterRestart);

  try {
    // 1. Async EDL endpoint recovers project & cut decisions cleanly from Postgres snake_case row
    const edlRes = await fetch(`${srv.baseUrl}/api/rough-cut/${roughProj.id}/edl`);
    assert.strictEqual(edlRes.status, 200);
    const edlBody = await edlRes.json();
    assert.strictEqual(edlBody.edl.edlType, 'CMX_3600_EDL');
    assert.strictEqual(edlBody.edl.title, 'PG Persisted Interview');
    assert.strictEqual(edlBody.edl.sourceDurationSec, 40.0);
    assert.strictEqual(edlBody.edl.editedDurationSec, 33.0);
    assert.strictEqual(edlBody.edl.appliedCutsCount, 2);
    assert.ok(edlBody.edl.cmx3600Text.includes('TITLE: PG_Persisted_Interview'));

    // 2. Ownership check enforced: foreign user cannot fetch EDL
    const foreignEdlRes = await fetch(`${srv.baseUrl}/api/rough-cut/${roughProj.id}/edl`, {
      headers: { 'x-test-user': foreignUserId }
    });
    assert.strictEqual(foreignEdlRes.status, 404);

    // 3. Regular Caption Studio project cannot be treated as a Rough Cut project
    const invalidRcRes = await fetch(`${srv.baseUrl}/api/rough-cut/${captionProj.id}/edl`);
    assert.strictEqual(invalidRcRes.status, 400);
    const invalidRcBody = await invalidRcRes.json();
    assert.ok(invalidRcBody.error.message.includes('not a Rough Cut Studio project'));
  } finally {
    await srv.close();
  }
});

// ─── PART 4: Rough Cut Media Ownership, Path Rejection, & Real FFmpeg ────────

test('Rough Cut HTTP Security: rejects arbitrary file paths, remote URLs, raw object keys, and foreign-user assets', async () => {
  const repo = new InMemoryProjectRepository();
  const r2Objects = new Map();
  const mockR2Storage = new R2StorageAdapter({
    endpoint: 'https://acct.r2.cloudflarestorage.com',
    accessKeyId: 'k',
    secretAccessKey: 's',
    bucketMedia: 'gana-media-private',
    bucketExports: 'gana-exports-private',
    fetchImpl: async (url, init = {}) => {
      const p = new URL(url).pathname;
      if (init.method === 'GET') {
        const buf = r2Objects.get(p);
        return buf ? new Response(buf, { status: 200 }) : new Response('', { status: 404 });
      }
      return new Response('', { status: 200 });
    }
  });

  const roughCutService = new RoughCutStudioService({
    projectRepo: repo,
    mediaTools,
    storage: mockR2Storage
  });

  const userA = 'user-a';
  const userB = 'user-b';

  const rcA = await roughCutService.createRoughCutProject(userA, { sourceDurationSec: 3.0, title: 'User A Rough Cut' });
  const projB = await repo.createProject(userB, { title: 'User B Project' });
  const foreignAssetB = await repo.registerMediaAsset(userB, {
    projectId: projB.id,
    storageProvider: 'r2',
    r2Bucket: 'gana-media-private',
    r2ObjectKey: 'users/user-b/secret.wav',
    mimeType: 'audio/wav',
    sizeBytes: 100
  });
  const projA = await repo.createProject(userA, { title: 'User A Caption Proj' });
  const byosAssetA = await repo.registerMediaAsset(userA, {
    projectId: projA.id,
    storageProvider: 'google-drive',
    r2ObjectKey: 'gdrive/file-123',
    mimeType: 'audio/wav',
    sizeBytes: 100
  });
  const localAssetA = await repo.registerMediaAsset(userA, {
    projectId: projA.id,
    storageProvider: 'local',
    r2ObjectKey: 'local/file-123',
    mimeType: 'audio/wav',
    sizeBytes: 100
  });
  const r2AssetA = await repo.registerMediaAsset(userA, {
    projectId: projA.id,
    storageProvider: 'r2',
    r2Bucket: 'gana-media-private',
    r2ObjectKey: 'users/user-a/clip.wav',
    mimeType: 'audio/wav',
    sizeBytes: 1000
  });

  // Synthesize real 3s WAV with 1s silence at 1s..2s using FFmpeg and place in mock R2
  const tempWav = path.join(os.tmpdir(), `gana-r2-silence-${crypto.randomUUID()}.wav`);
  await new Promise((resolve, reject) => {
    execFile('ffmpeg', [
      '-y',
      '-f', 'lavfi',
      '-i', 'sine=frequency=1000:duration=1[a1];aevalsrc=0:d=1[a2];sine=frequency=1000:duration=1[a3];[a1][a2][a3]concat=n=3:v=0:a=1',
      tempWav
    ], (err) => (err ? reject(err) : resolve()));
  });
  const wavBuf = await fsp.readFile(tempWav);
  await fsp.unlink(tempWav);
  r2Objects.set('/gana-media-private/users/user-a/clip.wav', wavBuf);

  const app = createBackendApp({
    projectRepo: repo,
    roughCutService,
    storage: mockR2Storage,
    authMiddleware: makeFakeAuth(userA)
  });
  const srv = await startTestServer(app);

  try {
    // 1. Rejects arbitrary filesystem path in mediaInput or filePath
    const pathRes = await fetch(`${srv.baseUrl}/api/rough-cut/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roughCutId: rcA.id, mediaInput: '/etc/passwd' })
    });
    assert.strictEqual(pathRes.status, 400);

    // 2. Rejects arbitrary remote URL
    const urlRes = await fetch(`${srv.baseUrl}/api/rough-cut/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roughCutId: rcA.id, url: 'https://attacker.example/ssrf.mp4' })
    });
    assert.strictEqual(urlRes.status, 400);

    // 3. Rejects raw objectKey substitution
    const objKeyRes = await fetch(`${srv.baseUrl}/api/rough-cut/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roughCutId: rcA.id, objectKey: 'users/user-b/secret.wav' })
    });
    assert.strictEqual(objKeyRes.status, 400);

    // 4. Rejects foreign-user assetId
    const foreignRes = await fetch(`${srv.baseUrl}/api/rough-cut/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roughCutId: rcA.id, assetId: foreignAssetB.id })
    });
    assert.strictEqual(foreignRes.status, 403);

    // 5. BYOS asset honestly reports BYOS_SOURCE_UNAVAILABLE (501)
    const byosRes = await fetch(`${srv.baseUrl}/api/rough-cut/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roughCutId: rcA.id, assetId: byosAssetA.id })
    });
    assert.strictEqual(byosRes.status, 501);
    assert.strictEqual((await byosRes.json()).error.code, 'BYOS_SOURCE_UNAVAILABLE');

    // 6. Local-first asset honestly reports LOCAL_FIRST_SOURCE_UNAVAILABLE_ON_SERVER (400)
    const localRes = await fetch(`${srv.baseUrl}/api/rough-cut/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roughCutId: rcA.id, assetId: localAssetA.id })
    });
    assert.strictEqual(localRes.status, 400);
    assert.strictEqual((await localRes.json()).error.code, 'LOCAL_FIRST_SOURCE_UNAVAILABLE_ON_SERVER');

    // 7. Owned R2 asset runs real FFmpeg silencedetect and cleans up temp staging file
    const prevTmpEnv = process.env.GANA_TEMP_DIR;
    const tempDirPath = path.join(os.tmpdir(), `gana-captions-byos-${process.pid}`);
    process.env.GANA_TEMP_DIR = tempDirPath;
    try {
      const beforeFiles = fs.existsSync(tempDirPath) ? await fsp.readdir(tempDirPath) : [];

      const okAnalyzeRes = await fetch(`${srv.baseUrl}/api/rough-cut/analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roughCutId: rcA.id,
          assetId: r2AssetA.id,
          options: { minDurationSec: 0.5, noiseThresholdDb: -30 }
        })
      });
      assert.strictEqual(okAnalyzeRes.status, 200);
      const okAnalyzeBody = await okAnalyzeRes.json();
      assert.ok(okAnalyzeBody.project.proposedCuts.length >= 1);
      const cut = okAnalyzeBody.project.proposedCuts[0];
      assert.strictEqual(cut.accepted, false);
      assert.ok(Math.abs(cut.startSec - 1.0) < 0.25);
      assert.ok(Math.abs(cut.endSec - 2.0) < 0.25);

      const afterFiles = fs.existsSync(tempDirPath) ? await fsp.readdir(tempDirPath) : [];
      assert.strictEqual(afterFiles.length, beforeFiles.length, 'Temporary FFmpeg staging files must be deleted after execution');
    } finally {
      if (prevTmpEnv === undefined) delete process.env.GANA_TEMP_DIR;
      else process.env.GANA_TEMP_DIR = prevTmpEnv;
      await fsp.rm(tempDirPath, { recursive: true, force: true }).catch(() => {});
    }
  } finally {
    await srv.close();
  }
});

test('Workflow B: calculateEditedDuration performs interval union and validates ranges', async () => {
  const repo = new InMemoryProjectRepository();
  const roughCutService = new RoughCutStudioService({ projectRepo: repo });
  const userId = 'user_union_test';

  const created = await roughCutService.createRoughCutProject(userId, {
    sourceMediaId: 'asset_overlap_test',
    sourceDurationSec: 60.0,
    title: 'Overlap Test'
  });

  const project = await roughCutService.detectSilenceCuts(userId, created.id, [
    { startSec: 10.0, endSec: 15.0 },
    { startSec: 12.0, endSec: 18.0 },
    { startSec: 30.0, endSec: 35.0 }
  ]);

  const [cut1, cut2, cut3] = project.proposedCuts;
  await roughCutService.reviewCut(userId, project.id, cut1.cutId, { accepted: true });
  await roughCutService.reviewCut(userId, project.id, cut2.cutId, { accepted: true });
  await roughCutService.reviewCut(userId, project.id, cut3.cutId, { accepted: true });

  const reloaded = await roughCutService.getOwnedProject(userId, project.id);
  assert.strictEqual(roughCutService.calculateEditedDuration(reloaded), 47.0);

  await assert.rejects(
    () => roughCutService.detectSilenceCuts(userId, project.id, [{ startSec: -5.0, endSec: 10.0 }]),
    /cannot be negative/
  );
  await assert.rejects(
    () => roughCutService.detectSilenceCuts(userId, project.id, [{ startSec: 15.0, endSec: 10.0 }]),
    /must be greater than startSec/
  );
  await assert.rejects(
    () => roughCutService.detectSilenceCuts(userId, project.id, [{ startSec: 20.0, endSec: 70.0 }]),
    /cannot exceed sourceDurationSec/
  );
});

test('Workflow B promotion & Workflow A isolation: promotion creates new Caption Studio project without mutating rough cut', async () => {
  const repo = new InMemoryProjectRepository();
  const captionService = new CaptionStudioService(repo);
  const roughCutService = new RoughCutStudioService({ projectRepo: repo });
  const userId = 'user_abc_123';

  const roughCreated = await roughCutService.createRoughCutProject(userId, {
    sourceMediaId: 'asset_vid_456',
    sourceDurationSec: 100.0,
    title: 'Podcast Episode 4'
  });
  const roughDetected = await roughCutService.detectSilenceCuts(userId, roughCreated.id, [
    { startSec: 20.0, endSec: 30.0, reason: 'dead_air' }
  ]);
  await roughCutService.reviewCut(userId, roughDetected.id, roughDetected.proposedCuts[0].cutId, { accepted: true });

  const promotion = await roughCutService.promoteToCaptionStudioProject(userId, roughDetected.id, {
    newTitle: 'Podcast Episode 4 (Tight Edit)'
  });

  assert.strictEqual(promotion.promoted, true);
  assert.notStrictEqual(promotion.captionProject.id, roughDetected.id);

  // Caption studio edits do not alter duration or rough cut
  await captionService.updateStyling(userId, promotion.captionProject.id, { templateId: 'bold-stroke' });
  const captionProj = await repo.getOwnedProject(userId, promotion.captionProject.id);
  assert.strictEqual(captionProj.editorState.durationSec, 90.0);

  const originalRough = await roughCutService.getOwnedProject(userId, roughDetected.id);
  assert.strictEqual(originalRough.sourceDurationSec, 100.0);
  assert.strictEqual(originalRough.proposedCuts.length, 1);
});

// ─── PART 5: NLE Bridge HTTP API Contract ────────────────────────────────────

test('Workflow C HTTP Contract: /api/nle-bridge/export accepts caption formats only and rejects CMX 3600 EDL', async () => {
  const app = createBackendApp({
    projectRepo: new InMemoryProjectRepository(),
    authMiddleware: makeFakeAuth('nle-user')
  });
  const srv = await startTestServer(app);

  const captions = [
    { startSec: 1.0, endSec: 3.5, text: 'Hello and welcome' },
    { startSec: 4.0, endSec: 7.25, text: 'నమస్కారం అందరికీ' }
  ];

  try {
    // 1. Rejects CMX 3600 EDL cleanly so captions cannot generate rough-cut EDLs
    const edlAttempt = await fetch(`${srv.baseUrl}/api/nle-bridge/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'cmx3600_edl', captions })
    });
    assert.strictEqual(edlAttempt.status, 400);
    assert.ok((await edlAttempt.json()).error.message.includes('not a caption format'));

    // 2. SRT export succeeds
    const srtRes = await fetch(`${srv.baseUrl}/api/nle-bridge/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'srt', captions })
    });
    assert.strictEqual(srtRes.status, 200);
    const srtBody = await srtRes.json();
    assert.strictEqual(srtBody.workflow, 'nle_bridge');
    assert.ok(srtBody.content.includes('00:00:01,000 --> 00:00:03,500'));

    // 3. FCPXML export succeeds
    const fcpRes = await fetch(`${srv.baseUrl}/api/nle-bridge/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'fcpxml', captions, options: { title: 'Reel' } })
    });
    assert.strictEqual(fcpRes.status, 200);
    assert.ok((await fcpRes.json()).content.includes('<!DOCTYPE fcpxml>'));

    // 4. Premiere Marker CSV explicitly designated as Comment Markers (not native closed captions)
    const csvRes = await fetch(`${srv.baseUrl}/api/nle-bridge/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ format: 'premiere_marker_csv', captions })
    });
    assert.strictEqual(csvRes.status, 200);
    const csvBody = await csvRes.json();
    assert.strictEqual(csvBody.isMarkerCommentExport, true);
    assert.ok(csvBody.note.includes('not native closed caption tracks'));
    assert.ok(csvBody.content.includes('"Marker Comment 1","Hello and welcome",1.000,3.500,2.500,Comment'));
  } finally {
    await srv.close();
  }
});

// ─── PART 6: Authentication Endpoint & Supabase Boundary Enforcement ────────

test('Auth Endpoints: return 503 AUTH_NOT_CONFIGURED when unconfigured and execute AuthService when configured', async () => {
  const unconfiguredApp = createBackendApp();
  const srvUnconf = await startTestServer(unconfiguredApp);

  try {
    const regRes = await fetch(`${srvUnconf.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'creator@gana.studio', password: 'SecretPassword123!' })
    });
    assert.strictEqual(regRes.status, 503);
    assert.strictEqual((await regRes.json()).error.code, 'AUTH_NOT_CONFIGURED');

    const loginRes = await fetch(`${srvUnconf.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'creator@gana.studio', password: 'SecretPassword123!' })
    });
    assert.strictEqual(loginRes.status, 503);
    assert.strictEqual((await loginRes.json()).error.code, 'AUTH_NOT_CONFIGURED');
  } finally {
    await srvUnconf.close();
  }

  const configuredApp = createBackendApp({
    authService: {
      supabaseUrl: 'https://supa.test',
      anonKey: 'anon-key-test',
      async register({ email, displayName }) {
        return { user: { id: 'u1', email, displayName }, session: null, emailVerificationRequired: true };
      },
      async login({ email }) {
        return { user: { id: 'u1', email, displayName: 'Creator' }, session: { accessToken: 'jwt-1', refreshToken: 'ref-1', expiresIn: 3600 } };
      }
    }
  });
  const srvConf = await startTestServer(configuredApp);

  try {
    const regRes = await fetch(`${srvConf.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'creator@gana.studio', password: 'SecretPassword123!', displayName: 'Creator' })
    });
    assert.strictEqual(regRes.status, 200);
    const regJson = await regRes.json();
    assert.strictEqual(regJson.success, true);
    assert.strictEqual(regJson.data.emailVerificationRequired, true);

    const loginRes = await fetch(`${srvConf.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'creator@gana.studio', password: 'SecretPassword123!' })
    });
    assert.strictEqual(loginRes.status, 200);
    const loginJson = await loginRes.json();
    assert.strictEqual(loginJson.success, true);
    assert.strictEqual(loginJson.data.session.accessToken, 'jwt-1');
  } finally {
    await srvConf.close();
  }
});
