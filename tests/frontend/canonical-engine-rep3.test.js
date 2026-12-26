/**
 * Representative 3-Template Gate on User's Exact 16 Starting Templates:
 * Sapphire Script Glow, Orange 3D Editorial, and Yellow Glow BG.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../../js/canonical-template-engine.js');

function createMockCtx() {
  const calls = [];
  return {
    calls,
    font: '', fillStyle: '', strokeStyle: '', shadowColor: '',
    shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    lineWidth: 1, lineJoin: 'miter', globalAlpha: 1,
    textAlign: 'left', textBaseline: 'alphabetic',
    save() { calls.push(['save']); },
    restore() { calls.push(['restore']); },
    translate(x, y) { calls.push(['translate', Number(x.toFixed(2)), Number(y.toFixed(2))]); },
    rotate(r) { calls.push(['rotate', Number(r.toFixed(4))]); },
    scale(x, y) { calls.push(['scale', Number(x.toFixed(4)), Number(y.toFixed(4))]); },
    beginPath() {}, moveTo() {}, lineTo() {}, arcTo() {}, closePath() {},
    fill() { calls.push(['fill', this.fillStyle]); },
    arc() {},
    fillRect(x, y, w, h) { calls.push(['fillRect', x, y, w, h]); },
    fillText(txt, x, y) { calls.push(['fillText', txt, Number(x.toFixed(2)), Number(y.toFixed(2)), this.fillStyle]); },
    getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; },
    setTransform() {},
    createLinearGradient() { return { addColorStop() {} }; },
    measureText(txt) {
      const m = /(\d+(?:\.\d+)?)px/.exec(this.font);
      const px = m ? parseFloat(m[1]) : 24;
      const g = engine.splitGraphemes(txt).length;
      return { width: g * px * (engine.containsIndic(txt) ? 0.62 : 0.56) };
    }
  };
}

const REP_3 = ['sapphire_script_glow', 'clip5a_orange_3d_editorial', 'ac_yellow_glow_bg'];

test('Rep-3 Gate (Exact Starting Templates): Sapphire Script Glow, Orange 3D Editorial, Yellow Glow BG pass schema, Indic, 4-ratio & parity', () => {
  const sampleCaption = {
    id: 'rep_1',
    start: 0.0,
    end: 4.0,
    text: 'ఈ వీడియో super ga undi చూడండి',
    words: [
      { text: 'ఈ', start: 0.0, end: 0.6 },
      { text: 'వీడియో', start: 0.6, end: 1.4 },
      { text: 'super', start: 1.4, end: 2.2 },
      { text: 'ga', start: 2.2, end: 2.8 },
      { text: 'undi', start: 2.8, end: 3.4 },
      { text: 'చూడండి', start: 3.4, end: 4.0 }
    ]
  };

  for (const id of REP_3) {
    const raw = engine.TEMPLATE_MAP[id];
    assert.ok(raw, `Template ${id} must exist`);
    const { config, warnings } = engine.normalizeTemplateConfig(raw);
    assert.equal(config.schemaVersion, '3.0.0');
    assert.equal(warnings.length, 0);

    for (const [ratioKey, dims] of Object.entries(engine.SUPPORTED_ASPECT_RATIOS)) {
      const pCtx = createMockCtx();
      const eCtx = createMockCtx();
      const p = engine.renderCaptionFrame(pCtx, dims.width, dims.height, 1.8, sampleCaption, config);
      const e = engine.renderCaptionFrame(eCtx, dims.width, dims.height, 1.8, sampleCaption, config);

      assert.equal(p.rendered, true);
      assert.equal(p.ratioKey, ratioKey);
      assert.equal(p.scaleX, p.scaleY);
      assert.equal(p.letterSpacingApplied, 0);
      assert.ok(p.lineHeightApplied >= 1.34);
      assert.equal(p.timing.mode, 'word');
      assert.equal(p.timing.activeWordIndex, 2);
      assert.deepEqual(p.box, e.box);
      assert.deepEqual(pCtx.calls, eCtx.calls);
      assert.ok(p.box.x >= p.safeRect.left - 0.5);
      assert.ok(p.box.x + p.box.width <= p.safeRect.right + 0.5);
      assert.ok(p.box.y >= p.safeRect.top - 0.5);
      assert.ok(p.box.y + p.box.height <= p.safeRect.bottom + 0.5);
    }
  }
});
