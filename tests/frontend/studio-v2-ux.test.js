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


test('Studio WebCodecs AudioBuffer decoding is limited to known bounded local Blobs', () => {
  const decodeStart = studio.indexOf('const sourceBlobSize = proj.videoBlob');
  const decodeEnd = studio.indexOf('if (vid.src) {\n          try {\n            const AudioContextClass', decodeStart);
  const decodeSection = decodeStart >= 0 && decodeEnd > decodeStart ? studio.slice(decodeStart, decodeEnd) : '';
  assert.ok(decodeSection, 'AudioBuffer source-decode contract must be present');
  assert.match(decodeSection, /sourceBlobSize > 0/);
  assert.match(decodeSection, /sourceBlobSize <= MAX_WEBCODECS_AUDIO_DECODE_BYTES/);
  assert.match(decodeSection, /sourceDurEst <= MAX_WEBCODECS_AUDIO_DECODE_SEC/);
  assert.ok(decodeSection.includes('rawBytes = await proj.videoBlob.arrayBuffer()'));
  assert.ok(!decodeSection.includes('fetch(vid.src)'), 'unknown-size remote media must not be fetched fully into memory before checking the cap');
  assert.match(decodeSection, /using streaming audio fallback/);
});

test('Studio uses the advanced HSV text colour picker with HEX, RGB and export-matched opacity', () => {
  const renderer = studio.match(/function buildCaptionStyleString\(c, replayAnim\)[\s\S]*?\n      let previewMaskLoadPromise/)?.[0] || '';
  assert.match(studio, /<script src="js\/advanced-color-picker\.js"><\/script>/);
  assert.match(studio, /id="ganaHueWheel"[^>]*role="slider"/);
  assert.match(studio, /id="ganaSaturationSquare"[^>]*role="slider"/);
  assert.match(studio, /id="ganaHueSlider"[^>]*type="range"/);
  assert.match(studio, /id="ganaColorHex"[^>]*type="text"/);
  assert.match(studio, /id="ganaColorRgb"/);
  assert.match(studio, /id="ganaColorAlpha"[^>]*type="range"/);
  assert.match(studio, /id="customColorPicker" type="color"[^>]*class="hidden"/);
  assert.match(studio, /onStart: \(\) => pushUndo\(\)/);
  assert.match(renderer, /hexToRgba\(c\.color \|\| '#FFFFFF', colorAlpha\)/);
  assert.match(studio, /ctx\.globalAlpha \*= textColorAlpha/);
  assert.match(studio, /ganaHueWheel/);
});

test('Studio inspector dock supports persisted left/right docking and keyboard or pointer resizing without changing the mobile sheet', () => {
  assert.match(studio, /id="inspectorResizeHandle"/);
  assert.match(studio, /id="btnToggleInspectorDock"/);
  assert.match(studio, /gana-inspector-dock-left #editorBody/);
  assert.match(studio, /grid-template-columns: var\(--gana-inspector-width, 375px\) minmax\(0, 1fr\)/);
  assert.match(studio, /gana:studio:inspector-layout:v1/);
  assert.match(studio, /inspectorResizeHandle\?\.addEventListener\('pointerdown'/);
  assert.match(studio, /inspectorResizeHandle\?\.addEventListener\('keydown'/);
  assert.match(studio, /ArrowLeft.*ArrowRight/);
  assert.match(studio, /#inspectorDock\.sheet-open \{ transform: translateY\(0%\); \}/);
  assert.match(studio, /#btnToggleInspectorDock \{ display: none !important; \}/);
});

test('F toggles Studio V2 fullscreen, Escape exits, and typing or modified shortcuts are ignored', () => {
  assert.ok(studio.includes('function setStudioFullscreen(enabled)'));
  assert.ok(studio.includes('function toggleStudioFullscreen()'));
  assert.ok(studio.includes("document.getElementById('btnFullscreen').addEventListener('click', toggleStudioFullscreen)"));
  assert.ok(studio.includes("if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f')"));
  assert.match(studio, /e\.preventDefault\(\);\r?\n\s*toggleStudioFullscreen\(\);/);
  assert.ok(studio.includes('if (editingText) return;'));
  assert.ok(studio.includes('setStudioFullscreen(false);'));
});

test('Timeline supports smooth multi-track editing without destructive track-delete controls', () => {
  assert.ok(studio.includes('#timelineScroll {'));
  assert.ok(studio.includes('overflow: auto !important'));
  assert.ok(studio.includes('touch-action: pan-x pan-y'));
  assert.ok(studio.includes('#timelineCanvas {'));
  assert.ok(studio.includes('height: auto !important'));
  assert.ok(studio.includes('id="timelineExtraTracks"'));
  assert.ok(studio.includes('id="btnAddTimelineLayer"'));
  assert.ok(studio.includes('function createTimelineTextLayer()'));
  assert.ok(studio.includes('data-extra-track'));
  assert.ok(studio.includes('proj.timelineTracks.push(track)'));
  assert.ok(studio.includes('function bindTimelineClipDrag(c, clip)'));
  assert.ok(studio.includes('function findDropTrack') === false);
  assert.ok(studio.includes('const findDropTrack = (ev)'));
  assert.ok(studio.includes('if (targetTrackId) c.trackId = targetTrackId'));
  assert.equal(studio.includes('data-remove-track'), false);
  assert.equal(studio.includes('id="btnMobAddText"'), false);
  assert.equal(studio.includes('id="btnMobSplit"'), false);
  assert.equal(studio.includes('id="btnSplitSelectedTop"'), false);
});

test('Text clips can be moved between lanes and canvas text drag persists', () => {
  assert.ok(studio.includes('clip.setPointerCapture(pointerId)'));
  assert.ok(studio.includes("const extraRows = document.querySelectorAll('#timelineExtraTracks .timeline-extra-row')"));
  assert.ok(studio.includes('const autoScrollTick = () =>'));
  assert.ok(studio.includes("if (mainRect && ev.clientY >= mainRect.top && ev.clientY <= mainRect.bottom"));
  assert.ok(studio.includes('state.selectedId = c.id'));
  assert.ok(studio.includes('const origY = Number.isFinite(Number(c.y)) ? Number(c.y) : 50'));
  assert.ok(studio.includes('bbox.setPointerCapture(pointerId)'));
  assert.ok(studio.includes('state.undoStack.push(beforeSnapshot)'));
  assert.ok(studio.includes('saveStorage();'));
});

test('Timeline has one compact timecode, a draggable playhead, and dark neutral editor chrome', () => {
  assert.ok(studio.includes('id="timecodeDisplay"'));
  assert.equal(studio.includes('id="timelineTimecode"'), false);
  assert.ok(studio.includes('id="playheadGrabber"'));
  assert.ok(studio.includes('function getTimelineOrigin()'));
  assert.ok(studio.includes('#editorView #playheadLine { left: 50% !important;'));
  assert.ok(studio.includes('const startClientX = event.clientX'));
  assert.ok(studio.includes('const startTime = Math.max(0, (startClientX - rect.left + startScrollLeft - getTimelineOrigin())'));
  assert.ok(studio.includes('const deltaSec = (ev.clientX - startClientX)'));
  assert.equal(studio.includes("playhead.style.transform = 'translate3d('"), false);
  assert.ok(studio.includes('#editorView { background: #171717'));
  assert.ok(studio.includes('.timeline-track-gutter svg'));
  assert.ok(studio.includes('.timeline-extra-icon'));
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
  assert.ok(studio.includes('const cueStart = timedGroup ? Number(part[0].start.toFixed(3)) : null;'));
  assert.ok(studio.includes('startMs: timedGroup ? Math.round(cueStart * 1000) : null'));
  assert.ok(studio.includes('part[part.length - 1].end'));
  assert.ok(studio.includes("timing_source === 'asr_word'"));
});

test('Opening projects preserves the selected script format and migrates template presentation only', () => {
  assert.ok(studio.includes('const scriptMode = proj.scriptFormat || proj.scriptMode || \'en\''));
  assert.ok(studio.includes("state.lang = ['te','tenglish','en'].includes(scriptMode) ? scriptMode : 'en'"));
  assert.ok(studio.includes('window.GanaFiveTemplates?.migrateProject?.(proj)'));
  assert.ok(studio.includes('function applyTemplateToCaption(caption, card)'));
  assert.ok(studio.includes('caption.words = before.words'));
  assert.ok(studio.includes('caption.startMs = before.startMs'));
});

test('Applying a template changes visual styling without rebuilding transcript cues', () => {
  assert.ok(studio.includes('function applyTemplateToCaption(caption, card)'));
  assert.ok(studio.includes('window.GanaFiveTemplates.applyToCaption(caption, card.id)'));
  assert.ok(studio.includes('function applyTemplateAcrossProject(card)'));
  assert.ok(studio.includes('if (before.startMs !== undefined) caption.startMs = before.startMs'));
  assert.ok(studio.includes('if (before.endMs !== undefined) caption.endMs = before.endMs'));
  assert.doesNotMatch(studio, /function templatePreviewWordCount\(card\)/);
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

test('Auto Captions has an abortable request and honest animated stage progress', () => {
  assert.ok(studio.includes('id="autoCaptionProgressWrap"'));
  assert.ok(studio.includes('id="autoCaptionProgressBar"'));
  assert.ok(studio.includes('id="btnCancelAutoCaptions"'));
  assert.ok(studio.includes('new AbortController()'));
  assert.ok(studio.includes('signal: controller.signal'));
  assert.ok(studio.includes('Transcription is running') && studio.includes('auto-caption-indeterminate'));
  assert.ok(studio.includes('activeCaptionAbortController?.abort()'));
});

test('Exact template scale handle changes templateScale, not only ordinary fontSize', () => {
  assert.ok(studio.includes('const isExactTemplate = Boolean(getCanonicalTemplateConfigForCue(c))'));
  assert.ok(studio.includes('c.templateScale = Math.max(35, Math.min(200'));
  assert.ok(studio.includes("badge.textContent = c.templateScale + '%'"));
});

test('Creator font uploads stay gated while animation uses presets without a customer file-upload control', () => {
  assert.ok(studio.includes('id="fontSearchInput"'));
  assert.ok(studio.includes('id="btnUploadCreatorFont"'));
  assert.ok(studio.includes('id="creatorFontFileInput"'));
  assert.ok(studio.includes('async function requireCreatorPlan()'));
  assert.ok(studio.includes('/api/billing/usage'));
  assert.ok(studio.includes("'pro_creator'"));
  assert.ok(studio.includes("'studio'"));
  assert.ok(studio.includes('Uploaded fonts stay in this browser profile.'));
  assert.ok(studio.includes('window.GanaCreatorAssets.saveUploadedFont'));

  assert.ok(studio.includes('id="animCatBar"'));
  assert.ok(studio.includes('id="animCardGrid"'));
  assert.ok(studio.includes('state.customAnimations = restored.animations || []'));
  assert.ok(studio.includes('function renderAnimationCards()'));
  assert.ok(studio.includes('Saved personal presets remain available here.'));
  assert.doesNotMatch(studio, /creatorAnimationFileInput|btnUploadCreatorAnimation|saveUploadedAnimation|Uploaded animation presets/);

  assert.ok(creatorAssets.includes('function validateAnimation(input)'));
  assert.ok(creatorAssets.includes('async function saveAnimationPreset(input)'));
  assert.ok(creatorAssets.includes('function registerAnimation(animation)'));
  assert.doesNotMatch(creatorAssets, /saveUploadedAnimation/);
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
  assert.ok(studio.includes('const exactTemplateScale = getCanonicalTemplateConfigForCue(selected)'));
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
  assert.ok(studio.includes('videoBitsPerSecond: exportBitrate'));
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
  assert.ok(studio.includes('setTimelineZoom(state.pxPerSec + 10)'));
  assert.ok(studio.includes('setTimelineZoom(state.pxPerSec - 10)'));
  assert.ok(studio.includes('state.pxPerSec = Math.max(8, Math.min(320'));
});

test('Timeline clip editing is frame-throttled, supports edge auto-scroll and preserves undo state', () => {
  assert.ok(studio.includes('requestAnimationFrame(paintDragFrame)'));
  assert.ok(studio.includes('const beforeSnapshot = JSON.stringify(getCaptions())'));
  assert.ok(studio.includes('state.undoStack.push(beforeSnapshot)'));
  assert.ok(studio.includes("window.addEventListener('pointercancel', finish)"));
  assert.ok(studio.includes('scroller.scrollLeft += 14'));
  assert.ok(studio.includes('scroller.scrollTop += 16'));
  assert.ok(studio.includes('data-trim="left"'));
  assert.ok(studio.includes('data-trim="right"'));
});

test('Timeline supports fit-to-view, cursor-anchored zoom and a resizable panel', () => {
  assert.ok(studio.includes('function fitTimelineToView()'));
  assert.ok(studio.includes('function setTimelineZoom(nextPixelsPerSecond, anchorClientX)'));
  assert.ok(studio.includes('id="btnTimelineFit"'));
  assert.ok(studio.includes('id="timelineResizeHandle"'));
  assert.ok(studio.includes('gana:studio:timeline-height:v1'));
});

test('Timeline displays one current/total timecode above an adaptive ruler with a fixed zero origin', () => {
  assert.ok(studio.includes('id="timecodeDisplay"'));
  assert.equal(studio.includes('id="timelineTimecode"'), false);
  assert.ok(studio.includes("const timecode = current + ' / ' + total"));
  assert.ok(studio.includes('targetTickSpacing = 112 / Math.max(8, state.pxPerSec)'));
  assert.ok(studio.includes('fmtMmSs(tickTime)'));
  assert.ok(studio.includes('id="timelineStartLine"'));
});

test('Timeline behaves like a mobile editing timeline with fixed track gutter, free scroll and playback follow', () => {
  assert.ok(studio.includes('touch-action: pan-x pan-y'));
  assert.ok(studio.includes('overflow: auto !important'));
  assert.ok(studio.includes('let timelinePinchDistance = 0'));
  assert.ok(studio.includes('setTimelineZoom(state.pxPerSec * (nextDistance / timelinePinchDistance), midpoint)'));
  assert.ok(studio.includes('if (scroller && (state.playing || state.timelineFollowPlayhead))'));
  assert.ok(studio.includes('targetScrollLeft = Math.max(0, timelineOrigin + state.currentTime * state.pxPerSec - timelineOrigin)'));
  assert.ok(studio.includes('left-[88px]'));
  assert.ok(studio.includes('timelineOrigin + Math.round(tickTime * state.pxPerSec)'));
  assert.ok(studio.includes('const deltaSec = (ev.clientX - startClientX) / Math.max(8, state.pxPerSec)'));
  assert.ok(studio.includes('<span>AUDIO</span>'));
  assert.equal(studio.includes('>A1</div>'), false);
  assert.ok(studio.includes('<span>TEXT</span>'));
  assert.ok(studio.includes('id="trackCaptions"'));
  assert.equal(studio.includes('id="trackBehind"'), false);
  assert.equal(studio.includes('id="trackFront"'), false);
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


test('Studio V2 loads the authenticated API client before the auth manager', () => {
  const configScript = studio.indexOf('<script src="js/config.js"></script>');
  const apiClientScript = studio.indexOf('<script src="js/api-client.js"></script>');
  const authScript = studio.indexOf('<script src="js/auth.js"></script>');
  assert.ok(configScript >= 0, 'runtime config must load');
  assert.ok(apiClientScript > configScript, 'API client must load after runtime config');
  assert.ok(authScript > apiClientScript, 'auth manager must load after API client so it can attach token callbacks');
  const apiClient = fs.readFileSync(path.join(root, 'js', 'api-client.js'), 'utf8');
  assert.ok(apiClient.includes('globalScope.ganaApiClient = new GanaApiClient()'), 'API client script must initialize the global client used by Studio V2');
});

test('Task 1-2: Add caption buttons do not pass MouseEvent as trackId and deleteSelectedCaption has no duplicate', () => {
  assert.ok(studio.includes("addEventListener('click', () => addNewCaptionAtPlayhead())"));
  assert.equal(studio.includes("addEventListener('click', addNewCaptionAtPlayhead)"), false);
  assert.ok(studio.includes("typeof trackId === 'string' && trackId.trim() ? trackId.trim() : undefined"));
  const deleteDefs = studio.match(/function deleteSelectedCaption\s*\(/g) || [];
  assert.equal(deleteDefs.length, 1, 'Expected exactly one deleteSelectedCaption() definition');
});

test('Task 3-5: Fullscreen hides header & exits on Escape, project menu dismisses cleanly, and title rename syncs', () => {
  assert.ok(studio.includes('body.stage-fullscreen #editorView > header,'));
  assert.ok(studio.includes("document.body.classList.contains('stage-fullscreen')"));
  assert.ok(studio.includes('function setStudioFullscreen(enabled)'));
  assert.ok(studio.includes('setStudioFullscreen(false);'));
  assert.equal(studio.includes('data-archive-proj'), false);
  assert.ok(studio.includes("!e.target.closest('[data-menu-btn]') && !e.target.closest('[data-menu-dropdown]')"));
  const titleIdx = studio.indexOf("document.getElementById('editorProjectTitle').addEventListener('change'");
  const titleBlock = studio.slice(titleIdx, titleIdx + 750);
  assert.ok(titleBlock.includes('window.ganaStudioDriveSync.renameProject(p, p.name)'));
});

test('Task 6: GanaAnimationEngine.evaluateFrame receives numeric itemIndex and never produces NaN', () => {
  assert.equal(studio.includes('evaluateFrame(renderCue.animIn, progress, animObj.props)'), false);
  assert.equal(studio.includes('evaluateFrame(a.id, p, a.props)'), false);
  assert.equal(studio.includes('evaluateFrame(c.animIn, p, animObj.props)'), false);
  const animEngine = require('../../js/animation-engine.js');
  for (const anim of animEngine.animations) {
    const frame = animEngine.evaluateFrame(anim.id, 0.5, 0);
    assert.ok(Number.isFinite(frame.opacity), `${anim.id} opacity must be finite`);
    assert.ok(Number.isFinite(frame.tx) && Number.isFinite(frame.ty), `${anim.id} translate must be finite`);
    assert.ok(Number.isFinite(frame.scale), `${anim.id} scale must be finite`);
  }
});

test('Task 7: Canonical template style, font, color, and animation overrides unlock cleanly', () => {
  assert.ok(studio.includes('caption.canonicalStyleOverridden = true;'));
  assert.ok(studio.includes('delete caption.canonicalStyleOverridden;'));
  assert.ok(studio.includes('if (!cue || cue.canonicalStyleOverridden === true) return null;'));
  assert.ok(studio.includes("if (cue.customAnimationData || (cue.animIn && cue.animIn !== 'none') || (cue.animLoop && cue.animLoop !== 'none')) return null;"));
  const styleTextIdx = studio.indexOf("document.getElementById('styleTextInput').addEventListener('input'");
  const styleTextBlock = studio.slice(styleTextIdx, styleTextIdx + 260);
  assert.equal(styleTextBlock.includes('unlockSelectedCaptionStyle'), false);
});

test('Task 8-9: Clean MP4/WebM export modal, source-aware dims, FPS/profiles, Rough Cut, and loading overlay', () => {
  const modalHtml = studio.slice(studio.indexOf('id="modalExport"'), studio.indexOf('id="studioLoadingOverlay"'));
  assert.equal(modalHtml.includes('(.WebM)'), false);
  assert.equal(modalHtml.includes('btnExportSRT'), false);
  assert.equal(modalHtml.includes('btnExportAss'), false);
  assert.equal(modalHtml.includes('btnExportPremiereXml'), false);
  assert.equal(modalHtml.includes('btnExportAeJsx'), false);
  assert.ok(modalHtml.includes('id="exportQualityRange"'));
  assert.ok(modalHtml.includes('id="exportFpsRange"'));
  assert.ok(modalHtml.includes('id="exportQualitySelect" class="hidden"'));
  assert.ok(modalHtml.includes('id="exportFpsSelect" class="hidden"'));
  assert.ok(modalHtml.includes('id="btnExportVideo"'));
  for (const fps of ['24', '25', '30', '50', '60']) {
    assert.ok(modalHtml.includes(`value="${fps}"`), `Missing FPS option ${fps}`);
  }
  for (const quality of ['480p', '720p', '1080p', '2k', '4k']) {
    assert.ok(modalHtml.includes(`value="${quality}"`), `Missing resolution ${quality}`);
  }
  assert.equal(modalHtml.includes('Export quality</label>'), false);
  assert.equal(modalHtml.includes('Render Mode'), false);
  assert.equal(modalHtml.includes('Estimated output size:'), false);
  assert.ok(studio.includes('function syncExportRangeControls()'));
  for (const profile of ['recommended', 'higher', 'maximum']) {
    assert.ok(modalHtml.includes(`value="${profile}"`), `Missing quality profile ${profile}`);
  }
  assert.ok(studio.includes('function resolveSourceAwareExportDimensions(qualityKey)'));
  assert.ok(studio.includes('function updateExportButtonLabel()'));
  assert.equal(studio.includes("buttonLabel: `Export Video (.${container.toUpperCase()})`"), false);
  assert.equal(studio.includes('Use .SRT export instead'), false);
  assert.ok(studio.includes('MP4 export is not supported in this browser. Please use a browser with WebCodecs H.264 or MP4 MediaRecorder support.'));
  assert.ok(studio.includes("Saved on this device (sign in to sync online)"));
  assert.ok(modalHtml.includes('<option value="original">Original</option>'));
  assert.ok(studio.includes('clips: Array.isArray(proj?.clips) ? proj.clips : undefined'));
  assert.ok(studio.includes('resolveExportFps({ sourceFps, requestedFps: fpsVal })'));
  assert.ok(studio.includes('body.stage-fullscreen #stageAndTimeline'));
  assert.ok(studio.includes('height: 100vh !important;'));
  assert.ok(studio.includes('Export Video (.MP4)'));
  assert.ok(studio.includes('MP4 Export Unavailable in This Browser'));
  assert.ok(studio.includes('/legacy-studio?workspace=rough-cut#editor'));
  assert.ok(studio.includes('id="studioLoadingOverlay"'));
  assert.ok(studio.includes('assets/gana-loading.gif'));
  assert.ok(studio.includes('function setStudioLoadingOverlay(visible'));
  assert.ok(studio.includes("this.src='assets/gana-logo.png'"));
});


test('Animation picker searches the complete animation library without file uploads', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const studio = fs.readFileSync(path.join(__dirname, '../../studio-v2.html'), 'utf8');
  const renderer = studio.match(/function renderAnimationCards\(\)[\s\S]*?\/\/ ==================== SELECTION & PLAYBACK/ )?.[0] || '';
  assert.match(studio, /id="animationSearch" type="search"/);
  assert.match(studio, /addEventListener\('input', renderAnimationCards\)/);
  assert.match(renderer, /getByCategory\(searchQuery \? 'all' : state\.activeAnimCat\)/);
  assert.match(renderer, /visibleItems = searchQuery[\s\S]*\.filter\(item => String\(item\.name/);
  assert.match(renderer, /No animations match that search/);
  assert.doesNotMatch(studio, /creatorAnimationFileInput|btnUploadCreatorAnimation|saveUploadedAnimation/);
});


test('Studio home restores one New Editing action, places AI Rough Cut before Projects and supports project search', () => {
  assert.ok(studio.includes('id="btnNewEditing"'));
  assert.ok(studio.includes('<span class="text-base font-bold text-slate-900">New editing</span>'));
  assert.ok(studio.includes('id="homeRoughCutToolSection"'));
  assert.ok(studio.includes('id="homeRoughCutToolTitle"'));
  assert.ok(studio.indexOf('id="homeRoughCutToolSection"') < studio.indexOf('id="homeRecentTitle"'));
  assert.ok(studio.includes('id="homeProjectSearchInput"'));
  assert.ok(studio.includes('id="btnToggleProjectSearch"'));
  assert.ok(studio.includes("const searchQuery = String(document.getElementById('homeProjectSearchInput')"));
  assert.ok(studio.includes('No matching projects'));
  assert.equal(studio.includes('id="homeToolCaptions"'), false);
  assert.equal(studio.includes('id="homePopularToolsTitle"'), false);
  assert.equal(studio.includes('>Auto Captions</'), false);
});

test('Account menu provides profile, project, plan/usage and account controls', () => {
  for (const marker of [
    'id="btnHomeAccountMenu" aria-haspopup="menu"',
    'id="homeAccountMenu" role="menu"',
    'data-home-menu-action="profile"',
    'data-home-menu-action="projects"',
    'data-home-menu-action="usage"',
    'data-home-menu-action="sign-out"',
    'id="homeProfileModal"',
    'id="homeProfileNameInput"',
    'window.ganaAuth.updateProfile({ displayName: nextName })',
    'id="homeAccountMenuPlan"',
    'planBadge.textContent = planName',
    'async function showHomeUsageModal()',
    '/api/billing/usage',
    'Fetched live from your signed-in Gana account',
    'href="template-library.html"',
    'href="/legacy-studio?workspace=nle-bridge#editor"'
  ]) assert.ok(studio.includes(marker), 'Missing account/profile contract: ' + marker);
});

test('Studio project actions, colour picker and profile dialogs dismiss cleanly', () => {
  assert.ok(studio.includes('id="homeGetStartedTitle"'));
  assert.ok(studio.includes('id="btnNewEditing"'));
  assert.ok(studio.includes('id="homeRoughCutToolSection"'));
  assert.ok(studio.includes('id="homeRecentTitle"'));
  assert.equal((studio.match(/id="homeRoughCutToolSection"/g) || []).length, 1);
  assert.equal((studio.match(/>AI Rough Cut</g) || []).length, 1);
  assert.ok(studio.includes('data-menu-dropdown='));
  assert.ok(studio.includes("document.addEventListener('pointerdown', event =>"));
  assert.ok(studio.includes('id="btnOpenAdvancedColorPicker"'));
  assert.ok(studio.includes('aria-label="Open colour wheel"'));
  assert.ok(studio.includes('panel.contains(event.target) || openBtn?.contains(event.target)'));
  assert.ok(studio.includes("event.target.id === 'homeProfileModal'"));
  assert.ok(studio.includes('closeHomeProfileModal();'));
});

test('Timeline keeps a stationary centered playhead while the zero-time ruler and colored lanes move underneath', () => {
  for (const marker of [
    'function getTimelineOrigin()',
    'Math.round((scroller?.clientWidth || 700) / 2)',
    'id="timelineGridLines"',
    '#editorView #playheadLine { left: 50% !important;',
    'left-1/2 -translate-x-px',
    'state.timelineFollowPlayhead = true;',
    'position: sticky; left: 0; z-index: 18;',
    'position: sticky; left: 8px; z-index: 19;',
    'timelineOrigin + state.currentTime * state.pxPerSec - timelineOrigin',
    'Math.abs(scroller.scrollLeft - targetScrollLeft) > 0.25',
    'const startClientX = event.clientX',
    'const deltaSec = (ev.clientX - startClientX)'
  ]) assert.ok(studio.includes(marker), 'Missing smooth timeline contract: ' + marker);
  assert.equal(studio.includes("playhead.style.transform = 'translate3d('"), false);
});

test('The exact approved Gana loading GIF is used in editor transcription and export progress', () => {
  const legacy = fs.readFileSync(path.join(root, 'legacy-studio.html'), 'utf8');
  assert.ok(studio.includes('id="studioLoadingOverlay"'));
  assert.ok(studio.includes('id="autoCaptionProgressWrap"'));
  assert.ok(studio.includes('id="exportProgressWrap"'));
  assert.ok(studio.includes('assets/gana-loading.gif'));
  assert.ok(legacy.includes('id="rcTranscriptionProgressWrap"'));
  assert.ok(legacy.includes('assets/gana-loading.gif'));
  assert.ok(studio.includes('assets/gana-logo.png'));
});

test('Studio V2 project cards show real cloud states but no Local badge', () => {
  const renderer = studio.match(/function renderDraftsGrid\(\)[\s\S]*?\/\/ ==================== REAL VIDEO UPLOAD HANDLER/ )?.[0] || '';
  assert.match(renderer, /p\.syncStatus === 'synced'/);
  assert.match(renderer, /p\.syncStatus === 'failed'/);
  assert.match(renderer, /: '';[\s\S]*?\$\{syncBadge\}/);
  assert.doesNotMatch(renderer, />Local</);
});

test('Public landing uses the approved blue-and-white palette and avoids unverified ratings or user counts', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
  assert.match(html, /#2563EB/);
  assert.match(html, /Premium Captions &amp; AI Rough Cut/);
  assert.match(html, /Word-level caption editing/);
  assert.match(html, /16 caption templates/);
  assert.doesNotMatch(html, /20K\+ users/);
  assert.doesNotMatch(html, /4\.5/);
  assert.doesNotMatch(html, /★★★★★/);
});


test('Studio V2 inspector can dock left or right, resize accessibly, persist layout and preserve stage width', () => {
  assert.match(studio, /--gana-inspector-width/);
  assert.match(studio, /body\.gana-inspector-dock-left #stageAndTimeline/);
  assert.match(studio, /body\.gana-inspector-dock-left #inspectorDock/);
  assert.match(studio, /id="inspectorResizeHandle" role="separator" aria-orientation="vertical" tabindex="0"/);
  assert.match(studio, /aria-valuemin="300" aria-valuemax="560"/);
  assert.match(studio, /localStorage\.setItem\(inspectorLayoutKey/);
  assert.match(studio, /savedLayout\.side === 'left'/);
  assert.match(studio, /viewportWidth - 320/);
  assert.match(studio, /window\.addEventListener\('resize', \(\) => applyInspectorWidth\(requestedInspectorWidth\)\)/);
  assert.match(studio, /pointermove/);
  assert.match(studio, /event\.key === 'ArrowRight'/);
  assert.match(studio, /#inspectorResizeHandle,\s*#btnToggleInspectorDock \{ display: none !important; \}/);
});


test('Studio project actions, colour picker and profile dialogs dismiss cleanly', () => {
  assert.ok(studio.includes('id="homeGetStartedTitle"'));
  assert.ok(studio.includes('id="btnNewEditing"'));
  assert.ok(studio.includes('id="homeRoughCutToolSection"'));
  assert.ok(studio.includes('id="homeRecentTitle"'));
  assert.equal((studio.match(/id="homeRoughCutToolSection"/g) || []).length, 1);
  assert.equal((studio.match(/>AI Rough Cut</g) || []).length, 1);
  assert.ok(studio.includes('data-menu-dropdown='));
  assert.ok(studio.includes("document.addEventListener('pointerdown', event =>"));
  assert.ok(studio.includes('id="btnOpenAdvancedColorPicker"'));
  assert.ok(studio.includes('aria-label="Open colour wheel"'));
  assert.ok(studio.includes('panel.contains(event.target) || openBtn?.contains(event.target)'));
  assert.ok(studio.includes("event.target.id === 'homeProfileModal'"));
  assert.ok(studio.includes('closeHomeProfileModal();'));
});

test('Timeline keeps a stationary centered playhead while the zero-time ruler and colored lanes move underneath', () => {
  assert.ok(studio.includes('function getTimelineOrigin()'));
  assert.ok(studio.includes('Math.round((scroller?.clientWidth || 700) / 2)'));
  assert.ok(studio.includes('id="timelineGridLines"'));
  assert.ok(studio.includes('#editorView #playheadLine { left: 50% !important;'));
  assert.ok(studio.includes('left-1/2 -translate-x-px'));
  assert.ok(studio.includes('state.timelineFollowPlayhead = true;'));
  assert.ok(studio.includes('position: sticky; left: 0; z-index: 18;'));
  assert.ok(studio.includes('position: sticky; left: 8px; z-index: 19;'));
  assert.ok(studio.includes('timelineOrigin + state.currentTime * state.pxPerSec - timelineOrigin'));
  assert.ok(studio.includes('Math.abs(scroller.scrollLeft - targetScrollLeft) > 0.25'));
});

test('The exact approved Gana loading GIF is used in editor transcription and export progress', () => {
  const legacy = fs.readFileSync(path.join(root, 'legacy-studio.html'), 'utf8');
  assert.ok(studio.includes('id="studioLoadingOverlay"'));
  assert.match(studio, /id="studioLoadingOverlay"[\\s\\S]{0,400}assets\\/gana-loading\\.gif/);
  assert.match(studio, /id="autoCaptionProgressWrap"[\\s\\S]{0,500}assets\\/gana-loading\\.gif/);
  assert.match(studio, /id="exportProgressWrap"[\\s\\S]{0,500}assets\\/gana-loading\\.gif/);
  assert.match(legacy, /id="rcTranscriptionProgressWrap"[\\s\\S]{0,600}assets\\/gana-loading\\.gif/);
  assert.ok(studio.includes('assets/gana-logo.png'));
});

test('Rough Cut has one-click automatic analysis and no visible text styling tools', () => {
  const legacy = fs.readFileSync(path.join(root, 'legacy-studio.html'), 'utf8');
  assert.ok(legacy.includes('id="rcTranscribeAnalyzeBtn"'));
  assert.ok(legacy.includes('✦ Auto Rough Cut'));
  assert.ok(legacy.includes('data-rc-panel="visual_inspector">✨ Seamless Cuts'));
  assert.ok(legacy.includes('These fields are for analysis only.'));
  assert.ok(legacy.includes('id="rcApplyAlternateAllBtn" title="Apply alternating close and wide framing across the main video cuts"'));
});
