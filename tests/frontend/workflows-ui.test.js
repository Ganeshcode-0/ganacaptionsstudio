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
  detectPcmSilenceRanges,
  parseTimedTranscriptText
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

test('Frontend RoughCut Intelligence UI: parses SRT/timed scripts, detects retakes/false starts/fillers, supports bulk review + undo/redo + OTIO + remapped promotion', async () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  for (const id of [
    'rcVideoPlayer', 'rcPreviewModeBeforeBtn', 'rcPreviewModeAfterBtn',
    'rcTimelineVisualBar', 'rcTranscriptImportInput', 'rcRunTranscriptAnalysisBtn',
    'rcTranscriptPanel', 'rcCategoryTabs', 'rcBulkAcceptCategoryBtn',
    'rcBulkRejectCategoryBtn', 'rcUndoBtn', 'rcRedoBtn', 'rcExportOtioBtn'
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing Rough Cut intelligence DOM element #${id}`);
  }

  const srtScript = [
    '1',
    '00:00:00,000 --> 00:00:02,000',
    'Today I will explain captions.',
    '',
    '2',
    '00:00:02,200 --> 00:00:04,500',
    'Today I will explain captions clearly in Gana.',
    '',
    '3',
    '00:00:05,000 --> 00:00:07,200',
    'Um, first open the... actually go to Settings.',
    '',
    '4',
    '00:00:09,000 --> 00:00:11,000',
    'నమస్కారం now export your file.'
  ].join('\n');

  const parsed = parseTimedTranscriptText(srtScript);
  assert.strictEqual(parsed.sentences.length, 4);
  assert.ok(parsed.words.some(w => w.text.includes('నమస్కారం')));

  const storage = createMockStorage();
  const rc = new RoughCutWorkspaceController({ storage });
  const proj = rc.createProject({ title: 'AI Intelligence Take', sourceDurationSec: 11.5, sourceFileName: 'take.mp4' });
  rc.runTranscriptIntelligence(proj.id, srtScript);

  const active = rc.getActiveProject();
  assert.ok(active.suggestions.some(s => s.analysisType === 'repeated_take'));
  assert.ok(active.suggestions.some(s => s.analysisType === 'false_start'));
  assert.ok(active.suggestions.some(s => s.analysisType === 'filler_disfluency'));
  assert.ok(active.suggestions.some(s => s.analysisType === 'long_pause'));

  // Bulk accept repeated takes -> shorter duration
  const bulk = rc.bulkReviewByCategory(proj.id, 'repeated_take', 'accepted');
  assert.ok(bulk.updatedCount >= 1);
  assert.ok(bulk.editedDurationSec < 11.5);

  // Undo restores original duration; Redo reapplies
  const undone = rc.undo(proj.id);
  assert.strictEqual(undone.undone, true);
  assert.strictEqual(undone.editedDurationSec, 11.5);

  const redone = rc.redo(proj.id);
  assert.strictEqual(redone.redone, true);
  assert.ok(redone.editedDurationSec < 11.5);

  // OpenTimelineIO export structure valid
  const otio = rc.generateOtioTimeline(proj.id, 30);
  assert.strictEqual(otio.OTIO_SCHEMA, 'Timeline.1');
  assert.ok(otio.tracks.children[0].children.length >= 1);

  // Promote with source captions -> later Telugu caption shifts left cleanly
  const mockAppStore = {
    async createProject(input) {
      return { id: 'cap_promoted_2', ...input };
    }
  };
  const promoted = await rc.promoteToCaptionStudio(proj.id, mockAppStore, {
    sourceCaptions: [{ id: 'c_last', startSec: 9.0, endSec: 11.0, text: 'నమస్కారం now export your file.' }]
  });
  assert.strictEqual(promoted.id, 'cap_promoted_2');
  assert.strictEqual(promoted.captions.length, 1);
  assert.ok(promoted.captions[0].startSec < 9.0);
});

test('Frontend RoughCut Expansion UI: Script Match, Multi-Track B-Roll, Jump-Cut Cover presets, Unified Undo/Redo & Canvas Compositing consistency', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  for (const id of [
    'rcGalleryImportInput', 'rcMediaLibraryList', 'rcScriptTextarea', 'rcScriptImportFileInput',
    'rcRunScriptMatchBtn', 'rcScriptMatchPanel', 'rcCompositeCanvas', 'rcMultiTrackContainer',
    'rcJumpCutPresetSelect', 'rcScaleSlider', 'rcOverlayModeSelect', 'rcPipCornerSelect',
    'rcSplitAtPlayheadBtn', 'rcDuplicateClipBtn', 'rcDeleteClipBtn', 'rcRippleDeleteClipBtn',
    'rcAddMarkerBtn', 'rcSnapToggle', 'rcTimelineZoomSlider', 'rcClipMuteCheckbox', 'rcClipVolumeSlider'
  ]) {
    assert.ok(html.includes(`id="${id}"`), `Missing Rough Cut expansion DOM landmark #${id}`);
  }
  assert.ok(html.includes('roughcut-studio-engine.js'));

  const Engine = require(path.join(rootDir, 'js', 'roughcut-studio-engine.js'));
  const rc = new RoughCutWorkspaceController({ storage: createMockStorage() });
  const proj = rc.createProject({ title: 'Expansion Walkthrough', sourceDurationSec: 15.0, sourceFileName: 'main.mp4' });

  // Attach script & align with timed transcript including extra speech + missing line
  const align = rc.attachAndMatchScript(
    proj.id,
    'Welcome to Gana Studio.\n\nOpen settings to export.\n\nMissing concluding tip.',
    {
      rawTranscript: '[0.50-2.50] Welcome to Gana Studio.\n[3.00-5.00] Let me share an extra unscripted note.\n[5.50-8.00] Open settings to export.'
    }
  );
  assert.strictEqual(align.summary.matchedCount, 2);
  assert.strictEqual(align.summary.extraSpeechCount, 1);
  assert.strictEqual(align.summary.missingScriptCount, 1);

  // Gallery asset + V2 PiP B-roll overlay + V1 split + alternate punch-in + Undo/Redo
  const asset = rc.registerGalleryMedia(proj.id, { fileName: 'demo_screen.mp4', mediaType: 'video', durationSec: 8 });
  const baseClipId = proj.timelineDocument.tracks[0].clips[0].clipId;
  rc.applyTimelineEdit(proj.id, { type: 'split_clip', clipId: baseClipId, timelineSec: 6.0 });
  rc.applyTimelineEdit(proj.id, {
    type: 'add_overlay_clip',
    trackId: 'V2',
    assetId: asset.assetId,
    timelineStartSec: 6.0,
    durationSec: 3.0,
    overlayMode: 'pip',
    pipPreset: 'top_right'
  });
  rc.applyJumpCutCover(proj.id, { mode: 'alternate', scale: 1.15 });
  assert.strictEqual(proj.timelineDocument.tracks[0].clips[1].transform.scale, 1.15);
  assert.strictEqual(proj.timelineDocument.tracks[1].clips[0].muted, true);

  // Verify Canvas Compositor draws exact scaled punch-in box & PiP corner coordinates
  const drawCalls = [];
  const mockCtx = {
    fillStyle: '',
    fillRect() {},
    save() {},
    restore() {},
    drawImage(...args) { drawCalls.push(args); }
  };
  const plan = rc.buildCompositingPlan(proj.id);
  const elMap = new Map([
    [proj.timelineDocument.primaryAssetId, { videoWidth: 1000, videoHeight: 500 }],
    [asset.assetId, { videoWidth: 1000, videoHeight: 500 }]
  ]);
  Engine.renderCompositePreviewFrame(mockCtx, 1000, 500, plan, 7.0, elMap);
  assert.strictEqual(drawCalls.length, 2, 'Expected V1 zoomed base + V2 PiP drawn onto composite preview canvas');
  // Base clip 1.15x punch-in -> source width cropped to 1000 / 1.15 ~ 869.57
  assert.ok(drawCalls[0][3] < 875 && drawCalls[0][3] > 865);
  // PiP top_right corner box at x=0.66*1000=660, y=0.04*500=20, w=300, h=150
  assert.strictEqual(drawCalls[1][5], 660);
  assert.strictEqual(drawCalls[1][6], 20);

  // Unified Undo removes alternate zoom; Redo restores it
  rc.undo(proj.id);
  assert.strictEqual(proj.timelineDocument.tracks[0].clips[1].transform.scale, 1.0);
  rc.redo(proj.id);
  assert.strictEqual(proj.timelineDocument.tracks[0].clips[1].transform.scale, 1.15);
});

test('PersonMaskEngine component tracking, temporal smoothing, quality presets & RoughCutAssetBlobStore probing', async () => {
  const { PersonMaskEngine, QUALITY_PRESETS } = require('../../js/masking.js');
  const Engine = require('../../js/roughcut-studio-engine.js');

  const engine = new PersonMaskEngine();
  engine.configure({ quality: 'refined' });
  assert.strictEqual(engine.settings.featherPx, QUALITY_PRESETS.refined.featherPx);
  assert.strictEqual(engine.settings.spillSuppression, QUALITY_PRESETS.refined.spillSuppression);

  // Build synthetic 10x10 two-person mask: person A on left (cols 1..2), person B on right (cols 7..8)
  const w = 10;
  const h = 10;
  const raw = new Float32Array(w * h);
  for (let y = 2; y <= 7; y++) {
    raw[y * w + 1] = 0.95;
    raw[y * w + 2] = 0.95;
    raw[y * w + 7] = 0.92;
    raw[y * w + 8] = 0.92;
  }

  // Click near Person B (xNorm=0.78, yNorm=0.5) -> isolates ONLY Person B component, zeroes Person A
  const isolated = engine._isolateSelectedComponent(raw, w, h, { xNorm: 0.78, yNorm: 0.5 }, 0.35);
  assert.strictEqual(isolated[4 * w + 1], 0, 'Left unconnected person A should be masked out');
  assert.ok(isolated[4 * w + 7] > 0.9, 'Selected right person B should be preserved');

  // Corrupt/empty media guard on probeBrowserMediaMetadata
  await assert.rejects(() => Engine.probeBrowserMediaMetadata(null), /empty/i);
  await assert.rejects(() => Engine.probeBrowserMediaMetadata({ size: 0, name: 'empty.mp4' }), /empty/i);

  const imgMeta = await Engine.probeBrowserMediaMetadata({ name: 'slide.png', type: 'image/png', size: 1024, width: 1920, height: 1080 });
  assert.strictEqual(imgMeta.mediaType, 'image');
  assert.strictEqual(imgMeta.durationSec, 5);
});
