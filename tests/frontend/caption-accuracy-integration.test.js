'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const html = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
const engine = fs.readFileSync(path.join(root, 'js/canonical-template-engine.js'), 'utf8');
const workflow = fs.readFileSync(path.join(root, 'js/caption-accuracy.js'), 'utf8');
const renderSpec = fs.readFileSync(path.join(root, 'js/render-spec.js'), 'utf8');
const masking = fs.readFileSync(path.join(root, 'js/masking.js'), 'utf8');
const exporter = fs.readFileSync(path.join(root, 'js/export.js'), 'utf8');

test('Studio loads the pure accuracy module before its editor controller runs', () => {
  assert.match(html, /src="js\/caption-accuracy\.js"/);
  const controllerStart = html.search(/<script>\r?\n\s*\(function/);
  assert.ok(controllerStart > -1 && html.indexOf('js/caption-accuracy.js') < controllerStart);
  assert.ok(html.includes('const driveSyncBadge = document.getElementById'));
  assert.ok(html.includes('const homeDriveNotice = null;'));
});

test('word chips expose each word with millisecond start and end values', () => {
  assert.match(html, /data-word-edit=/);
  assert.match(html, /selectedWordStartMsInput/);
  assert.match(html, /selectedWordEndMsInput/);
  assert.match(html, /selectedWordTimingVerified/);
  assert.match(html, /timingChanged \|\| timingVerified/);
  assert.match(html, /validateWordTiming/);
  assert.match(html, /const displayWords = part\.map/);
  assert.match(html, /word: word\.displayWord,[\s\S]*?text: word\.displayWord,[\s\S]*?asrText: word\.word/);
  assert.match(html, /startMs: index === selection\.index \? validation\.startMs/);
  assert.match(html, /timing_source: index === selection\.index && \(timingChanged \|\| timingVerified\) \? 'manual'/);
});

test('whole-caption text edits preserve timed matches and leave unmatched words untimed', () => {
  assert.match(html, /function syncCueWordsPreserveTiming\(cue, newText\)/);
  assert.match(html, /alignScriptToTimedWords\?\.\(tokens\.join\(' '\), oldTimedWords\)/);
  assert.match(html, /const oldWordIndexes = \[\]/);
  assert.match(html, /oldWordIndexes\[match\.wordIndex\]/);
  assert.match(html, /timing_source: 'unmatched'/);
  assert.match(html, /start: null/);
  assert.match(html, /cue\.wordTimingStatus = output\.some\(word => word\.timing_source === 'unmatched'\) \? 'partial' : 'aligned'/);
  assert.match(html, /captionWordRecords/);
});

test('script-mode switches keep per-word display text and ASR source text separate', () => {
  assert.match(html, /const sourceText = word\.referenceText \|\| word\.asrText/);
  assert.match(html, /asrText: sourceText/);
  assert.match(html, /cue\.words = cue\.words\.map|cue\.words = cue\.words\.map/);
  assert.match(html, /referenceText: String\(word\.referenceText \|\| ''\)/);
});

test('Studio preview and export share the same millisecond frame evaluator and layer order', () => {
  assert.match(html, /src="js\/render-spec\.js"/);
  assert.match(html, /id="captionBehindLayer"/);
  assert.match(html, /id="personForegroundCanvas"/);
  assert.match(html, /evaluateProjectFrame\(project, currentTimeMs/);
  assert.match(html, /evaluateProjectFrame\?\.\(proj, timeMs, cue =>/);
  assert.match(html, /evaluateProjectFrame\?\.\(proj, timeMs, cue =>/);
  assert.match(html, /getTemplateSpec\?\.\(templateId\)/);
  assert.match(html, /requestVideoFrameCallback/);
  const exportStart = html.indexOf('async function exportBurnedInVideo()');
  const exportEnd = html.indexOf('// Keyboard shortcuts', exportStart);
  const exportBody = html.slice(exportStart, exportEnd);
  assert.ok(exportBody.indexOf('for (const entry of behindEntries)') < exportBody.indexOf('extractForeground('));
  assert.ok(exportBody.indexOf('extractForeground(\n                vid') < exportBody.indexOf('for (const entry of frontEntries)'));
});

test('Studio loads MediaPipe masking and performs optional face-aware placement in preview and export', () => {
  assert.match(html, /src="js\/masking\.js"/);
  assert.match(html, /requestPreviewPersonMask/);
  assert.match(html, /detectFace\(video\)/);
  assert.match(html, /resolveFaceSafeY/);
  assert.match(html, /ensureLoaded\(/);
  assert.match(masking, /FaceDetector\.createFromOptions/);
  assert.match(masking, /detectForVideo/);
  assert.match(masking, /faceBox/);
  assert.match(exporter, /resolveFaceSafeY/);
});

test('the supplied canonical JSON catalogue is loaded and resolved by ID', () => {
  assert.match(renderSpec, /loadTemplateSpecs/);
  assert.match(renderSpec, /getTemplateSpec/);
  assert.match(renderSpec, /assets\/templates\/gana-template-catalog\.v3\.json/);
  assert.match(html, /loadTemplateSpecs\?\.\(\)/);
  const catalog = JSON.parse(fs.readFileSync(path.join(root, 'assets/templates/gana-template-catalog.v3.json'), 'utf8'));
  assert.ok(Array.isArray(catalog) && catalog.length > 0);
});

test('timed word alignment maps back to original source indexes after filtering untimed words', () => {
  assert.match(html, /const oldWordIndexes = \[\]/);
  assert.match(html, /oldWordIndexes\.push\(sourceIndex\)/);
  assert.match(html, /oldWordIndexes\[match\.wordIndex\]/);
});

test('Studio V2 burned-in export adds source audio to the recorded stream', () => {
  assert.match(html, /createMediaElementSource\(vid\)/);
  assert.match(html, /createMediaStreamDestination\(\)/);
  assert.match(html, /audioRoute\.sourceNode\.connect\(audioRoute\.destinationNode\)/);
  assert.match(html, /connected: false/);
  assert.ok(html.indexOf('vid._ganaStudioExportAudio = {') < html.indexOf('if (!audioRoute.connected)'));
  assert.match(html, /monitorGain\.gain\.setValueAtTime\(state\.muted \? 0 : 1/);
  assert.match(html, /exportAudioTrack = sourceTrack\.clone\(\)/);
  assert.match(html, /stream\.addTrack\(exportAudioTrack\)/);
  assert.match(html, /vid\.muted = false/);
});

test('timeline edits and template reflow update cue seconds and millisecond fields together', () => {
  assert.match(html, /function setCaptionIntervalSeconds\(caption, startSeconds, endSeconds\)/);
  assert.match(html, /GanaRenderSpec\?\.setCueTimingMs\?\.\(caption, startMs, endMs\)/);
  assert.match(html, /startMs: Math\.round\(start \* 1000\),\s*endMs: Math\.round\(end \* 1000\),\s*text,/);
  assert.match(html, /setCaptionIntervalSeconds\(c, finalStart, finalEnd\)/);
  assert.match(html, /const rawStart = Math\.max\(0, \+\(originalStart \+ delta\)\.toFixed\(3\)\)/);
  assert.match(html, /const rawEnd = \+\(rawStart \+ clipDur\)\.toFixed\(3\)/);
  assert.match(html, /setCaptionIntervalSeconds\(c, finalStart, finalEnd\)/);
});

test('untimed caption cues are not placed on the visual timeline', () => {
  assert.match(html, /hasTimelineTiming = cue => window\.GanaRenderSpec/);
  assert.match(html, /const mainLaneCaptions = captions\.filter\(c => !c\.trackId && hasTimelineTiming\(c\)\)/);
  assert.match(html, /const laneCaptions = captions\.filter\(c => c\.trackId === track\.id && hasTimelineTiming\(c\)\)/);
  assert.match(html, /No cue timing/);
});

test('partial provider word timestamps are preserved while only missing words remain untimed', () => {
  assert.match(html, /const hasAnyMeasuredWordInterval = words\.some\(hasWordInterval\)/);
  assert.match(html, /timing_source: 'unmatched'/);
  assert.match(html, /if \(!hasAnyMeasuredWordInterval\)/);
  assert.match(html, /const hasSegmentInterval = segment\.start != null/);
  assert.match(html, /Number\.isInteger\(ms\)\) return ms \/ 1000/);
  assert.match(html, /start: hasWordInterval\(word\) \? Number\(word\.start\.toFixed\(3\)\) : null/);
});

test('standard export panel excludes SRT/ASS/Premiere/AE clutter while preserving timed-cue filtering helper', () => {
  assert.match(html, /function getExportableTimedCaptions\(project\)/);
  const modalHtml = html.slice(html.indexOf('id="modalExport"'), html.indexOf('id="studioLoadingOverlay"'));
  assert.doesNotMatch(modalHtml, /btnExportSRT|btnExportAss|btnExportPremiereXml|btnExportAeJsx|Premiere Pro|After Effects|Web Render|\.WebM/i);
});

test('unmatched script words are visible without fabricated per-word intervals', () => {
  assert.match(html, /No timing/);
  assert.match(html, /timing_source: 'unmatched'/);
  assert.match(html, /No audio match — assign timing manually/);
  assert.match(html, /if \(!oldWords\.length\) \{[\s\S]{0,180}cue\.wordTimingStatus = 'needs_alignment'/);
  assert.match(html, /records\.some\(word => !Number\.isFinite\(word\.start\)/);
});

test('word emphasis is editable and retained in caption data', () => {
  assert.match(html, /selectedWordEmphasisToggle/);
  assert.match(html, /isKeyword: index === selection\.index \? isKeyword/);
  assert.match(html, /heroWordIndex/);
});

test('script alignment requires measured ASR or manually reviewed word timings', () => {
  assert.match(html, /alignScriptToTimedWords\(clean, timedWords\)/);
  assert.match(html, /if \(!\['asr_word', 'manual'\]\.includes\(source\)\) return;/);
  assert.match(html, /No timestamps were created for unmatched script words/);
  assert.doesNotMatch(html, /const slot = totalDur \/ Math\.max\(1, chunks\.length\)/);
});

test('unknown legacy word timing sources remain estimated rather than being relabelled as ASR', () => {
  assert.match(html, /timing_source: word\.timing_source \|\| \(hasTiming \? 'estimated' : 'unmatched'\)/);
});

test('preview and export use the same canonical renderer with grapheme-safe glyph measurement and safe-zone fitting', () => {
  assert.match(engine, /function measureTextSafe/);
  assert.match(engine, /function fitRowToSafeOrFrame/);
  assert.match(engine, /function computeSafeZoneRect/);
  assert.match(engine, /function splitGraphemes/);
  assert.match(html, /function renderCanonicalCaptionCue/);
  assert.match(html, /renderCanonicalCaptionCue\(templateContext, renderCue, state\.currentTime, renderWidth, renderHeight\)/);
  assert.match(html, /if \(renderCanonicalCaptionCue\(ctx, c, t, w, h\)\) return;/);
});

test('transcription progress reports named stages instead of simulated percentages', () => {
  assert.match(html, /data-caption-step="0"/);
  assert.match(html, /data-caption-step="4"/);
  assert.match(html, /setAutoCaptionStage\(2, 'Transcription is running/);
  assert.doesNotMatch(html, /Transcribing audio · estimated progress/);
  assert.doesNotMatch(html, /Math\.exp\(-elapsed \/ estimatedMs\)/);
});

test('transcription requests use the authenticated API client and obey the backend body limit', () => {
  assert.ok(html.includes("apiClient.request('/api/transcribe?'"));
  assert.match(html, /auth: true/);
  assert.match(html, /rawBody: true/);
  assert.ok(html.includes('file.size > 200 * 1024 * 1024'));
});

test('script alignment uses sequence matching and exposes unmatched words instead of inventing timestamps', () => {
  const accuracy = require('../../js/caption-accuracy.js');
  const result = accuracy.alignScriptToTimedWords('we build Gana today', [
    { text: 'we', start: 0.1, end: 0.2, timing_source: 'asr_word' },
    { text: 'build', start: 0.22, end: 0.5, timing_source: 'asr_word' },
    { text: 'Ganna', start: 0.55, end: 0.8, timing_source: 'asr_word' }
  ]);
  assert.deepEqual(result.matches.map(item => item.scriptText), ['we', 'build', 'Gana']);
  assert.deepEqual(result.unmatchedScript.map(item => item.text), ['today']);
  assert.equal(result.matches[2].start, 0.55);
  assert.equal(result.matches[2].end, 0.8);
  assert.equal(result.unmatchedScript[0].start, undefined);
});
