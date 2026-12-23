const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..', '..');
const studio = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
const admin = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
const backendApp = fs.readFileSync(path.join(root, 'backend', 'src', 'app.js'), 'utf8');
const authz = fs.readFileSync(path.join(root, 'backend', 'src', 'middleware', 'authorization.js'), 'utf8');
const creatorAssets = fs.readFileSync(path.join(root, 'js', 'creator-assets.js'), 'utf8');
const cloudUi = fs.readFileSync(path.join(root, 'js', 'cloud-ui.js'), 'utf8');

test('Studio V2 inline JavaScript parses without syntax errors', () => {
  const inlineScripts = [...studio.matchAll(/<script>([\\s\\S]*?)<\\/script>/gi)].map(match => match[1]);
  assert.ok(inlineScripts.length > 0, 'Studio inline script must be present');
  inlineScripts.forEach((script, index) => new vm.Script(script, { filename: `studio-v2-inline-${index}.js` }));
});

test('Timeline has vertically scrollable rows and a working add text layer control', () => {
  assert.match(studio, /#timelineScroll\\s*\\{[^}]*overflow-y:\\s*auto/);
  assert.match(studio, /#timelineCanvas\\s*\\{[^}]*height:\\s*auto\\s*!important/);
  assert.match(studio, /id="timelineExtraTracks"/);
  assert.match(studio, /id="btnAddTimelineLayer"/);
  assert.match(studio, /function createTimelineTextLayer\\(\\)/);
  assert.match(studio, /data-extra-track/);
  assert.match(studio, /timelineTracks\\.push\\(track\\)/);
});

test('Language and cue density are inside Caption tools, not the editor header', () => {
  const header = studio.slice(studio.indexOf('id="editorHeader"'), studio.indexOf('id="editorBody"'));
  const captionsPanel = studio.slice(studio.indexOf('id="tabCaptions"'), studio.indexOf('id="tabTemplates"'));
  assert.doesNotMatch(header, /data-lang=/);
  assert.match(captionsPanel, /id="captionScriptMode"/);
  assert.match(captionsPanel, /id="captionWordsPerCue"/);
});

test('Auto Captions preserves real word timestamps and groups one to four words per cue', () => {
  assert.match(studio, /function groupTranscriptSegments\\(segments, wordsPerCue, scriptMode\\)/);
  assert.match(studio, /const cap = Math\\.max\\(1, Math\\.min\\(4, Number\\(wordsPerCue\\)/);
  assert.match(studio, /start: Number\\(part\\[0\\]\\.start\\.toFixed\\(3\\)\\)/);
  assert.match(studio, /end: Number\\(Math\\.max\\(part\\[0\\]\\.start \\+ 0\\.04, part\\[part\\.length - 1\\]\\.end\\)/);
  assert.match(studio, /timingSource: part\\.every\\(w => w\\.timing_source === 'asr_word'\\)/);
});

test('Applying a template adapts every cue to the words shown by the template preview', () => {
  assert.match(studio, /function templatePreviewWordCount\\(card\\)/);
  assert.match(studio, /function applyTemplateAcrossProject\\(card\\)/);
  assert.match(studio, /const targetWords = templatePreviewWordCount\\(card\\)/);
  assert.match(studio, /proj\\.captions = rebuilt\\.sort/);
  assert.match(studio, /Applied \\"\\$\\{card\\.name\\}\\" · \\{templatePreviewWordCount\\(card\\)\\} words per cue/);
});

test('Auto Captions has an abortable request and an honest animated estimated-percent display', () => {
  assert.match(studio, /id="autoCaptionProgressWrap"/);
  assert.match(studio, /id="autoCaptionProgressBar"/);
  assert.match(studio, /id="btnCancelAutoCaptions"/);
  assert.match(studio, /new AbortController\\(\\)/);
  assert.match(studio, /signal:\\s*controller\\.signal/);
  assert.match(studio, /estimated progress/);
  assert.match(studio, /activeCaptionAbortController\\?\\.abort\\(\\)/);
});

test('Exact template scale handle changes templateScale, not only ordinary fontSize', () => {
  assert.match(studio, /const isExactTemplate = Boolean\\(window\\.GanaExactTemplateLibrary\\?\\.has\\?\\.\\(c\\)\\)/);
  assert.match(studio, /c\\.templateScale = Math\\.max\\(35, Math\\.min\\(200/);
  assert.match(studio, /badge\\.textContent = c\\.templateScale \\+ '%'/);
});

test('Creator font and animation tools support search/upload and server-checked paid-plan eligibility', () => {
  assert.match(studio, /id="fontSearchInput"/);
  assert.match(studio, /id="creatorFontFileInput"/);
  assert.match(studio, /id="creatorAnimationFileInput"/);
  assert.match(studio, /async function requireCreatorPlan\\(\\)/);
  assert.match(studio, /api\\/billing\\/usage/);
  assert.match(studio, /window\\.GanaCreatorAssets\\.saveUploadedFont/);
  assert.match(studio, /window\\.GanaCreatorAssets\\.saveUploadedAnimation/);
  assert.match(creatorAssets, /function validateAnimation\\(input\\)/);
  assert.match(creatorAssets, /\\.\\(ttf\\|otf\\|woff2\\?\\)\\$/i);
});

test('Animation cards preview the phrase Gana Studio instead of showing duration badges', () => {
  assert.match(studio, /animation-preview-text text/);
  assert.match(studio, /Gana Studio/);
  assert.doesNotMatch(studio, /<span class="text-\\[10px\\] font-bold text-\\[\\#FF9F1C\\]">\\$\\{escapeHtml\\(item\\.badge\\)\\}/);
});

test('Export includes five quality presets, approximate size, and cancellation without partial download', () => {
  for (const quality of ['360p', '480p', '720p', '1080p', '4k']) {
    assert.ok(studio.includes(`value="${quality}"`), `missing ${quality} export option`);
  }
  assert.match(studio, /function updateExportSizeEstimate\\(\\)/);
  assert.match(studio, /videoBitsPerSecond:\\s*qualityPreset\\.bitrate/);
  assert.match(studio, /function cancelActiveExport\\(\\)/);
  assert.match(studio, /id="btnCancelExport"/);
  assert.match(studio, /if \\(activeExportCancelRequested\\) \\{\\s*resolve\\(\\)/);
  assert.match(studio, /Export cancelled\\. No partial file was downloaded/);
});

test('Original and custom canvas sizes are supported by preview and export dimension resolution', () => {
  assert.match(studio, /<option value="original">Original<\\/option>/);
  assert.match(studio, /<option value="custom">Custom<\\/option>/);
  assert.match(studio, /id="customCanvasWidth"/);
  assert.match(studio, /id="customCanvasHeight"/);
  assert.match(studio, /state\\.aspect === 'original'/);
  assert.match(studio, /state\\.aspect === 'custom'/);
  assert.match(studio, /proj\\.originalWidth/);
  assert.match(studio, /proj\\.canvasWidth/);
});

test('Keyboard shortcuts cover undo, redo, delete, and timeline zoom', () => {
  assert.match(studio, /function undoCaptionEdit\\(\\)/);
  assert.match(studio, /function redoCaptionEdit\\(\\)/);
  assert.match(studio, /function deleteSelectedCaption\\(\\)/);
  assert.match(studio, /e\\.ctrlKey \\|\\| e\\.metaKey/);
  assert.match(studio, /if \\(e\\.shiftKey\\) redoCaptionEdit\\(\\)/);
  assert.match(studio, /e\\.key === 'Delete' \\|\\| e\\.key === 'Backspace'/);
  assert.match(studio, /state\\.pxPerSec = Math\\.min\\(220/);
});

test('Public Studio does not render storage-provider controls; legal terms still disclose BYOS', () => {
  assert.doesNotMatch(studio, /id="btnSaveDriveSync"/);
  assert.doesNotMatch(studio, /id="btnRefreshDriveProjects"/);
  assert.doesNotMatch(studio, /id="driveSyncStatusBadge"/);
  assert.doesNotMatch(studio, /Sync from Drive/);
  assert.match(cloudUi, /Gana Captions Studio/);
  assert.match(cloudUi, /drive\\.file/);
});

test('Admin page removes the hard-coded owner email and server protects all admin APIs', () => {
  assert.doesNotMatch(admin, /ganacaptionsstudio@gmail\\.com/i);
  assert.match(admin, /verified administrator session is required/i);
  assert.match(backendApp, /if \\(pathname\\.startsWith\\('\\/api\\/admin\\/'\\)\\) \\{\\s*requireOwnerAdmin\\(req\\)/);
  assert.match(authz, /function requireOwnerAdmin\\(req\\)/);
  assert.match(authz, /isVerifiedOwnerAdmin\\(user\\)/);
  assert.match(backendApp, /pathname\\.startsWith\\('\\/api\\/admin\\/google-drive\\/'\\)\\)[\\s\\S]*?requireVerifiedOwnerOnly\\(req\\)/);
});
