const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const engineCode = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'capcut-timeline.js'), 'utf8');

function createMockHarness() {
  const listeners = new Map();
  const makeCtx = () => ({
    save() {}, restore() {}, scale() {}, clearRect() {},
    beginPath() {}, roundRect() {}, rect() {}, clip() {},
    fill() {}, stroke() {}, fillRect() {}, fillText() {},
    moveTo() {}, lineTo() {}, arc() {}, drawImage() {}
  });
  const makeEl = (id, width = 390, height = 200) => ({
    id,
    clientWidth: width,
    clientHeight: height,
    width,
    height,
    style: {},
    innerHTML: '',
    textContent: '',
    classList: {
      set: new Set(),
      add(c) { this.set.add(c); },
      remove(c) { this.set.delete(c); },
      contains(c) { return this.set.has(c); }
    },
    parentElement: {
      clientWidth: width,
      getBoundingClientRect: () => ({ left: 0, top: 0, width, height })
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    getContext: () => makeCtx(),
    setPointerCapture() {},
    addEventListener(type, fn) {
      if (!listeners.has(id + ':' + type)) listeners.set(id + ':' + type, []);
      listeners.get(id + ':' + type).push(fn);
    }
  });

  const els = {
    'timeline-container': makeEl('timeline-container', 390, 228),
    'tracks-viewport': makeEl('tracks-viewport', 390, 200),
    'ruler-canvas': makeEl('ruler-canvas', 390, 28),
    'tracks-canvas': makeEl('tracks-canvas', 390, 200),
    'time-readout': makeEl('time-readout', 120, 28),
    'zoom-pill': makeEl('zoom-pill', 60, 20),
    'snap-line': makeEl('snap-line', 2, 200),
    'add-main-btn': makeEl('add-main-btn', 30, 30),
    'tlZoomRange': makeEl('tlZoomRange', 80, 16)
  };

  let rafCb = null;
  const globalMock = {
    window: {},
    document: { getElementById: (id) => els[id] || null },
    requestAnimationFrame: (fn) => { rafCb = fn; return 1; },
    cancelAnimationFrame: () => {},
    ResizeObserver: undefined
  };
  globalMock.window = globalMock;

  const fn = new Function('window', 'globalThis', 'document', 'requestAnimationFrame', 'cancelAnimationFrame', engineCode + '; return window.GanaCapCutTimeline;');
  const GanaCapCutTimeline = fn(globalMock, globalMock, globalMock.document, globalMock.requestAnimationFrame, globalMock.cancelAnimationFrame);

  const state = {
    currentTime: 0,
    duration: 15,
    pxPerSec: 80,
    selectedId: null,
    playing: false,
    muted: false
  };
  const project = {
    durationSec: 15,
    filmstrip: [],
    waveform: [],
    captions: [
      { id: 'c1', start: 0.5, end: 2.5, text: 'First line' },
      { id: 'c2', start: 1.0, end: 3.0, text: 'Second overlapping' },
      { id: 'c3', start: 4.0, end: 5.5, text: 'Third separate' }
    ]
  };

  let commits = 0;
  const engine = GanaCapCutTimeline.createEngine({
    getState: () => state,
    getProject: () => project,
    onSeek: () => {},
    onSelectClip: (id) => { state.selectedId = id; },
    onUpdateClipTiming: (c, s, e) => { c.start = s; c.end = e; },
    onCommitClipEdit: () => { commits++; }
  });
  engine.init();
  const flush = () => { if (rafCb) { const cb = rafCb; rafCb = null; cb(); } };
  flush();

  return { engine, state, project, els, listeners, flush, getCommits: () => commits };
}

test('CapCut timeline zooms cleanly and updates zoom-pill & slider', () => {
  const { engine, state, els, listeners, flush } = createMockHarness();
  engine.setZoom(160);
  flush();
  assert.equal(state.pxPerSec, 160);
  assert.equal(els['zoom-pill'].textContent, '160 px/s');
  assert.equal(els['tlZoomRange'].value, '160');

  engine.setZoom(9999);
  assert.equal(state.pxPerSec, 480);

  engine.setZoom(2);
  assert.equal(state.pxPerSec, 12);

  // Wheel zoom on ruler
  const wheelHandlers = listeners.get('timeline-container:wheel') || [];
  assert.ok(wheelHandlers.length > 0);
  wheelHandlers[0]({
    preventDefault() {},
    ctrlKey: true,
    deltaY: -120,
    deltaX: 0,
    target: { closest: () => null }
  });
  assert.ok(state.pxPerSec > 12);
});

test('CapCut timeline prevents text layer merging and preserves vertical lane changes', () => {
  const { engine, project, listeners, flush, state } = createMockHarness();
  // c1 (0.5..2.5) and c2 (1.0..3.0) overlap -> must be assigned separate lanes!
  assert.notEqual(project.captions[0].timelineRow, project.captions[1].timelineRow);
  assert.equal(project.captions[0].timelineRow, 0);
  assert.equal(project.captions[1].timelineRow, 1);

  // Drag c3 (at 4.0..5.5, initially lane 0) vertically down by 80px -> lane 2
  // At playheadTime=0, pps=80, center=195: c3 x1 = 195 + 4*80 = 515 (offscreen), so seek to 4.5s and re-render first
  state.currentTime = 4.5;
  engine.render();
  flush();
  const down = listeners.get('timeline-container:pointerdown')[0];
  const move = listeners.get('timeline-container:pointermove')[0];
  const up = listeners.get('timeline-container:pointerup')[0];

  // At t=4.5, screenX(4.5) = 195; c3 is at lane 0 -> y = 12+52+12+26+8 = 110..144
  down({ pointerId: 1, clientX: 195, clientY: 120, target: { id: '' } });
  move({ pointerId: 1, clientX: 195, clientY: 200 }); // +80px => +2 lanes
  up({ pointerId: 1, clientX: 195, clientY: 200 });
  flush();

  assert.equal(project.captions[2].timelineRow, 2);
  // Subsequent re-renders must NOT snap c3 back to lane 0!
  flush();
  assert.equal(project.captions[2].timelineRow, 2);
});

test('CapCut timeline ignores <8px tap jitter and refuses to overwrite an occupied lane', () => {
  const { engine, project, listeners, flush, state, getCommits } = createMockHarness();
  state.currentTime = 1.5;
  engine.render();
  flush();

  const down = listeners.get('timeline-container:pointerdown')[0];
  const move = listeners.get('timeline-container:pointermove')[0];
  const up = listeners.get('timeline-container:pointerup')[0];

  // 1. Tap with 4px finger jitter on c1 (at t=1.5, c1 is at center, lane 0 y=120) -> must NOT move or commit!
  const beforeStart = project.captions[0].start;
  const beforeCommits = getCommits();
  down({ pointerId: 2, clientX: 195, clientY: 120, target: { id: '' } });
  move({ pointerId: 2, clientX: 198, clientY: 122 });
  up({ pointerId: 2, clientX: 198, clientY: 122 });
  flush();
  assert.equal(state.selectedId, 'c1');
  assert.equal(project.captions[0].start, beforeStart);
  assert.equal(project.captions[0].timelineRow, 0);
  assert.equal(getCommits(), beforeCommits);

  // 2. Drag c1 (+40px down) onto lane 1 where c2 already exists -> must NOT bump c2 and c1 stays on lane 0!
  down({ pointerId: 3, clientX: 195, clientY: 120, target: { id: '' } });
  move({ pointerId: 3, clientX: 195, clientY: 160 });
  up({ pointerId: 3, clientX: 195, clientY: 160 });
  flush();
  assert.equal(project.captions[0].timelineRow, 0);
  assert.equal(project.captions[1].timelineRow, 1);
});
