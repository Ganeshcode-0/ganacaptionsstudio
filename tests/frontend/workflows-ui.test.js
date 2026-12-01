/**
 * Automated tests for Round 3 Frontend Deferred Auth Policy & Three Independent Workspaces:
 *   1. index.html deferred Gana login UI + Continue Offline path + distinct workspaces
 *   2. RoughCutWorkspaceController isolation, interval union, PCM silence scan, and promotion
 *   3. NleBridgeWorkspaceController caption interchange & rejection of CMX 3600 EDL
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..', '..');
const {
  RoughCutWorkspaceController,
  NleBridgeWorkspaceController,
  calculateIntervalUnionDuration,
  detectPcmSilenceRanges
} = require(path.join(rootDir, 'js', 'workflows-ui.js'));

function createMockStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  };
}

test('Frontend deferred auth policy: login marked deferred, Continue Offline active, three distinct workspaces present', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // Login deferred indicators & working Continue Offline path
  assert.ok(html.includes('AUTH_DEFERRED'));
  assert.ok(html.includes('id="authContinueOfflineBtn"'));
  assert.ok(html.includes('Login Deferred'));

  // No misleading plugin claims
  assert.equal(/Premiere plugin/i.test(html), false);
  assert.equal(/Cloud Ready/i.test(html), false);

  // Distinct containers for all three independent product workspaces
  assert.ok(html.includes('id="workspaceCaptionStudio"'));
  assert.ok(html.includes('id="workspaceRoughCut"'));
  assert.ok(html.includes('id="workspaceNleBridge"'));

  // BYOS / OAuth honesty in Settings
  assert.ok(html.includes('BYOS Personal Drives'));
  assert.ok(html.includes('OAuth credential exchange deferred'));
});

test('Frontend RoughCutWorkspaceController: isolates state, runs PCM silence scan, merges overlapping cuts, and promotes cleanly', async () => {
  const storage = createMockStorage();
  const rc = new RoughCutWorkspaceController({ storage });

  // Synthesize 3s 1000Hz -> 0 -> 1000Hz Float32 PCM buffer at 1000Hz sample rate
  const sampleRate = 1000;
  const pcm = new Float32Array(3000);
  for (let i = 0; i < 1000; i++) pcm[i] = Math.sin(2 * Math.PI * 50 * (i / sampleRate));
  // 1000..2000 is silence (0.0)
  for (let i = 2000; i < 3000; i++) pcm[i] = Math.sin(2 * Math.PI * 50 * (i / sampleRate));

  const detected = detectPcmSilenceRanges(pcm, sampleRate, { thresholdDb: -30, minSilenceSec: 0.5 });
  assert.ok(detected.length >= 1);
  assert.ok(Math.abs(detected[0].startSec - 1.0) <= 0.15);
  assert.ok(Math.abs(detected[0].endSec - 2.0) <= 0.15);

  const proj = rc.createProject({ title: 'Local Rough Take', sourceDurationSec: 30.0, sourceFileName: 'take1.mp4' });
  rc.setProposedCuts(proj.id, [
    { startSec: 5.0, endSec: 10.0 },
    { startSec: 8.0, endSec: 12.0 } // Overlaps: union is 7s
  ]);
  rc.reviewCut(proj.id, proj.proposedCuts[0].cutId, true);
  rc.reviewCut(proj.id, proj.proposedCuts[1].cutId, true);

  assert.strictEqual(calculateIntervalUnionDuration(30.0, proj.proposedCuts), 23.0);

  const edl = rc.generateCmx3600Edl(proj.id);
  assert.ok(edl.includes('TITLE: Local_Rough_Take'));
  assert.ok(edl.includes('001  AX       V     C'));

  // Promotion to mock Caption Studio appStore creates new project without mutating rough cut
  const createdCaptionProjects = [];
  const mockAppStore = {
    async createProject(input) {
      const p = { id: 'cap_new_1', ...input };
      createdCaptionProjects.push(p);
      return p;
    }
  };
  const promoted = await rc.promoteToCaptionStudio(proj.id, mockAppStore);
  assert.strictEqual(promoted.id, 'cap_new_1');
  assert.strictEqual(promoted.duration, 23.0);
  assert.strictEqual(promoted.originRoughCutId, proj.id);
  assert.strictEqual(proj.sourceDurationSec, 30.0);
});

test('Frontend NleBridgeWorkspaceController: formats caption interchange only and rejects CMX 3600 EDL', () => {
  const nle = new NleBridgeWorkspaceController();
  const cues = [{ startSec: 0.5, endSec: 2.0, text: 'నమస్కారం' }];

  assert.ok(nle.formatCaptionInterchange('srt', cues).includes('00:00:00,500 --> 00:00:02,000'));
  assert.ok(nle.formatCaptionInterchange('vtt', cues).startsWith('WEBVTT'));
  assert.ok(nle.formatCaptionInterchange('fcpxml', cues).includes('<!DOCTYPE fcpxml>'));
  assert.ok(nle.formatCaptionInterchange('premiere_marker_csv', cues).includes('Marker Comment 1'));

  assert.throws(
    () => nle.formatCaptionInterchange('cmx3600_edl', cues),
    /not a caption export format/
  );
});
