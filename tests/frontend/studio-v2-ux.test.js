const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..', '..');
const studio = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
const backendApp = fs.readFileSync(path.join(root, 'backend', 'src', 'app.js'), 'utf8');
const authz = fs.readFileSync(path.join(root, 'backend', 'src', 'middleware', 'authorization.js'), 'utf8');
const creatorAssets = fs.readFileSync(path.join(root, 'js', 'creator-assets.js'), 'utf8');
const cloudUi = fs.readFileSync(path.join(root, 'js', 'cloud-ui.js'), 'utf8');
const { buildFullManifest, applyManifestToProject } = require('../../js/studio-drive-sync');
const { sendJsonError } = require('../../backend/src/middleware/error-handler');

test('Studio V2 inline JavaScript parses without syntax errors', () => {
  const inlineScripts = studio.split('<script>').slice(1).map(part => part.split('</script>')[0]).filter(Boolean);
  assert.ok(inlineScripts.length > 0, 'Studio inline script must be present');
  inlineScripts.forEach((script, index) => {
    const tempPath = path.join(os.tmpdir(), `studio-v2-inline-${process.pid}-${index}.js`);
    try {
      fs.writeFileSync(tempPath, script, 'utf8');
      const checked = spawnSync(process.execPath, ['--check', tempPath], { encoding: 'utf8' });
      assert.equal(checked.status, 0, checked.stderr || checked.stdout || `Inline script ${index} failed node --check.`);
    } finally {
      try { fs.unlinkSync(tempPath); } catch (_) {}
    }
  });
});

test('Timeline has vertically scrollable rows and a working add text layer control', () => {
  assert.ok(studio.includes('#timelineScroll {'));
  assert.ok(studio.includes('overflow-y: auto !important'));
  assert.ok(studio.includes('#timelineCanvas {'));
  assert.ok(studio.includes('height: auto !important'));
  assert.ok(studio.includes('id="timelineExtraTracks"'));
  assert.ok(studio.includes('id="btnAddTimelineLayer"'));
  assert.ok(studio.includes('function createTimelineTextLayer()'));
  assert.ok(studio.includes('data-extra-track'));
  assert.ok(studio.includes('proj.timelineTracks.push(track)'));
});

test('Language and cue density are inside Caption tools, not the editor header', () => {
  const captionsPanel = studio.slice(studio.indexOf('id="tabCaptions"'), studio.indexOf('id="tabTemplates"'));
  assert.equal(studio.includes('data-lang='), false);
  assert.equal(studio.includes('.lang-btn'), false);
  assert.ok(captionsPanel.includes('id="captionScriptMode"'));
  assert.ok(captionsPanel.includes('id="captionWordsPerCue"'));
});

test('Auto Captions preserves real word timestamps and groups one to four words per cue', () => {
  assert.ok(studio.includes('function groupTranscriptSegments(segments, wordsPerCue, scriptMode)'));
  assert.ok(studio.includes('const cap = Math.max(1, Math.min(4, Number(wordsPerCue) || 3))'));
  assert.ok(studio.includes('startMs, endMs'));
  assert.ok(studio.includes('const pauseMs = words[next].startMs - words[next - 1].endMs'));
  assert.ok(studio.includes("timingSource: measured ? 'asr_word' : 'segment_only'"));
  assert.ok(studio.includes("timing_source: 'unmatched'"));
});

test('Template reflow preserves selected Tenglish script while retaining original word timestamps', () => {
  assert.ok(studio.includes('function splitCaptionToWordCues(caption, wordsPerCue = state.wordsPerCue || 3, stylePatch = null, scriptMode = state.lang)'));
  assert.ok(studio.includes("scriptMode === 'tenglish' && window.transliterationEngine"));
  assert.ok(studio.includes('const scriptMode = proj.scriptFormat || state.lang || \'en\''));
  assert.ok(studio.includes('splitCaptionToWordCues(caption, targetWords, stylePatch, scriptMode)'));
  assert.ok(studio.includes('_origText: caption._origText || caption.text'));
});

test('Applying a template adapts every cue to the words shown by the template preview', () => {
  assert.ok(studio.includes('function templatePreviewWordCount(card)'));
  assert.ok(studio.includes('function applyTemplateAcrossProject(card)'));
  assert.ok(studio.includes('const targetWords = templatePreviewWordCount(card)'));
  assert.ok(studio.includes('proj.captions = rebuilt.sort'));
  assert.ok(studio.includes('words per cue'));
});

test('Error handler does not attempt to write to a destroyed client response', () => {
  let wrote = false;
  const response = {
    destroyed: true,
    headersSent: false,
    writableEnded: false,
    writeHead() { wrote = true; },
    end() { wrote = true; }
  };
  sendJsonError(response, new Error('Client disconnected.'), {
    logger: { warn() {}, error() {} }
  });
  assert.equal(wrote, false);
});

test('Backend transcription propagates client disconnect cancellation through FFmpeg and ASR', () => {
  assert.ok(backendApp.includes('const transcriptionAbortController = new AbortController()'));
  assert.ok(backendApp.includes("req.once('aborted', abortTranscriptionOnDisconnect)"));
  assert.ok(backendApp.includes("res.once('close', abortTranscriptionOnDisconnect)"));
  assert.ok(backendApp.includes('signal: transcriptionAbortController.signal'));
  assert.ok(backendApp.includes('extractAudio(buf, { signal: transcriptionAbortController.signal })'));
  assert.ok(backendApp.includes('deps.mediaTools.extractAudio({ buffer: buf }, { signal: transcriptionAbortController.signal })'));
});

test('Auto Captions has an abortable request and an honest animated estimated-percent display', () => {
  assert.ok(studio.includes('id="autoCaptionProgressWrap"'));
  assert.ok(studio.includes('id="autoCaptionProgressBar"'));
  assert.ok(studio.includes('id="btnCancelAutoCaptions"'));
  assert.ok(studio.includes('new AbortController()'));
  assert.ok(studio.includes('signal: controller.signal'));
  assert.ok(studio.includes('estimated progress'));
  assert.ok(studio.includes('activeCaptionAbortController?.abort()'));
});

test('Exact template scale handle changes templateScale, not only ordinary fontSize', () => {
  assert.ok(studio.includes('const isExactTemplate = Boolean(window.GanaExactTemplateLibrary?.has?.(c))'));
  assert.ok(studio.includes('c.templateScale = Math.max(35, Math.min(200'));
  assert.ok(studio.includes("badge.textContent = c.templateScale + '%'"));
});

test('Creator font and animation tools support search/upload and server-checked paid-plan eligibility', () => {
  assert.ok(studio.includes('id="fontSearchInput"'));
  assert.ok(studio.includes('id="creatorFontFileInput"'));
  assert.ok(studio.includes('id="creatorAnimationFileInput"'));
  assert.ok(studio.includes('async function requireCreatorPlan()'));
  assert.ok(studio.includes('/api/billing/usage'));
  assert.ok(studio.includes("'pro_creator'"));
  assert.ok(studio.includes("'studio'"));
  assert.ok(studio.includes('Uploaded fonts stay in this browser profile.'));
  assert.ok(studio.includes('Uploaded animation presets stay in this browser profile.'));
  assert.ok(studio.includes('window.GanaCreatorAssets.saveUploadedFont'));
  assert.ok(studio.includes('window.GanaCreatorAssets.saveUploadedAnimation'));
  assert.ok(creatorAssets.includes('function validateAnimation(input)'));
  assert.ok(creatorAssets.includes('/\\.(ttf|otf|woff2?)$/i'));
});

test('Uploaded Creator keyframes are rendered by the export canvas renderer', () => {
  assert.ok(studio.includes('const customAnimation = c.customAnimationData'));
  assert.ok(studio.includes("c.animOut === 'custom' && remaining <= customDuration"));
  assert.ok(studio.includes('const progress = customMode'));
  assert.ok(studio.includes('translate3d'));
  assert.ok(studio.includes('rotateMatch'));
  assert.ok(studio.includes('blurMatch'));
});

test('Exact-template selection bounds follow the templateScale value', () => {
  assert.ok(studio.includes('const exactTemplateScale = window.GanaExactTemplateLibrary?.has?.(sel)'));
  assert.ok(studio.includes('scaleFactor * exactTemplateScale'));
});

test('Animation cards preview the phrase Gana Studio instead of showing duration badges', () => {
  assert.ok(studio.includes('animation-preview-text'));
  assert.ok(studio.includes('Gana Studio'));
  assert.equal(studio.includes('escapeHtml(item.badge)'), false);
});

test('Export includes five quality presets, approximate size, and cancellation without partial download', () => {
  for (const quality of ['360p', '480p', '720p', '1080p', '4k']) {
    assert.ok(studio.includes(`value="${quality}"`), `missing ${quality} export option`);
  }
  assert.ok(studio.includes('function updateExportSizeEstimate()'));
  assert.ok(studio.includes('videoBitsPerSecond: qualityPreset.bitrate'));
  assert.ok(studio.includes('function cancelActiveExport()'));
  assert.ok(studio.includes('id="btnCancelExport"'));
  assert.ok(studio.includes('if (activeExportCancelRequested)'));
  assert.ok(studio.includes('activeExportRecorder.stream?.getTracks?.().forEach(track => track.stop())'));
  assert.ok(studio.includes('recorder.stream.getTracks().forEach(track => track.stop())'));
  assert.ok(studio.includes('vid.muted = state.muted'));
  assert.ok(studio.includes('Export cancelled. No partial file was downloaded.'));
});

test('Original and custom canvas sizes are supported by preview and export dimension resolution', () => {
  assert.ok(studio.includes('<option value="original">Original</option>'));
  assert.ok(studio.includes('<option value="custom">Custom</option>'));
  assert.ok(studio.includes('id="customCanvasWidth"'));
  assert.ok(studio.includes('id="customCanvasHeight"'));
  assert.ok(studio.includes("state.aspect === 'original'"));
  assert.ok(studio.includes("state.aspect === 'custom'"));
  assert.ok(studio.includes('proj.originalWidth'));
  assert.ok(studio.includes('proj.canvasWidth'));
});

test('Project manifests preserve named timeline layers and original/custom canvas dimensions', () => {
  const manifest = buildFullManifest({
    id: 'layer-project',
    name: 'Layer project',
    aspect: 'custom',
    originalWidth: 1920,
    originalHeight: 1080,
    canvasWidth: 1440,
    canvasHeight: 2560,
    timelineTracks: [{ id: 'text-1', name: 'Text 1', kind: 'text' }],
    captions: [{ id: 'cue-1', trackId: 'text-1', start: 0, end: 1, text: 'Gana Studio' }]
  });
  assert.equal(manifest.timelineTracks[0].name, 'Text 1');
  assert.equal(manifest.originalWidth, 1920);
  assert.equal(manifest.originalHeight, 1080);
  assert.equal(manifest.canvasWidth, 1440);
  assert.equal(manifest.canvasHeight, 2560);
  const restored = applyManifestToProject(manifest);
  assert.equal(restored.timelineTracks[0].id, 'text-1');
  assert.equal(restored.canvasWidth, 1440);
  assert.equal(restored.canvasHeight, 2560);
});

test('Keyboard shortcuts cover undo, redo, delete, and timeline zoom', () => {
  assert.ok(studio.includes('function undoCaptionEdit()'));
  assert.ok(studio.includes('function redoCaptionEdit()'));
  assert.ok(studio.includes('function deleteSelectedCaption()'));
  assert.ok(studio.includes('e.ctrlKey || e.metaKey'));
  assert.ok(studio.includes('if (e.shiftKey) redoCaptionEdit()'));
  assert.ok(studio.includes("e.key === 'Delete' || e.key === 'Backspace'"));
  assert.ok(studio.includes('state.pxPerSec = Math.min(220'));
});

test('Public Studio does not render storage-provider controls; legal terms still disclose BYOS', () => {
  assert.equal(studio.includes('id="btnSaveDriveSync"'), false);
  assert.equal(studio.includes('id="btnRefreshDriveProjects"'), false);
  assert.equal(studio.includes('id="driveSyncStatusBadge"'), false);
  assert.equal(studio.includes('Sync from Drive'), false);
  assert.equal(studio.includes('Google Drive'), false);
  assert.equal(studio.includes('>Drive</span>'), false);
  assert.ok(cloudUi.includes('Gana Captions Studio'));
  assert.doesNotMatch(cloudUi, /Google Drive|Gana Cloud|Drive sync|drive\\.file|BYOS|Bring Your Own Storage/i);
});

test('Admin page removes the hard-coded owner email and server protects all admin APIs', () => {
  assert.equal(admin.includes('ganacaptionsstudio@gmail.com'), false);
  assert.ok(admin.includes('verified administrator session is required'));
  assert.ok(admin.includes('noindex,nofollow,noarchive'));
  assert.ok(backendApp.includes("if (pathname.startsWith('/api/admin/')) {"));
  assert.ok(backendApp.includes('requireOwnerAdmin(req);'));
  assert.ok(backendApp.includes("if (pathname.startsWith('/api/admin/google-drive/')) {"));
  assert.ok(backendApp.includes('requireVerifiedOwnerOnly(req);'));
  assert.ok(authz.includes('function requireOwnerAdmin(req)'));
  assert.ok(authz.includes('isVerifiedOwnerAdmin(user)'));
});


test('Word corrections do not fabricate replacement word boundaries', () => {
  const start = studio.indexOf('function syncCueWordsPreserveTiming(cue, newText)');
  const end = studio.indexOf('// ==================== EXPORT QUALITY INSPECTOR', start);
  const helper = studio.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(helper, /startMs: null, endMs: null, start: null, end: null/);
  assert.match(helper, /timing_source: 'unmatched'/);
  assert.doesNotMatch(helper, /total \* \(i \+ 1\) \/ tokens\.length/);
});

test('Studio V2 loads the timing engine and word inspector through a narrow editor bridge', () => {
  assert.ok(studio.includes('js/caption-accuracy-engine.js'));
  assert.ok(studio.includes('js/caption-accuracy-ui.js'));
  assert.ok(studio.includes('window.GanaCaptionStudioBridge = Object.freeze'));
  assert.ok(studio.includes('function alignExistingScript(rawScript)') === false, 'alignment UI is isolated in its own module');
});


test('Caption word-record fallback never coerces null timestamps into zero milliseconds', () => {
  const start = studio.indexOf('function captionWordRecords(caption)');
  const end = studio.indexOf('function splitCaptionToWordCues(', start);
  const helper = studio.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(helper, /word\.start !== null && word\.start !== undefined && word\.start !== ''/);
  assert.match(helper, /word\.end !== null && word\.end !== undefined && word\.end !== ''/);
  assert.match(helper, /startMs: null, endMs: null/);
});
