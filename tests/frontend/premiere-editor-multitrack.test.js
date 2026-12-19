const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const jsDir = path.resolve(__dirname, '..', '..', 'js');

function createStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  };
}

test('store.js multi-track normalization seeds V1/A1/C1/T1/T2 and independent textLayers cleanly', () => {
  global.localStorage = createStorage();
  global.document = undefined;
  const { normalizeProjectMultiTrack, DEFAULT_CAPTION_TRACKS } = require(path.join(jsDir, 'store.js'));

  const proj = normalizeProjectMultiTrack({
    id: 'p_mt_1',
    title: 'Multi-Track Test',
    captions: [{ id: 'c_1', start: 0, end: 2, text: 'Hello' }],
    textLayers: [{ id: 'txt_1', start: 0.5, end: 3.0, text: 'Title Overlay' }]
  });

  assert.equal(proj.captionTracks.length, DEFAULT_CAPTION_TRACKS.length);
  assert.deepEqual(proj.captionTracks.map(t => t.id), ['V1', 'A1', 'C1', 'T1', 'T2']);
  assert.equal(proj.captions[0].trackId, 'C1');
  assert.equal(proj.textLayers[0].trackId, 'T1');
  assert.equal(proj.textLayers[0].type, 'text');
  assert.equal(proj.textLayers[0].zOrder, 10);
  assert.equal(proj.captions.length, 1);
  assert.equal(proj.textLayers.length, 1);
});

test('templates.js provides Clean Default starter preset alongside 6 built-in templates and full Custom CRUD', () => {
  global.localStorage = createStorage();
  const { TemplateManager } = require(path.join(jsDir, 'templates.js'));
  const tm = new TemplateManager();

  assert.equal(tm.getAllTemplates().length, 6);
  const clean = tm.getCleanDefaultTemplate();
  assert.equal(clean.id, 'clean_default');
  assert.equal(clean.style.color, '#ffffff');
  assert.equal(clean.style.animation, 'none');
  assert.ok(clean.style.fontFamily.includes('Noto Sans Telugu'));

  const added = tm.addCustomTemplate({
    name: 'Creator Custom Style',
    category: 'Custom',
    desc: 'Bold crisp white',
    style: { color: '#f8fafc', fontSize: 36, strokeWidth: 3 }
  });
  assert.ok(added.id.startsWith('tpl_custom_'));
  assert.equal(tm.customTemplates.length, 1);

  const updated = tm.updateCustomTemplate(added.id, {
    name: 'Updated Creator Style',
    style: { color: '#ffe600', fontSize: 40 }
  });
  assert.equal(updated.name, 'Updated Creator Style');
  assert.equal(updated.style.color, '#ffe600');

  const dup = tm.duplicateCustomTemplate(added.id);
  assert.ok(dup && dup.id !== added.id);
  assert.ok(dup.name.includes('(Copy)'));
  assert.equal(tm.customTemplates.length, 2);

  const renamed = tm.renameCustomTemplate(dup.id, 'Renamed Style');
  assert.equal(renamed.name, 'Renamed Style');

  tm.deleteCustomTemplate(added.id);
  assert.equal(tm.customTemplates.length, 1);
  assert.equal(tm.customTemplates[0].id, dup.id);

  assert.deepEqual(tm.getStyleBrowserCategories(), ['All', 'Creators', 'Desi', 'Social', 'Speakers', 'Retro', 'Custom']);
  const retroCards = tm.getStyleBrowserTemplates('Retro');
  assert.ok(retroCards.some(t => t.id === 'preset_folio'));
  assert.ok(tm.getStyleBrowserTemplates('Creators').length >= 3);
  assert.ok(tm.getStyleBrowserTemplates('Desi').length >= 1);

  const promptTpl = tm.createCustomTemplateFromTextPrompt('bold white gold glow italic uppercase no stroke behind');
  assert.ok(promptTpl && promptTpl.id.startsWith('tpl_custom_'));
  assert.equal(promptTpl.style.fontWeight, '800');
  assert.equal(promptTpl.style.fontStyle, 'italic');
  assert.equal(promptTpl.style.textTransform, 'uppercase');
  assert.equal(promptTpl.style.color, '#FFFFFF');
  assert.equal(promptTpl.style.highlightColor, '#F6B837');
  assert.equal(promptTpl.style.hasGlow, true);
  assert.equal(promptTpl.style.hasOutline, false);
  assert.equal(promptTpl.style.strokeWidth, 0);
  assert.equal(promptTpl.style.behindPerson, true);

  // Masking activates only on explicit depth templates, never ordinary styles
  const kineticTpl = tm.getTemplateById('KINETIC_DUAL_LAYER_REFERENCE_V1');
  const cleanTpl = tm.getCleanDefaultTemplate();
  const folioTpl = tm.getTemplateById('preset_folio');
  assert.equal(Boolean(kineticTpl?.supportsPersonDepth), true);
  assert.equal(Boolean(cleanTpl?.supportsPersonDepth), false);
  assert.equal(Boolean(folioTpl?.supportsPersonDepth), false);

  const fs = require('node:fs');
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'legacy-studio.html'), 'utf8');
  for (const qualityVal of ['original', '4k', '1080p', '720p', '480p', '360p']) {
    assert.ok(html.includes(`value="${qualityVal}"`), `Missing CapCut export quality tier: ${qualityVal}`);
  }
  for (const wordAnim of ['word_spring', 'word_pill_slide', 'word_blur_reveal', 'word_underline_sweep']) {
    assert.ok(html.includes(`value="${wordAnim}"`), `Missing word-level animation preset: ${wordAnim}`);
  }
});

test('timeline.js computeWaveformPeaksFromSamples extracts normalized audio peaks without fake flat bars', () => {
  const { computeWaveformPeaksFromSamples } = require(path.join(jsDir, 'timeline.js'));
  const samples = new Float32Array([0, 0.25, -0.5, 0.9, -0.1, 0.4, -0.8, 0.2]);
  const peaks = computeWaveformPeaksFromSamples(samples, 4);
  assert.equal(peaks.length, 4);
  assert.ok(peaks[1] > peaks[0]);
  assert.ok(peaks[3] > 0.5);
});

test('export.js getActiveRenderLayers returns ALL overlapping active captions + text layers sorted by track/zOrder and mask behind/front', () => {
  const { getActiveRenderLayers } = require(path.join(jsDir, 'export.js'));
  const project = {
    personMaskEnabled: true,
    captionTracks: [
      { id: 'V1', kind: 'video', visible: true },
      { id: 'A1', kind: 'audio', visible: true },
      { id: 'C1', kind: 'caption', visible: true },
      { id: 'T1', kind: 'text', visible: true },
      { id: 'T2', kind: 'text', visible: true },
      { id: 'T3', kind: 'text', visible: false }
    ],
    captions: [
      { id: 'c1', trackId: 'C1', start: 1.0, end: 4.0, text: 'Cap 1', behindPerson: true },
      { id: 'c2', trackId: 'C1', start: 2.0, end: 5.0, text: 'Cap 2 Overlap', behindPerson: false }
    ],
    textLayers: [
      { id: 't_t2', trackId: 'T2', zOrder: 1, start: 0.5, end: 4.5, text: 'Top Text', behindPerson: false },
      { id: 't_t1', trackId: 'T1', zOrder: 1, start: 1.5, end: 3.5, text: 'Lower Text', behindPerson: false },
      { id: 't_hidden', trackId: 'T3', zOrder: 9, start: 0, end: 10, text: 'Hidden Layer', behindPerson: false }
    ]
  };

  const res = getActiveRenderLayers(project, 2.5);
  assert.equal(res.all.length, 4);
  assert.equal(res.all.some(l => l.item.id === 't_hidden'), false);
  // Ordering: captions first (C1), then T1, then T2 (drawn on top)
  assert.equal(res.all[0].itemType, 'caption');
  assert.equal(res.all[1].itemType, 'caption');
  assert.equal(res.all[2].item.id, 't_t1');
  assert.equal(res.all[3].item.id, 't_t2');
  assert.deepEqual(res.behind.map(l => l.item.id), ['c1']);
  assert.deepEqual(res.front.map(l => l.item.id), ['c2', 't_t1', 't_t2']);
});

test('export.js scales captions consistently by short-edge across 16:9 and 9:16 without overflowing frame edges', () => {
  const prevDoc = global.document;
  global.document = { getElementById: () => null };
  try {
  const { VideoExporter } = require(path.join(jsDir, 'export.js'));
  const exporter = new VideoExporter();
  const makeMockCtx = () => {
    const calls = [];
    return {
      calls,
      font: '800 32px sans-serif',
      textAlign: 'center',
      textBaseline: 'middle',
      fillStyle: '#fff',
      strokeStyle: '#000',
      lineWidth: 2,
      globalAlpha: 1,
      shadowColor: 'transparent',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      save() {},
      restore() {},
      translate() {},
      rotate() {},
      scale() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      closePath() {},
      fill() {},
      stroke() {},
      measureText(txt) {
        const pxMatch = String(this.font).match(/(\d+(?:\.\d+)?)px/);
        const sz = pxMatch ? Number(pxMatch[1]) : 32;
        return { width: String(txt || '').length * (sz * 0.55) };
      },
      fillText(txt, x, y) { calls.push({ font: this.font, txt, x, y }); },
      strokeText() {}
    };
  };

  const sampleCap = { id: 'c_fit', start: 0, end: 3, text: 'Consistent Caption', fontSize: 32, x: 50, y: 70, animation: 'none', hasBubble: false };
  const ctx169 = makeMockCtx();
  exporter.renderCaptionToCanvas(ctx169, sampleCap, 1.0, 'original', 1920, 1080);
  const ctx916 = makeMockCtx();
  exporter.renderCaptionToCanvas(ctx916, sampleCap, 1.0, 'original', 1080, 1920);

  const font169 = Number(ctx169.calls[0].font.match(/(\d+(?:\.\d+)?)px/)[1]);
  const font916 = Number(ctx916.calls[0].font.match(/(\d+(?:\.\d+)?)px/)[1]);
  assert.equal(font169, font916);
  assert.equal(font169, 48);

  // Left-aligned caption near right boundary clamps strictly inside frame width
  const ctxRight = makeMockCtx();
  exporter.renderCaptionToCanvas(ctxRight, {
    id: 'c_edge', start: 0, end: 3, text: 'Never Exit Frame', fontSize: 36, x: 96, y: 95, textAlign: 'left', animation: 'none'
  }, 1.0, 'original', 1080, 1920);
  assert.ok(ctxRight.calls[0].x < 1080 - 150, `Expected left-aligned caption to clamp inside right edge, got x=${ctxRight.calls[0].x}`);
  assert.ok(ctxRight.calls[0].y < 1920 - 40, `Expected low caption to clamp inside bottom edge, got y=${ctxRight.calls[0].y}`);
  } finally {
    global.document = prevDoc;
  }
});
