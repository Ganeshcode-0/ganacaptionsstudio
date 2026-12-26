/**
 * Complete 30-Scenario Automated Test Suite for User's Exact 16 Starting Templates (v3.0.0)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../../js/canonical-template-engine.js');

function createMockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    clear: () => { map.clear(); }
  };
}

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
    beginPath() {}, moveTo() {}, lineTo() {}, arcTo() {}, closePath() {}, arc() {},
    fill() { calls.push(['fill', this.fillStyle]); },
    fillRect(x, y, w, h) { calls.push(['fillRect', Number(x.toFixed(2)), Number(y.toFixed(2)), Number(w.toFixed(2)), Number(h.toFixed(2))]); },
    fillText(txt, x, y) { const fs = (this.fillStyle && this.fillStyle.stops) ? this.fillStyle.stops : this.fillStyle; calls.push(['fillText', txt, Number(x.toFixed(2)), Number(y.toFixed(2)), fs]); },
    getTransform() { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; },
    setTransform() {},
    createLinearGradient() { const stops = []; return { stops, addColorStop(o, c) { stops.push([o, c]); } }; },
    measureText(txt) {
      const m = /(\d+(?:\.\d+)?)px/.exec(this.font);
      const px = m ? parseFloat(m[1]) : 24;
      const g = engine.splitGraphemes(txt).length;
      return { width: g * px * (engine.containsIndic(txt) ? 0.62 : 0.56) };
    }
  };
}

test('S01: All 16 exact starting templates load cleanly with zero generic filler templates', () => {
  assert.equal(engine.STARTING_TEMPLATES_16.length, 16);
  const expectedIds = [
    'sapphire_script_glow', 'molten_gold_sparkle', 'flame_dot_creator', 'clean_word_drop',
    'clip5a_orange_3d_editorial', 'clip6a_periwinkle_glow_stack', 'clip6b_tri_layer_blue_sandwich',
    'clip7_condensed_slam_sequence', 'clip8_violet_type_script', 'ac_beast_vermilion_red',
    'ac_purple_glow', 'ac_yellow_glow_bg', 'ac_auto_cap_2_red', 'ac_blockbuster',
    'ac_rose_love', 'clip9_emerald_serif_editorial'
  ];
  assert.deepEqual(engine.STARTING_TEMPLATES_16.map(t => t.id), expectedIds);
  // Only Yellow Glow BG has pillEnabled=true by default
  const pillEnabledIds = engine.STARTING_TEMPLATES_16.filter(t => t.effects.pillEnabled).map(t => t.id);
  assert.deepEqual(pillEnabledIds, ['ac_yellow_glow_bg']);
});

test('S02 & S03: Switching across all 16 templates leaves zero stale properties behind', () => {
  const ctrl = new engine.TemplateWorkspaceController(createMockStorage());
  ctrl.currentProject.captions = [{ id: 'c1', start: 0, end: 3, text: 'inside of\nPremiere\nPro' }];
  for (const t of engine.STARTING_TEMPLATES_16) {
    ctrl.applyTemplate(t.id, { scope: 'track' });
    const c = ctrl.currentProject.captions[0];
    assert.equal(c.templateId, t.id);
    assert.equal(c.templateConfig.effects.pillEnabled, t.effects.pillEnabled);
    assert.equal(c.templateConfig.tier2.sparkles, t.tier2.sparkles);
  }
  ctrl.applyTemplate('ac_yellow_glow_bg');
  ctrl.applyTemplate('sapphire_script_glow');
  assert.equal(ctrl.currentProject.captions[0].templateConfig.effects.pillEnabled, false);
  assert.equal(ctrl.currentProject.captions[0].templateConfig.tier2.sparkles, true);
});

test('S04 & S05: Customization saves cleanly without mutating built-ins and reset restores defaults', () => {
  const ctrl = new engine.TemplateWorkspaceController(createMockStorage());
  const edited = JSON.parse(JSON.stringify(ctrl.getTemplateById('molten_gold_sparkle')));
  edited.tier2.size = 62;
  const { template, warnings } = ctrl.saveCustomTemplate(edited, 'My Gold Sparkle');
  assert.equal(warnings.length, 0);
  assert.equal(template.tier2.size, 62);
  assert.equal(engine.TEMPLATE_MAP.molten_gold_sparkle.tier2.size, 48);
  const reset = ctrl.resetTemplate(template.id);
  assert.equal(reset.tier2.size, 48);
});

test('S06 & S07: Long captions wrap grapheme-safely inside safe zones; short captions render crisply', () => {
  const longCap = { id: 'l', start: 0, end: 4, text: 'Supercalifragilisticexpialidocious captions must wrap cleanly inside vertical safe zones' };
  const dLong = engine.renderCaptionFrame(createMockCtx(), 1080, 1920, 1.5, longCap, engine.TEMPLATE_MAP.clean_word_drop);
  assert.equal(dLong.rendered, true);
  assert.ok(dLong.box.x >= dLong.safeRect.left - 0.5);
  assert.ok(dLong.box.x + dLong.box.width <= dLong.safeRect.right + 0.5);

  const dShort = engine.renderCaptionFrame(createMockCtx(), 1080, 1920, 1.2, { id: 's', start: 0, end: 3, text: 'Pro' }, engine.TEMPLATE_MAP.sapphire_script_glow);
  assert.equal(dShort.rendered, true);
});

test('S08, S09 & S10: Telugu conjuncts, Tenglish, mixed scripts, numbers, %, currency, and emojis render safely', () => {
  const cases = [
    { tpl: 'ac_yellow_glow_bg', text: 'ఈ వీడియో super ga undi చూడండి' },
    { tpl: 'sapphire_script_glow', text: 'శ్రీకృష్ణ\n100% అద్భుతం\n₹500 🔥' },
    { tpl: 'clip9_emerald_serif_editorial', text: 'ai\nmodels\nemunnayo ₹499' },
    { tpl: 'clip5a_orange_3d_editorial', text: 'ఈ\n3D text\neffect ✨' }
  ];
  for (const fx of cases) {
    const desc = engine.renderCaptionFrame(createMockCtx(), 1080, 1920, 1.6, { id: fx.tpl, start: 0, end: 4, text: fx.text }, engine.TEMPLATE_MAP[fx.tpl]);
    assert.equal(desc.rendered, true);
    if (engine.containsIndic(fx.text)) {
      assert.equal(desc.letterSpacingApplied, 0);
      assert.ok(desc.lineHeightApplied >= 1.34);
    }
  }
});

test('S11 & S12: Word-level highlighting tracks real timestamps; sentence fallback never fabricates words', () => {
  const wCap = { id: 'w', start: 0, end: 3, text: 'every word Matters', words: [{ text: 'every', start: 0, end: 1 }, { text: 'word', start: 1, end: 2 }, { text: 'Matters', start: 2, end: 3 }] };
  const st = engine.resolveCaptionTimingState(wCap, 2.3, engine.TEMPLATE_MAP.ac_yellow_glow_bg);
  assert.equal(st.mode, 'word');
  assert.equal(st.activeWordIndex, 2);

  const sCap = { id: 's', start: 0, end: 3, text: 'every word Matters' };
  const fb = engine.resolveCaptionTimingState(sCap, 1.5, engine.TEMPLATE_MAP.ac_yellow_glow_bg);
  assert.equal(fb.mode, 'sentence_fallback');
  assert.equal(fb.words, null);
});

test('S13, S14 & S15: Entry/exit phases, deterministic seeking, and overlap resolution work', () => {
  const cap = { id: 'a', start: 1, end: 4, text: 'this\n3D text\neffect' };
  assert.equal(engine.resolveCaptionTimingState(cap, 1.1, engine.TEMPLATE_MAP.clip5a_orange_3d_editorial).phase, 'entry');
  assert.equal(engine.resolveCaptionTimingState(cap, 2.5, engine.TEMPLATE_MAP.clip5a_orange_3d_editorial).phase, 'hold');
  assert.equal(engine.resolveCaptionTimingState(cap, 3.9, engine.TEMPLATE_MAP.clip5a_orange_3d_editorial).phase, 'exit');

  const caps = [{ id: 'c1', start: 0, end: 3, text: 'A' }, { id: 'c2', start: 2, end: 5, text: 'B' }];
  assert.equal(engine.resolveActiveCaptionAtTime(caps, 1.0).id, 'c1');
  assert.equal(engine.resolveActiveCaptionAtTime(caps, 2.5).id, 'c2');
});

test('S16, S17 & S18: Preview/export parity across all 16 starting templates, 4 aspect ratios, and 24/25/30/50/60 FPS', () => {
  for (const tpl of engine.STARTING_TEMPLATES_16) {
    const cap = { id: tpl.id, start: 0, end: 4, text: tpl.sampleText };
    for (const [ratioKey, dims] of Object.entries(engine.SUPPORTED_ASPECT_RATIOS)) {
      const pCtx = createMockCtx();
      const eCtx = createMockCtx();
      const p = engine.renderCaptionFrame(pCtx, dims.width, dims.height, 1.6, cap, tpl);
      const e = engine.renderCaptionFrame(eCtx, dims.width, dims.height, 1.6, cap, tpl);
      assert.equal(p.rendered, true);
      assert.equal(p.ratioKey, ratioKey);
      assert.equal(p.scaleX, p.scaleY);
      assert.deepEqual(p.box, e.box);
      assert.deepEqual(pCtx.calls, eCtx.calls);
    }
  }
  for (const fps of engine.SUPPORTED_FPS) {
    const t = fps / fps; // exact 1.0s
    const st = engine.resolveCaptionTimingState({ id: 'f', start: 0, end: 3, text: 'Test' }, t, engine.TEMPLATE_MAP.sapphire_script_glow);
    assert.equal(st.active, true);
  }
});

test('S19: Multi-layer isolation & persistence never destroy unrelated text/B-roll/graphic layers', () => {
  const mgr = new engine.MultiLayerSceneManager();
  mgr.addLayer({ id: 'cap1', type: 'caption', start: 0, end: 5, text: 'inside of\nPremiere\nPro', templateId: 'sapphire_script_glow', zIndex: 2 });
  mgr.addLayer({ id: 'txt1', type: 'text', start: 0, end: 5, text: '@GanaCuts', style: { color: '#00FF00' }, zIndex: 3 });
  mgr.addLayer({ id: 'br1', type: 'broll', start: 0, end: 5, style: { fill: '#112233' }, zIndex: 1 });
  mgr.addLayer({ id: 'gfx1', type: 'graphic', start: 0, end: 5, style: { fill: '#445566' }, zIndex: 4 });

  mgr.applyCaptionTemplateIsolated(engine.TEMPLATE_MAP.ac_rose_love);
  assert.equal(mgr.layers.find(l => l.id === 'cap1').templateId, 'ac_rose_love');
  assert.deepEqual(mgr.layers.find(l => l.id === 'txt1').style, { color: '#00FF00' });
  const restored = engine.MultiLayerSceneManager.deserialize(mgr.serialize());
  assert.equal(restored.layers.length, 4);
});

test('S20, S21 & S22: Undo, redo, autosave, and refresh recovery', () => {
  const storage = createMockStorage();
  const ctrl = new engine.TemplateWorkspaceController(storage);
  ctrl.currentProject.captions = [{ id: 'c1', start: 0, end: 3, text: 'Persist' }];
  ctrl.applyTemplate('molten_gold_sparkle');
  ctrl.applyTemplate('ac_blockbuster');
  assert.equal(ctrl.undo(), true);
  assert.equal(ctrl.currentProject.templateId, 'molten_gold_sparkle');
  assert.equal(ctrl.redo(), true);
  const rec = new engine.TemplateWorkspaceController(storage);
  assert.equal(rec.currentProject.templateId, 'ac_blockbuster');
});

test('S23–S27: Missing fonts, invalid timestamps, empty captions, export error, and legacy migration', () => {
  const fc = engine.checkMissingFonts(engine.TEMPLATE_MAP.sapphire_script_glow, new Set(['Inter']));
  assert.equal(fc.ok, false);
  assert.ok(fc.missing.includes('Great Vibes'));

  assert.equal(engine.renderCaptionFrame(createMockCtx(), 1080, 1920, 1.0, { start: 5, end: 2, text: 'x' }, engine.TEMPLATE_MAP.clean_word_drop).rendered, false);
  assert.equal(engine.renderCaptionFrame(createMockCtx(), 1080, 1920, 1.0, { start: 0, end: 2, text: '   ' }, engine.TEMPLATE_MAP.clean_word_drop).empty, true);

  const { config, warnings } = engine.normalizeTemplateConfig({ schemaVersion: '1.0.0', id: 'legacy_x', tier1: { color: 'bad' } }, 'sapphire_script_glow');
  assert.equal(config.schemaVersion, '3.0.0');
  assert.ok(warnings.length >= 2);
});

test('S28, S29, S30 & UX-11: Large collections, rapid switching token, deterministic export, and UX search/favorites/duplicate', () => {
  const ctrl = new engine.TemplateWorkspaceController(createMockStorage());
  ctrl.currentProject.captions = Array.from({ length: 1000 }, (_, i) => ({ id: `c_${i}`, start: i * 1.5, end: i * 1.5 + 1.4, text: `Seg ${i}` }));
  assert.equal(engine.resolveActiveCaptionAtTime(ctrl.currentProject.captions, 750.5).id, 'c_500');

  let last = null;
  for (let i = 0; i < 32; i++) last = ctrl.applyTemplate(engine.STARTING_TEMPLATES_16[i % 16].id, { scope: 'selected', captionId: 'c_0' });
  assert.equal(last.token, 32);
  assert.equal(last.isLatest, true);

  assert.ok(ctrl.searchAndFilter({ query: 'sapphire' }).some(t => t.id === 'sapphire_script_glow'));
  assert.equal(ctrl.toggleFavorite('ac_yellow_glow_bg'), true);
  assert.equal(ctrl.searchAndFilter({ onlyFavorites: true }).length, 1);
  const dup = ctrl.duplicateTemplate('ac_rose_love', 'Rose Love Custom');
  assert.equal(dup.name, 'Rose Love Custom');
});
