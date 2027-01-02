const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const studio = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
const brand = fs.readFileSync(path.join(root, 'css', 'gana-brand.css'), 'utf8');
const capcut = fs.readFileSync(path.join(root, 'css', 'studio-v2-capcut.css'), 'utf8');

test('Studio V2 uses a dedicated editor theme loaded after inline styles', () => {
  const styleEnd = studio.indexOf('</style>');
  const capcutLink = studio.indexOf('css/studio-v2-capcut.css');
  assert.ok(styleEnd >= 0);
  assert.ok(capcutLink > styleEnd, 'editor theme must load after the inline Studio V2 rules');
  assert.doesNotMatch(brand, /#editorView[\s\S]*?background:\s*#(?:F8FAFC|FFFFFF)\s*!important/i);
  assert.match(capcut, /#editorView[\s\S]*background:\s*#171717\s*!important/i);
  assert.match(capcut, /#editorView\s+#editorBody/);
});

test('Desktop editor surfaces and timeline lanes use the dark CapCut-inspired palette', () => {
  assert.match(capcut, /#editorView\s+#editorBody[\s\S]*background:\s*#171717\s*!important/i);
  assert.match(capcut, /#editorView\s+#fixedStageBox[\s\S]*background:\s*#090909\s*!important/i);
  assert.match(capcut, /#editorView\s+#inspectorDock[\s\S]*background:\s*#1c1c1c\s*!important/i);
  assert.match(capcut, /--gana-track-gutter-width:\s*64px/);
  assert.match(capcut, /#editorView #timelineSection[\s\S]*--gana-track-gutter:\s*64px/);
  assert.match(capcut, /height:\s*var\(--gana-timeline-height, clamp\(270px, 32vh, 390px\)\) !important/);
  assert.match(capcut, /#editorView \.tl-clip[\s\S]*background:\s*#E57200\s*!important/i);
});

test('Mobile timeline keeps the compact reference geometry and 36px track gutter', () => {
  const mobile = capcut.slice(capcut.indexOf('@media (max-width: 767px)'));
  assert.match(mobile, /--gana-track-gutter:\s*36px/);
  assert.match(mobile, /height:\s*var\(--gana-timeline-height, clamp\(250px, 29\.5vh, 320px\)\) !important/);
  assert.match(mobile, /#editorView #videoTrackRow[\s\S]*height:\s*46px/);
  assert.match(mobile, /#editorView #captionTrackRow[\s\S]*height:\s*38px/);
  assert.match(mobile, /#editorView #audioTrackRow[\s\S]*height:\s*24px/);
});

test('Desktop timeline track body supports pointer scrubbing without stealing clip interactions', () => {
  assert.ok(studio.includes('timelineCanvasForScrub?.addEventListener(\'pointerdown\''));
  assert.ok(studio.includes("if (event.pointerType === 'touch') {"));
  assert.ok(studio.includes("event.target.closest('#timelineRuler, .tl-clip, #playheadLine, .timeline-track-gutter, button, input, select')"));
  assert.ok(studio.includes('beginTimelineScrub(event);'));
  assert.ok(studio.includes("event.pointerType === 'touch'"));
  assert.ok(studio.includes("timelineCanvasForScrub?.addEventListener('pointerup'"));
  assert.ok(studio.includes('Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10'));
  assert.ok(studio.includes("timelineCanvasForScrub?.addEventListener('pointercancel'"));
});

test('Mobile layout ignores stale oversized timeline heights and keeps the project header dark', () => {
  assert.ok(studio.includes('gana:studio:timeline-height:v2'));
  assert.ok(!studio.includes('const timelineHeightKey = \'gana:studio:timeline-height:v1\''));
  assert.ok(studio.includes("window.matchMedia('(max-width: 767px)').matches"));
  assert.ok(studio.includes('Math.min(360, window.innerHeight * 0.38)'));
  assert.ok(studio.includes('Math.min(520, window.innerHeight * 0.48, window.innerHeight - 210)'));
  assert.match(studio, /id="editorView"[\s\S]*?<header[^>]*!bg-\[#101010\][^>]*style="background-color:#101010!important/);
  assert.match(capcut, /#editorView > header\s*\{[\s\S]*background-color:\s*#101010\s*!important/);
  assert.match(capcut, /max-height:\s*38vh/);
});
