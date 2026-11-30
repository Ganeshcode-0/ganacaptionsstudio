/**
 * Automated tests for:
 *   1. BYOS (Bring Your Own Storage) Provider Management
 *   2. Strict State Isolation Between the Three Core Workflows:
 *      - Workflow A: Caption Studio
 *      - Workflow B: AI Rough Cut Studio
 *      - Workflow C: NLE Bridge
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { ByosProviderManager } = require('../../backend/src/storage/byos-provider');
const {
  CaptionStudioService,
  RoughCutStudioService,
  NleBridgeService
} = require('../../backend/src/workflows/workflows');
const { InMemoryProjectRepository } = require('../../backend/src/repositories/project-repository');

// ─── PART 1: BYOS (Bring Your Own Storage) Tests ──────────────────────────────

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

test('BYOS: user authorization grant marks provider CONNECTED and disconnect revokes grant', () => {
  const manager = new ByosProviderManager({
    config: {
      googleDrive: { configured: true, clientId: 'client_id_123' }
    }
  });

  const connected = manager.authorizeUser('user-1', 'google-drive', {
    accessToken: 'valid_user_access_token_xyz',
    accountEmail: 'creator@example.com',
    expiresInSec: 3600
  });

  assert.strictEqual(connected.connected, true);
  assert.strictEqual(connected.status, 'CONNECTED');
  assert.strictEqual(connected.accountEmail, 'creator@example.com');

  // Verify other users remain CONNECT_REQUIRED (isolated per user)
  const user2Status = manager.getProviderStatus('user-2', 'google-drive');
  assert.strictEqual(user2Status.connected, false);
  assert.strictEqual(user2Status.status, 'CONNECT_REQUIRED');

  // Disconnect revokes grant
  const disconnected = manager.disconnectUser('user-1', 'google-drive');
  assert.strictEqual(disconnected.status, 'CONNECT_REQUIRED');
  assert.strictEqual(manager.getProviderStatus('user-1', 'google-drive').connected, false);
});

// ─── PART 2: Three Independent Workflows Isolation Tests ─────────────────────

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
  // Duration must be preserved exactly
  assert.strictEqual(updated.editorState.durationSec, 45.0);
});

test('Workflow B (AI Rough Cut Studio): detects silence cuts non-destructively and handles accept/reject', async () => {
  const repo = new InMemoryProjectRepository();
  const roughCutService = new RoughCutStudioService({ projectRepo: repo });
  const userId = 'user_abc_123';

  const roughProject = await roughCutService.createRoughCutProject(userId, {
    sourceMediaId: 'asset_vid_123',
    sourceDurationSec: 60.0,
    title: 'Interview Raw Takes'
  });

  assert.strictEqual(roughProject.sourceDurationSec, 60.0);
  assert.strictEqual(roughProject.workflowType, 'rough_cut');

  // Detect 3 silence ranges
  const silenceRanges = [
    { startSec: 10.0, endSec: 15.0, reason: 'long_pause' },  // 5.0s
    { startSec: 25.0, endSec: 27.5, reason: 'mic_silence' }, // 2.5s
    { startSec: 40.0, endSec: 44.0, reason: 'hesitation' }   // 4.0s
  ];

  await roughCutService.detectSilenceCuts(userId, roughProject.id, silenceRanges);
  assert.strictEqual(roughProject.proposedCuts.length, 3);
  assert.strictEqual(roughProject.proposedCuts[0].accepted, false);

  // Before accepting any cuts, edited duration equals source duration
  assert.strictEqual(roughCutService.calculateEditedDuration(roughProject), 60.0);

  // Accept first two cuts (5.0s + 2.5s = 7.5s cut)
  const cut1 = roughProject.proposedCuts[0].cutId;
  const cut2 = roughProject.proposedCuts[1].cutId;
  const cut3 = roughProject.proposedCuts[2].cutId;

  await roughCutService.reviewCut(userId, roughProject.id, cut1, { accepted: true });
  await roughCutService.reviewCut(userId, roughProject.id, cut2, { accepted: true });
  await roughCutService.reviewCut(userId, roughProject.id, cut3, { accepted: false });

  // 60.0 - 7.5 = 52.5s
  assert.strictEqual(roughCutService.calculateEditedDuration(roughProject), 52.5);

  // Generate EDL
  const edl = roughCutService.generateEdl(userId, roughProject.id);
  assert.strictEqual(edl.totalCuts, 3);
  assert.strictEqual(edl.appliedCutsCount, 2);
  assert.strictEqual(edl.editedDurationSec, 52.5);
  assert.strictEqual(edl.cuts.length, 2);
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

  // Promote to Caption Studio project
  const promotion = await roughCutService.promoteToCaptionStudioProject(userId, roughProject.id, {
    newTitle: 'Podcast Episode 4 (Tight Edit)'
  });

  assert.strictEqual(promotion.promoted, true);
  assert.strictEqual(promotion.sourceRoughCutId, roughProject.id);
  assert.notStrictEqual(promotion.captionProject.id, roughProject.id);

  // New Caption Studio project exists in repo with the edited duration
  const captionProj = await repo.getOwnedProject(userId, promotion.captionProject.id);
  assert.strictEqual(captionProj.title, 'Podcast Episode 4 (Tight Edit)');
  assert.strictEqual(captionProj.editorState.durationSec, 90.0);

  // Original rough cut project remains untouched with its original source duration
  const originalRough = roughCutService.getOwnedProject(userId, roughProject.id);
  assert.strictEqual(originalRough.sourceDurationSec, 100.0);
  assert.strictEqual(originalRough.proposedCuts.length, 1);
});

test('Workflow C (NLE Bridge): formats captions into valid standard interchange files without mutating cues', () => {
  const captions = [
    { startSec: 1.0, endSec: 3.5, text: 'Hello and welcome' },
    { startSec: 4.0, endSec: 7.25, text: 'Telugu captioning made simple' }
  ];

  // 1. SRT format
  const srt = NleBridgeService.formatCaptions('srt', captions);
  assert.ok(srt.includes('00:00:01,000 --> 00:00:03,500'));
  assert.ok(srt.includes('Hello and welcome'));

  // 2. WebVTT format
  const vtt = NleBridgeService.formatCaptions('vtt', captions);
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.ok(vtt.includes('00:00:01.000 --> 00:00:03.500'));

  // 3. Premiere Markers CSV
  const csv = NleBridgeService.formatCaptions('premiere_csv', captions);
  assert.ok(csv.startsWith('Marker Name,Description,In,Out,Duration,Marker Type'));
  assert.ok(csv.includes('"Hello and welcome",1.000,3.500,2.500,Comment'));

  // 4. FCPXML standard interchange XML
  const fcpxml = NleBridgeService.formatCaptions('fcpxml', captions, { title: 'Test Export' });
  assert.ok(fcpxml.includes('<!DOCTYPE fcpxml>'));
  assert.ok(fcpxml.includes('<text>Hello and welcome</text>'));
  assert.ok(fcpxml.includes('<text>Telugu captioning made simple</text>'));

  // 5. CMX 3600 EDL
  const edl = NleBridgeService.formatCaptions('cmx3600_edl', captions, { title: 'TEST_SUB' });
  assert.ok(edl.includes('TITLE: TEST_SUB'));
  assert.ok(edl.includes('001  AX       V     C'));
  assert.ok(edl.includes('* COMMENT: Hello and welcome'));

  // Captions array was NOT mutated
  assert.strictEqual(captions[0].text, 'Hello and welcome');
  assert.strictEqual(captions.length, 2);
});

test('Workflow C (NLE Bridge): rejects unsupported formats with informative error', () => {
  assert.throws(
    () => NleBridgeService.formatCaptions('unsupported_binary_plugin', []),
    /Unsupported NLE export format/
  );
});
