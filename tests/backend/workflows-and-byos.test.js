/**
 * Automated tests for:
 *   1. BYOS (Bring Your Own Storage) Hardened OAuth & Provider Management
 *   2. Storage Selection & Non-Supabase Video Fallback
 *   3. Strict State Isolation Between the Three Core Workflows:
 *      - Workflow A: Caption Studio
 *      - Workflow B: AI Rough Cut Studio (Real FFmpeg silencedetect, interval union, repo persistence)
 *      - Workflow C: NLE Bridge (SRT, VTT, FCPXML, Premiere Marker CSV, CMX 3600 EDL)
 *   4. Deferred Gana Authentication Boundary Enforcement
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const os = require('node:os');
const fsp = require('node:fs/promises');
const { execFile } = require('node:child_process');

const { ByosProviderManager } = require('../../backend/src/storage/byos-provider');
const {
  CaptionStudioService,
  RoughCutStudioService,
  NleBridgeService
} = require('../../backend/src/workflows/workflows');
const { InMemoryProjectRepository } = require('../../backend/src/repositories/project-repository');
const mediaTools = require('../../backend/src/media/ffmpeg-pipeline');
const { createBackendApp } = require('../../backend/src/app');

// ─── PART 1: BYOS (Bring Your Own Storage) OAuth Hardening ───────────────────

test('BYOS: unconfigured OAuth returns honest NOT_CONFIGURED status without simulating connection', () => {
  const manager = new ByosProviderManager({
    config: {
      googleDrive: { configured: false },
      oneDrive: { configured: false },
      dropbox: { configured: false }
    }
  });

  const status = manager.getProviderStatus('user-1', 'google-drive');
  assert.strictEqual(status.configured, false);
  assert.strictEqual(status.connected, false);
  assert.strictEqual(status.status, 'NOT_CONFIGURED');
  assert.ok(status.message.includes('not configured'));

  const list = manager.listUserProviders('user-1');
  assert.strictEqual(list['google-drive'].status, 'NOT_CONFIGURED');
  assert.strictEqual(list['onedrive'].status, 'NOT_CONFIGURED');
  assert.strictEqual(list['dropbox'].status, 'NOT_CONFIGURED');
});

test('BYOS: configured server OAuth requires explicit user authorization (CONNECT_REQUIRED)', () => {
  const manager = new ByosProviderManager({
    config: {
      googleDrive: { configured: true, clientId: 'client_id_123' },
      oneDrive: { configured: false },
      dropbox: { configured: false }
    }
  });

  const status = manager.getProviderStatus('user-1', 'google-drive');
  assert.strictEqual(status.configured, true);
  assert.strictEqual(status.connected, false);
  assert.strictEqual(status.status, 'CONNECT_REQUIRED');
  assert.ok(status.message.includes('authorization required'));
});

test('BYOS: generates standard OAuth authorization URLs with correct scopes and CSRF state', () => {
  const manager = new ByosProviderManager({
    config: {
      googleDrive: { clientId: 'google-client-id' },
      oneDrive: { clientId: 'ms-client-id' },
      dropbox: { appKey: 'dbx-app-key' }
    }
  });

  const gAuth = manager.getAuthorizationUrl('google-drive', {
    redirectUri: 'https://gana.studio/oauth/callback',
    state: 'csrf_secret_123'
  });
  assert.strictEqual(gAuth.provider, 'google-drive');
  assert.ok(gAuth.authorizationUrl.includes('accounts.google.com/o/oauth2/v2/auth'));
  assert.ok(gAuth.authorizationUrl.includes('client_id=google-client-id'));
  assert.ok(gAuth.authorizationUrl.includes('state=csrf_secret_123'));
  assert.ok(gAuth.authorizationUrl.includes('drive.file'));

  const oneAuth = manager.getAuthorizationUrl('onedrive', {
    redirectUri: 'https://gana.studio/oauth/callback',
    state: 'csrf_secret_456'
  });
  assert.ok(oneAuth.authorizationUrl.includes('login.microsoftonline.com'));
  assert.ok(oneAuth.authorizationUrl.includes('Files.ReadWrite.AppFolder'));

  const dbxAuth = manager.getAuthorizationUrl('dropbox', {
    redirectUri: 'https://gana.studio/oauth/callback',
    state: 'csrf_secret_789'
  });
  assert.ok(dbxAuth.authorizationUrl.includes('dropbox.com/oauth2/authorize'));
  assert.ok(dbxAuth.authorizationUrl.includes('token_access_type=offline'));
});

test('BYOS: strictly rejects direct access token injection without real OAuth exchange', () => {
  const manager = new ByosProviderManager({
    config: { googleDrive: { clientId: 'google-client-id' } }
  });

  assert.throws(
    () => manager.authorizeUser('user-1', 'google-drive', { accessToken: 'fake_injected_token' }),
    /Direct access-token submission is rejected/
  );
});

test('BYOS: code exchange enforces CSRF state validation and reports honest deferred status', async () => {
  const manager = new ByosProviderManager({
    config: { googleDrive: { clientId: 'google-client-id' } }
  });

  // CSRF mismatch fails
  await assert.rejects(
    () => manager.exchangeAuthorizationCode('google-drive', {
      code: 'auth_code_xyz',
      redirectUri: 'https://gana.studio/oauth/callback',
      state: 'attack_state',
      expectedState: 'original_state'
    }),
    /CSRF protection failed/
  );

  // Missing code fails
  await assert.rejects(
    () => manager.exchangeAuthorizationCode('google-drive', {
      code: '',
      redirectUri: 'https://gana.studio/oauth/callback',
      state: 'valid_state',
      expectedState: 'valid_state'
    }),
    /Valid authorization code is required/
  );

  // Honest deferred status returned rather than pretending to store long-lived tokens without user identity
  const exchange = await manager.exchangeAuthorizationCode('google-drive', {
    code: 'valid_auth_code_xyz',
    redirectUri: 'https://gana.studio/oauth/callback',
    state: 'valid_state',
    expectedState: 'valid_state'
  });
  assert.strictEqual(exchange.status, 'BYOS_OAUTH_DEFERRED_PENDING_AUTH');
  assert.strictEqual(exchange.success, false);
  assert.ok(exchange.message.includes('safely deferred until Gana user authentication'));
});

test('BYOS: disconnect revokes user grant', () => {
  const manager = new ByosProviderManager({
    config: { googleDrive: { clientId: 'google-client-id' } }
  });

  // Pre-seed mock verified connection
  manager.userConnections.set('user-1:google-drive', {
    provider: 'google-drive',
    accessToken: 'mock_verified_token',
    accountEmail: 'creator@example.com'
  });

  assert.strictEqual(manager.getProviderStatus('user-1', 'google-drive').status, 'CONNECTED');

  const disconnected = manager.disconnectUser('user-1', 'google-drive');
  assert.strictEqual(disconnected.disconnected, true);
  assert.strictEqual(manager.getProviderStatus('user-1', 'google-drive').status, 'CONNECT_REQUIRED');
});

// ─── PART 2: Storage Selection & Local-First Mode Tests ──────────────────────

test('Storage Selection: /api/media/upload-url returns 400 BYOS_LOCAL_FIRST_MODE in BYOS local-first mode', async () => {
  const projectRepo = new InMemoryProjectRepository();
  const project = await projectRepo.createProject('user-test-1', { title: 'Local BYOS Project', language: 'te' });

  const app = createBackendApp({
    config: { storageMode: 'byos_local' },
    projectRepo,
    authMiddleware: {
      async authenticateRequest() { return { id: 'user-test-1', email: 'test@gana.studio', role: 'authenticated' }; },
      async optionalAuth() { return { id: 'user-test-1', email: 'test@gana.studio', role: 'authenticated' }; }
    }
  });

  const server = require('node:http').createServer(app.handleRequest);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/media/upload-url`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: project.id,
        fileName: 'raw_take.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1024,
        assetRole: 'source_video'
      })
    });

    assert.strictEqual(res.status, 400);
    const data = await res.json();
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.error.code, 'BYOS_LOCAL_FIRST_MODE');
    assert.ok(data.error.message.includes('Direct cloud upload URL is disabled in BYOS local-first mode'));
  } finally {
    server.close();
  }
});

test('Storage Selection: strictly blocks Supabase Storage from receiving source videos', async () => {
  const { SupabaseStorageAdapter } = require('../../backend/src/storage/supabase.storage');
  const projectRepo = new InMemoryProjectRepository();
  const project = await projectRepo.createProject('user-test-1', { title: 'No Supabase Video Project', language: 'te' });

  const dummySupabaseStorage = new SupabaseStorageAdapter({
    supabaseUrl: 'https://bjclzgplwieezifzvhkl.supabase.co',
    serviceRoleKey: 'test_service_key',
    buckets: { media: 'gana-media-private' }
  });

  const app = createBackendApp({
    storage: dummySupabaseStorage,
    projectRepo,
    authMiddleware: {
      async authenticateRequest() { return { id: 'user-test-1', email: 'test@gana.studio', role: 'authenticated' }; },
      async optionalAuth() { return { id: 'user-test-1', email: 'test@gana.studio', role: 'authenticated' }; }
    }
  });

  const server = require('node:http').createServer(app.handleRequest);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/media/upload-url`, {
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
    assert.ok(data.error.message.includes('Supabase Storage is restricted to database metadata'));
  } finally {
    server.close();
  }
});

// ─── PART 3: Workflow A (Caption Studio) Tests ───────────────────────────────

test('Workflow A (Caption Studio): maintains caption cues and styling without altering source duration', async () => {
  const repo = new InMemoryProjectRepository();
  const captionService = new CaptionStudioService(repo);
  const userId = 'user_abc_123';

  const project = await repo.createProject(userId, {
    title: 'Telugu Reel Episode 1',
    language: 'te',
    templateId: 'minimal',
    editorState: { durationSec: 45.0 }
  });

  const segments = [
    { startSec: 0.0, endSec: 2.5, text: 'నమస్కారం అందరికీ', words: [] },
    { startSec: 2.6, endSec: 4.8, text: 'స్వాగతం సుస్వాగతం', words: [] }
  ];

  await captionService.updateCaptions(userId, project.id, segments);
  await captionService.updateStyling(userId, project.id, {
    templateId: 'bold-stroke',
    brandKitId: null,
    styleOverrides: { fontSize: 32 }
  });

  const updated = await repo.getOwnedProject(userId, project.id);
  assert.strictEqual(updated.title, 'Telugu Reel Episode 1');
  assert.strictEqual(updated.templateId, 'bold-stroke');
  assert.strictEqual(updated.editorState.durationSec, 45.0);
});

// ─── PART 4: Workflow B (AI Rough Cut Studio) Real FFmpeg & Persistence ──────

test('Workflow B: performs real media silence detection using FFmpeg silencedetect', async () => {
  const testWavPath = path.join(os.tmpdir(), `gana-silence-test-${crypto.randomUUID()}.wav`);

  try {
    // Generate 3-second audio with exactly 1-second silence in the middle (1.0s to 2.0s)
    await new Promise((resolve, reject) => {
      execFile('ffmpeg', [
        '-y',
        '-f', 'lavfi',
        '-i', 'sine=frequency=1000:duration=1[a1];aevalsrc=0:d=1[a2];sine=frequency=1000:duration=1[a3];[a1][a2][a3]concat=n=3:v=0:a=1',
        testWavPath
      ], (err) => (err ? reject(err) : resolve()));
    });

    const repo = new InMemoryProjectRepository();
    const roughCutService = new RoughCutStudioService({ projectRepo: repo, mediaTools });
    const userId = 'user_audio_test';

    const project = await roughCutService.createRoughCutProject(userId, {
      sourceMediaId: 'media_synthetic_wav',
      sourceDurationSec: 3.0,
      title: 'Silence Test Track'
    });

    const analyzed = await roughCutService.analyzeMediaSilence(userId, project.id, testWavPath, {
      minDurationSec: 0.5,
      noiseThresholdDb: -30
    });

    assert.ok(analyzed.proposedCuts.length >= 1, 'Expected at least one silence cut to be detected by FFmpeg');
    const cut = analyzed.proposedCuts[0];
    assert.strictEqual(cut.reason, 'silence_pause');
    assert.strictEqual(cut.accepted, false, 'Candidate cut must start unaccepted');
    // FFmpeg should identify silence around 1.0s to 2.0s
    assert.ok(Math.abs(cut.startSec - 1.0) < 0.25, `Expected silence start near 1.0s, got ${cut.startSec}`);
    assert.ok(Math.abs(cut.endSec - 2.0) < 0.25, `Expected silence end near 2.0s, got ${cut.endSec}`);
  } finally {
    await fsp.unlink(testWavPath).catch(() => {});
  }
});

test('Workflow B: calculateEditedDuration performs interval union to avoid double-counting overlapping cuts', async () => {
  const repo = new InMemoryProjectRepository();
  const roughCutService = new RoughCutStudioService({ projectRepo: repo });
  const userId = 'user_union_test';

  const project = await roughCutService.createRoughCutProject(userId, {
    sourceMediaId: 'asset_overlap_test',
    sourceDurationSec: 60.0,
    title: 'Overlap Test'
  });

  // Cut 1: 10s -> 15s (5s)
  // Cut 2: 12s -> 18s (6s, overlaps Cut 1)
  // Union is [10s, 18s] = 8s total cut.
  // Cut 3: 30s -> 35s (5s, non-overlapping)
  // Union of accepted cuts [10..18] + [30..35] = 8s + 5s = 13s cut.
  // Resulting duration: 60s - 13s = 47.0s (NOT 60 - (5+6+5) = 44s).

  await roughCutService.detectSilenceCuts(userId, project.id, [
    { startSec: 10.0, endSec: 15.0 },
    { startSec: 12.0, endSec: 18.0 },
    { startSec: 30.0, endSec: 35.0 }
  ]);

  const [cut1, cut2, cut3] = project.proposedCuts;

  // Accept all three cuts
  await roughCutService.reviewCut(userId, project.id, cut1.cutId, { accepted: true });
  await roughCutService.reviewCut(userId, project.id, cut2.cutId, { accepted: true });
  await roughCutService.reviewCut(userId, project.id, cut3.cutId, { accepted: true });

  const duration = roughCutService.calculateEditedDuration(project);
  assert.strictEqual(duration, 47.0, 'Interval union failed to prevent double-counting overlapping cuts');
});

test('Workflow B: rejects invalid, negative, or reversed cut ranges', async () => {
  const repo = new InMemoryProjectRepository();
  const roughCutService = new RoughCutStudioService({ projectRepo: repo });
  const userId = 'user_val_test';

  const project = await roughCutService.createRoughCutProject(userId, {
    sourceMediaId: 'asset_invalid_test',
    sourceDurationSec: 30.0,
    title: 'Validation Project'
  });

  // Negative startSec
  await assert.rejects(
    () => roughCutService.detectSilenceCuts(userId, project.id, [{ startSec: -5.0, endSec: 10.0 }]),
    /cannot be negative/
  );

  // Reversed interval (endSec <= startSec)
  await assert.rejects(
    () => roughCutService.detectSilenceCuts(userId, project.id, [{ startSec: 15.0, endSec: 10.0 }]),
    /must be greater than startSec/
  );

  // Exceeding sourceDurationSec
  await assert.rejects(
    () => roughCutService.detectSilenceCuts(userId, project.id, [{ startSec: 20.0, endSec: 45.0 }]),
    /cannot exceed sourceDurationSec/
  );
});

test('Workflow B: persists rough-cut project and cut reviews in repository across service re-instantiation', async () => {
  const repo = new InMemoryProjectRepository();
  const userId = 'user_persist_test';

  // Session 1: Create project and review a cut
  const service1 = new RoughCutStudioService({ projectRepo: repo });
  const project1 = await service1.createRoughCutProject(userId, {
    sourceMediaId: 'asset_persist_1',
    sourceDurationSec: 50.0,
    title: 'Persistent Rough Cut'
  });

  await service1.detectSilenceCuts(userId, project1.id, [
    { startSec: 10.0, endSec: 20.0 }
  ]);
  const cutId = project1.proposedCuts[0].cutId;
  await service1.reviewCut(userId, project1.id, cutId, { accepted: true });

  // Session 2: Fresh service instance pointing to the same repository
  const service2 = new RoughCutStudioService({ projectRepo: repo });
  const loaded = await service2.getOwnedProject(userId, project1.id);

  assert.strictEqual(loaded.id, project1.id);
  assert.strictEqual(loaded.title, 'Persistent Rough Cut');
  assert.strictEqual(loaded.sourceDurationSec, 50.0);
  assert.strictEqual(loaded.proposedCuts.length, 1);
  assert.strictEqual(loaded.proposedCuts[0].accepted, true, 'Review decision must survive service restart');
  assert.strictEqual(service2.calculateEditedDuration(loaded), 40.0);
});

test('Workflow B promotion: explicitly creates a NEW Caption Studio project without altering rough cut state', async () => {
  const repo = new InMemoryProjectRepository();
  const roughCutService = new RoughCutStudioService({ projectRepo: repo });
  const userId = 'user_abc_123';

  const roughProject = await roughCutService.createRoughCutProject(userId, {
    sourceMediaId: 'asset_vid_456',
    sourceDurationSec: 100.0,
    title: 'Podcast Episode 4'
  });

  await roughCutService.detectSilenceCuts(userId, roughProject.id, [
    { startSec: 20.0, endSec: 30.0, reason: 'dead_air' } // 10s cut
  ]);

  const cutId = roughProject.proposedCuts[0].cutId;
  await roughCutService.reviewCut(userId, roughProject.id, cutId, { accepted: true });

  const promotion = await roughCutService.promoteToCaptionStudioProject(userId, roughProject.id, {
    newTitle: 'Podcast Episode 4 (Tight Edit)'
  });

  assert.strictEqual(promotion.promoted, true);
  assert.strictEqual(promotion.sourceRoughCutId, roughProject.id);
  assert.notStrictEqual(promotion.captionProject.id, roughProject.id);

  const captionProj = await repo.getOwnedProject(userId, promotion.captionProject.id);
  assert.strictEqual(captionProj.title, 'Podcast Episode 4 (Tight Edit)');
  assert.strictEqual(captionProj.editorState.durationSec, 90.0);

  const originalRough = await roughCutService.getOwnedProject(userId, roughProject.id);
  assert.strictEqual(originalRough.sourceDurationSec, 100.0);
  assert.strictEqual(originalRough.proposedCuts.length, 1);
});

// ─── PART 5: Workflow C (NLE Bridge) Semantics Tests ─────────────────────────

test('Workflow C (NLE Bridge): formats captions into valid standard interchange files without mutating cues', () => {
  const captions = [
    { startSec: 1.0, endSec: 3.5, text: 'Hello and welcome' },
    { startSec: 4.0, endSec: 7.25, text: 'Telugu captioning made simple' }
  ];

  // 1. SRT format
  const srt = NleBridgeService.exportCaptions('srt', captions);
  assert.ok(srt.includes('00:00:01,000 --> 00:00:03,500'));
  assert.ok(srt.includes('Hello and welcome'));

  // 2. WebVTT format
  const vtt = NleBridgeService.exportCaptions('vtt', captions);
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.ok(vtt.includes('00:00:01.000 --> 00:00:03.500'));

  // 3. Premiere Markers CSV (explicitly labeled as comment markers)
  const csv = NleBridgeService.exportCaptions('premiere_marker_csv', captions);
  assert.ok(csv.startsWith('Marker Name,Description,In,Out,Duration,Marker Type'));
  assert.ok(csv.includes('"Caption 1","Hello and welcome",1.000,3.500,2.500,Comment'));

  // 4. FCPXML standard interchange XML
  const fcpxml = NleBridgeService.exportCaptions('fcpxml', captions, { title: 'Test Export' });
  assert.ok(fcpxml.includes('<!DOCTYPE fcpxml>'));
  assert.ok(fcpxml.includes('<text>Hello and welcome</text>'));
  assert.ok(fcpxml.includes('<text>Telugu captioning made simple</text>'));

  // 5. CMX 3600 EDL for rough-cut edit decisions
  const edl = NleBridgeService.exportEdl([
    { startSec: 10.0, endSec: 15.0, reason: 'silence_cut' }
  ], { title: 'TEST_ROUGH_CUT' });
  assert.ok(edl.includes('TITLE: TEST_ROUGH_CUT'));
  assert.ok(edl.includes('001  AX       V     C'));
  assert.ok(edl.includes('* COMMENT: silence_cut'));

  // Rejects CMX 3600 in caption export with clear guidance
  assert.throws(
    () => NleBridgeService.exportCaptions('cmx3600', captions),
    /CMX 3600 EDL is an edit decision format for rough cuts, not a caption format/
  );
});

// ─── PART 6: Deferred Authentication Boundary Enforcement ────────────────────

test('Auth Boundary: /api/auth/register and /api/auth/login return HTTP 501 AUTH_DEFERRED', async () => {
  const app = createBackendApp();
  const server = require('node:http').createServer(app.handleRequest);
  await new Promise(resolve => server.listen(0, resolve));
  const port = server.address().port;

  try {
    const regRes = await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'creator@gana.studio', password: 'SecretPassword123!' })
    });
    assert.strictEqual(regRes.status, 501);
    const regData = await regRes.json();
    assert.strictEqual(regData.success, false);
    assert.strictEqual(regData.error.code, 'AUTH_DEFERRED');

    const loginRes = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'creator@gana.studio', password: 'SecretPassword123!' })
    });
    assert.strictEqual(loginRes.status, 501);
    const loginData = await loginRes.json();
    assert.strictEqual(loginData.success, false);
    assert.strictEqual(loginData.error.code, 'AUTH_DEFERRED');
  } finally {
    server.close();
  }
});
