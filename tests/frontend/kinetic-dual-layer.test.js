'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const jsDir = path.resolve(__dirname, '..', '..', 'js');
const KineticDualLayer = require(path.join(jsDir, 'kinetic-dual-layer.js'));
const { TemplateManager } = require(path.join(jsDir, 'templates.js'));
const { ProjectStore, normalizeProjectMultiTrack } = require(path.join(jsDir, 'store.js'));
const { getActiveRenderLayers } = require(path.join(jsDir, 'export.js'));

function createStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); }
  };
}

test('KINETIC_DUAL_LAYER_REFERENCE_V1 preset registers cleanly alongside 6 core built-ins and survives store reload', async () => {
  global.localStorage = createStorage();
  const tm = new TemplateManager();
  assert.equal(tm.getAllTemplates().length, 6);

  const preset = tm.getKineticDualLayerPreset();
  assert.equal(preset.id, KineticDualLayer.KINETIC_DUAL_LAYER_PRESET_ID);
  assert.equal(preset.name, 'Kinetic Dual-Layer — Reference Match');
  assert.equal(tm.resolveTemplateId({ templateId: KineticDualLayer.KINETIC_DUAL_LAYER_PRESET_ID }), KineticDualLayer.KINETIC_DUAL_LAYER_PRESET_ID);

  // Verify persistence in ProjectStore without dropping kineticRole, kickerText, styleLocked, or hasMotionStreak
  const store = new ProjectStore({ storage: global.localStorage });
  const words = [
    { text: 'Being', start: 0.1, end: 0.35, confidence: 0.96 },
    { text: 'a', start: 0.35, end: 0.5, confidence: 0.94 },
    { text: 'luxury', start: 0.5, end: 0.9, confidence: 0.98 },
    { text: 'agent', start: 0.9, end: 1.35, confidence: 0.97 },
    { text: 'worth', start: 1.4, end: 1.75, confidence: 0.95 },
    { text: '$1M', start: 1.75, end: 2.3, confidence: 0.99 }
  ];
  const built = KineticDualLayer.buildKineticDualLayerTimeline(words);
  const proj = await store.createProject({
    title: 'Kinetic Persistence Test',
    captions: built.captions,
    textLayers: built.emphasisOverlays
  });
  store.updateCurrentProject({ activeStylePresetId: KineticDualLayer.KINETIC_DUAL_LAYER_PRESET_ID }, false);

  const reloadedStore = new ProjectStore({ storage: global.localStorage });
  const reloaded = normalizeProjectMultiTrack(reloadedStore.getProject(proj.id));
  assert.equal(reloaded.activeStylePresetId, 'KINETIC_DUAL_LAYER_REFERENCE_V1');
  assert.ok(reloaded.captions.length >= 1);
  assert.ok(reloaded.textLayers.length >= 1);
  assert.ok(reloaded.textLayers.some(t => t.kineticRole === 'callout' && t.text === '$1M'));
});

test('Test 1 & 2: Different voice-overs & lengths keep consistent 3-layer identity without duplicating words', () => {
  const voiceOverA = [
    { text: 'Selling', start: 0.2, end: 0.6 },
    { text: 'your', start: 0.6, end: 0.8 },
    { text: 'home', start: 0.8, end: 1.2 },
    { text: 'for', start: 1.2, end: 1.4 },
    { text: '$300K', start: 1.4, end: 2.1 },
    { text: 'requires', start: 2.2, end: 2.7 },
    { text: 'strategic', start: 2.7, end: 3.3 },
    { text: 'marketing', start: 3.3, end: 3.9 }
  ];
  const shortVoiceOverB = [
    { text: 'Never', start: 0.1, end: 0.45 },
    { text: 'stop', start: 0.45, end: 0.85 },
    { text: 'creating', start: 0.85, end: 1.4 }
  ];

  const resA = KineticDualLayer.buildKineticDualLayerTimeline(voiceOverA);
  const resB = KineticDualLayer.buildKineticDualLayerTimeline(shortVoiceOverB);

  // Different words, identical reusable visual rules
  assert.notEqual(
    resA.emphasisOverlays.map(e => e.text).join(' '),
    resB.emphasisOverlays.map(e => e.text).join(' ')
  );
  assert.ok(resA.captions.every(c => c.fontStyle === 'italic' && c.color === '#F5F5F5' && c.hasBubble === false));
  assert.ok(resB.captions.every(c => c.fontStyle === 'italic' && c.color === '#F5F5F5' && c.hasBubble === false));
  assert.equal(Object.keys(KineticDualLayer.KINETIC_ROLE_PRESETS || {}).length, 10);
  assert.ok(resA.emphasisOverlays.some(e => e.kineticRole === 'callout' && e.text === '$300K'));
  assert.ok(resB.emphasisOverlays.length >= 1);

  // Adjacent emphasis items never receive identical consecutive accent color
  for (let i = 1; i < resA.emphasisOverlays.length; i++) {
    assert.notEqual(resA.emphasisOverlays[i].color, resA.emphasisOverlays[i - 1].color);
  }
});

test('Test 3 & 4: Number callouts never invent absent values and Telugu/Hindi text preserves original script', () => {
  const noNumbers = [
    { text: 'Always', start: 0.2, end: 0.6 },
    { text: 'focus', start: 0.6, end: 1.0 },
    { text: 'on', start: 1.0, end: 1.2 },
    { text: 'attention', start: 1.2, end: 1.8 }
  ];
  const resNoNum = KineticDualLayer.buildKineticDualLayerTimeline(noNumbers);
  assert.equal(resNoNum.emphasisOverlays.some(o => o.semanticCategory === 'money_callout'), false);

  const teluguSpeech = [
    { text: 'ఈ', start: 0.1, end: 0.3 },
    { text: 'ఇల్లు', start: 0.3, end: 0.7 },
    { text: 'ధర', start: 0.7, end: 1.1 },
    { text: '₹25,000', start: 1.1, end: 1.8 },
    { text: 'కాదు', start: 1.9, end: 2.3 }
  ];
  const resTe = KineticDualLayer.buildKineticDualLayerTimeline(teluguSpeech);
  const allText = [...resTe.captions, ...resTe.emphasisOverlays].map(x => x.text).join(' ');
  assert.ok(allText.includes('₹25,000'));
  assert.ok(allText.includes('ఇల్లు') || allText.includes('ధర') || allText.includes('ఈ'));
  assert.ok(resTe.captions[0].fontFamily.includes('Noto Sans Telugu'));
});

test('Test 5: Script forced alignment & SRT verification preserve exact script words and flag low confidence', () => {
  const script = 'Being a luxury agent is not about the listing.';
  const asrWords = [
    { text: 'being', start: 0.1, end: 0.35, confidence: 0.95 },
    { text: 'a', start: 0.35, end: 0.48, confidence: 0.92 },
    { text: 'luxury', start: 0.5, end: 0.9, confidence: 0.96 },
    { text: 'agent', start: 0.92, end: 1.32, confidence: 0.97 },
    { text: 'is', start: 1.35, end: 1.5, confidence: 0.91 },
    // Missing 'not' and low-confidence 'listing'
    { text: 'about', start: 1.8, end: 2.1, confidence: 0.88 },
    { text: 'the', start: 2.1, end: 2.25, confidence: 0.9 },
    { text: 'listing', start: 2.28, end: 2.85, confidence: 0.45 }
  ];

  const aligned = KineticDualLayer.alignScriptToWordTimeline(script, asrWords);
  assert.equal(aligned.map(w => w.text).join(' '), script);
  const notToken = aligned.find(w => w.text === 'not');
  const listingToken = aligned.find(w => w.text === 'listing.');
  assert.ok(notToken && notToken.needsReview === true);
  assert.ok(listingToken && listingToken.needsReview === true);

  const srtVerified = KineticDualLayer.verifySrtAgainstAudio([
    { start: 0.5, end: 2.0, text: 'First line!' },
    { start: 1.5, end: 3.0, text: 'Overlapping second line' }
  ]);
  assert.ok(srtVerified.length >= 4);
  for (let i = 1; i < srtVerified.length; i++) {
    assert.ok(srtVerified[i].start >= srtVerified[i - 1].start);
  }
});

test('Test 6 & 7: Subject/face avoidance, fitTextToMaxWidth wrapping, role conversion, and styleLock preservation', () => {
  const faceZone = [{ xPct: 30, yPct: 16, wPct: 40, hPct: 24 }];
  const placement = KineticDualLayer.computeKineticPlacement({
    role: 'emphasis',
    index: 0,
    text: 'STRATEGIC',
    protectedZones: faceZone
  });
  // Upper zone (26%) overlaps faceZone (16..40%), so placement shifts clear of face
  assert.ok(placement.y >= 46 || placement.y <= 15);

  const fitted = KineticDualLayer.fitTextToMaxWidth(null, 'LUXURY REAL ESTATE AGENT', {
    preferredFontSize: 96,
    maxWidthPx: 420,
    maxLines: 2
  });
  assert.ok(fitted.lines.length <= 2);
  assert.ok(fitted.fontSize < 96);

  const project = {
    alignedWords: [
      { text: 'Selling', start: 0.1, end: 0.5 },
      { text: 'this', start: 0.5, end: 0.7 },
      { text: 'home', start: 0.7, end: 1.1 }
    ],
    captions: [{ id: 'locked_sup', start: 0.1, end: 0.5, text: 'Custom locked', styleLocked: true, color: '#5DC3D9' }],
    textLayers: [{ id: 'locked_emp', start: 0.7, end: 1.1, text: 'HOME', kineticRole: 'emphasis', styleLocked: true, color: '#F6B837' }]
  };
  const regen = KineticDualLayer.regenerateEmphasisPreservingTranscript(project);
  assert.ok(regen.captions.some(c => c.id === 'locked_sup' && c.color === '#5DC3D9'));
  assert.ok(regen.textLayers.some(t => t.id === 'locked_emp' && t.color === '#F6B837'));

  const built = KineticDualLayer.buildKineticDualLayerTimeline(project.alignedWords);
  const firstEmp = built.emphasisOverlays[0];
  assert.ok(firstEmp && firstEmp.behindPerson === true);
  const layerRender = getActiveRenderLayers({
    personMaskEnabled: true,
    captionTracks: [
      { id: 'C1', kind: 'caption', visible: true },
      { id: 'T1', kind: 'text', visible: true },
      { id: 'T2', kind: 'text', visible: true }
    ],
    captions: built.captions,
    textLayers: built.emphasisOverlays
  }, firstEmp.start + 0.05);
  assert.ok(layerRender.all.length >= 1);
  assert.ok(layerRender.behind.some(l => l.item.behindPerson === true));
});
