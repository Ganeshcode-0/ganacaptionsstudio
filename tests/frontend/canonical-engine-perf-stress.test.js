/**
 * Phase 10 Performance & Stress Suite on User's Exact 16 Starting Templates
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../../js/canonical-template-engine.js');

function createFastCtx() {
  return {
    font: '', fillStyle: '', strokeStyle: '', shadowColor: '',
    shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    lineWidth: 1, lineJoin: 'miter', globalAlpha: 1,
    textAlign: 'left', textBaseline: 'alphabetic',
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
    beginPath() {}, moveTo() {}, lineTo() {}, arcTo() {}, closePath() {}, arc() {},
    fill() {}, fillRect() {}, fillText() {},
    getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; },
    setTransform() {},
    createLinearGradient() { return { addColorStop() {} }; },
    measureText(txt) { return { width: txt.length * 14 }; }
  };
}

function buildCaptions(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `seg_${i}`, start: i * 1.2, end: i * 1.2 + 1.15,
    text: i % 3 === 0 ? `ఈ వీడియో\nsuper ga undi\nచూడండి ${i}` : `inside of\nPremiere\nPro ${i}`
  }));
}

test('Phase 10 Stress & Performance Baselines across Exact 16 Starting Templates', () => {
  const ctx = createFastCtx();
  const report = {};
  for (const n of [10, 200, 1000, 5000]) {
    const caps = buildCaptions(n);
    const maxT = n * 1.2;
    const t0 = performance.now();
    for (let s = 0; s < 200; s++) {
      const qT = ((s * 7919) % 1000) / 1000 * maxT;
      const active = engine.resolveActiveCaptionAtTime(caps, qT);
      if (active) engine.renderCaptionFrame(ctx, 1080, 1920, qT, active, engine.TEMPLATE_MAP.ac_yellow_glow_bg);
    }
    report[`captions_${n}_200seeks_ms`] = Number((performance.now() - t0).toFixed(2));
  }

  const mgr = new engine.MultiLayerSceneManager([
    { id: 'l1', type: 'caption', start: 0, end: 10, text: 'ఈ వీడియో super ga undi', templateId: 'ac_yellow_glow_bg', zIndex: 1 },
    { id: 'l2', type: 'text', start: 0, end: 10, text: 'this\n3D text\neffect', templateId: 'clip5a_orange_3d_editorial', zIndex: 2 },
    { id: 'l3', type: 'text', start: 0, end: 10, text: 'BLOCKBUSTER\ncinema', templateId: 'ac_blockbuster', zIndex: 3 },
    { id: 'l4', type: 'broll', start: 0, end: 10, zIndex: 0 },
    { id: 'l5', type: 'graphic', start: 0, end: 10, zIndex: 4 }
  ]);
  const tL = performance.now();
  for (let f = 0; f < 120; f++) engine.renderSceneLayers(ctx, 1080, 1920, f / 60, mgr);
  report.five_layers_120frames_ms = Number((performance.now() - tL).toFixed(2));

  const memBefore = process.memoryUsage().heapUsed;
  const tSw = performance.now();
  for (let i = 0; i < 300; i++) {
    const tpl = engine.STARTING_TEMPLATES_16[i % 16];
    engine.renderCaptionFrame(ctx, 1080, 1920, (i % 60) / 15, { id: 'sw', start: 0, end: 5, text: tpl.sampleText }, tpl);
  }
  report.rapid_300_template_switches_ms = Number((performance.now() - tSw).toFixed(2));
  report.heap_delta_mb = Number(((process.memoryUsage().heapUsed - memBefore) / (1024 * 1024)).toFixed(2));

  assert.ok(report.rapid_300_template_switches_ms < 2000);
  console.log('PERF_BASELINE_JSON:' + JSON.stringify(report));
});
