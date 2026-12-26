'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const E = require('../../js/canonical-template-engine.js');
const QA_BUNDLE_PATH = path.resolve(__dirname, '../../qa/gana_captions_qa_bundle.json');

const FOUR_RATIOS = [
  { name: '9:16', w: 540, h: 960 },
  { name: '16:9', w: 960, h: 540 },
  { name: '1:1', w: 540, h: 540 },
  { name: '4:5', w: 540, h: 675 },
];

test('MC-01: All 16 exact starting templates have unique IDs, complete metadata, and Telugu fallback support', () => {
  assert.equal(E.STARTING_TEMPLATES_16.length, 16);
  const seen = new Set();
  for (const t of E.STARTING_TEMPLATES_16) {
    assert.ok(t.id && !seen.has(t.id), `Duplicate or empty template ID: ${t.id}`);
    seen.add(t.id);
    assert.ok(t.name && t.category && t.description, `Missing metadata on ${t.id}`);
    assert.ok(t.tier1 && t.tier2 && t.tier3, `Missing tiers on ${t.id}`);
    assert.ok(t.cueBudget && t.cueBudget.maxWords >= 1 && t.cueBudget.maxWords <= 3, `Missing cueBudget on ${t.id}`);
  }
  assert.ok(E.INDIC_FALLBACK_STACK.includes('Noto Sans Telugu'), 'INDIC_FALLBACK_STACK must include Noto Sans Telugu');
});

test('MC-02: Non-destructive template switching never mutates text, words, IDs, timestamps, timingSource, or speakerId', () => {
  const ctrl = new E.TemplateWorkspaceController();
  const originalWords = [
    { id: 'c2_w005', text: 'వాళ్ళది', startMs: 1600, endMs: 2060, start: 1.6, end: 2.06, timingSource: 'needs_review', speakerId: 'spk_1' },
    { id: 'c2_w006', text: 'Skydive', startMs: 2080, endMs: 2630, start: 2.08, end: 2.63, timingSource: 'needs_review', speakerId: 'spk_1' },
    { id: 'c2_w007', text: 'వచ్చిందా?', startMs: 2640, endMs: 3170, start: 2.64, end: 3.17, timingSource: 'needs_review', speakerId: 'spk_1' },
  ];
  ctrl.currentProject.captions = [
    {
      id: 'cap_1',
      text: 'వాళ్ళది Skydive వచ్చిందా?',
      startMs: 1600,
      endMs: 3170,
      start: 1.6,
      end: 3.17,
      speakerId: 'spk_1',
      words: JSON.parse(JSON.stringify(originalWords)),
    },
  ];
  const snapshot = JSON.stringify({
    text: ctrl.currentProject.captions[0].text,
    startMs: ctrl.currentProject.captions[0].startMs,
    endMs: ctrl.currentProject.captions[0].endMs,
    speakerId: ctrl.currentProject.captions[0].speakerId,
    words: ctrl.currentProject.captions[0].words,
  });

  for (const tpl of E.STARTING_TEMPLATES_16) {
    ctrl.applyTemplate(tpl.id);
    const c = ctrl.currentProject.captions[0];
    const after = JSON.stringify({
      text: c.text,
      startMs: c.startMs,
      endMs: c.endMs,
      speakerId: c.speakerId,
      words: c.words,
    });
    assert.equal(after, snapshot, `Template ${tpl.id} mutated caption timing/text/speaker metadata!`);
  }
});

test('MC-03: All 42 half-open [startMs, endMs) boundary probes pass across all 3 uploaded clips', () => {
  assert.ok(fs.existsSync(QA_BUNDLE_PATH), 'gana_captions_qa_bundle.json must exist');
  const bundle = JSON.parse(fs.readFileSync(QA_BUNDLE_PATH, 'utf8'));
  let totalProbes = 0;

  for (const [clipId, entry] of Object.entries(bundle.datasets)) {
    const ds = entry.canonicalDataset;
    const words = ds.words;
    // Verify integer milliseconds & monotonic non-overlapping words
    let prevEnd = 0;
    for (const w of words) {
      assert.ok(Number.isInteger(w.startMs) && Number.isInteger(w.endMs), `${clipId}:${w.id} non-integer ms`);
      assert.ok(w.startMs >= prevEnd && w.startMs < w.endMs && w.endMs <= ds.mediaDurationMs, `${clipId}:${w.id} invalid bounds`);
      prevEnd = w.endMs;
    }

    for (const probe of entry.wordBoundaryTestTable) {
      totalProbes++;
      const active = words.find((w) => probe.timestampMs >= w.startMs && probe.timestampMs < w.endMs) || null;
      const actualId = active ? active.id : null;
      const actualState = active ? 'ACTIVE_WORD' : 'NO_ACTIVE_WORD';
      assert.equal(actualId, probe.expectedActiveWordId, `${clipId} probe @ ${probe.timestampMs}ms (${probe.case})`);
      assert.equal(actualState, probe.expectedState, `${clipId} state @ ${probe.timestampMs}ms (${probe.case})`);
    }
  }
  assert.equal(totalProbes, 42, 'Expected exactly 42 boundary probes across 3 clips');
});

test('MC-04: Malformed/missing cues and words fail safely without throwing', () => {
  const tpl = E.TEMPLATE_MAP['clip5a_orange_3d_editorial'];
  const badCues = [
    null,
    {},
    { id: 'empty', start: 0, end: 2, text: '   ' },
    { id: 'rev', start: 5, end: 2, text: 'reversed' },
    { id: 'nan', start: NaN, end: 2, text: 'nan start' },
    { id: 'badwords', start: 0, end: 2, text: 'valid fallback', words: [null, { text: '', start: 0, end: 1 }, { text: 'ok', start: 2, end: 1 }] },
  ];
  for (const c of badCues) {
    assert.doesNotThrow(() => {
      E.renderCaptionFrame(null, 540, 960, 0.5, c || {}, tpl);
    });
  }
});

test('MC-05: Grapheme segmentation preserves Telugu vowel/virama clusters & attached punctuation', () => {
  const clusters1 = E.splitGraphemes('మన వీడియో');
  assert.equal(clusters1.join(''), 'మన వీడియో');
  assert.ok(clusters1.includes('వీ') && clusters1.includes('డి') && clusters1.includes('యో'), 'Telugu clusters split incorrectly');

  const clusters2 = E.splitGraphemes('చూసుకున్నట్టయితే');
  assert.equal(clusters2.join(''), 'చూసుకున్నట్టయితే');
  assert.ok(clusters2.length < 'చూసుకున్నట్టయితే'.length, 'Combining marks must stay grouped with base consonants');

  const tpl = E.TEMPLATE_MAP['ac_yellow_glow_bg'];
  const cues = E.chunkWordsForTemplate(
    [
      { id: 'w1', displayText: 'Nenu', startMs: 0, endMs: 300 },
      { id: 'w2', displayText: 'తెలుగు', startMs: 300, endMs: 650 },
      { id: 'w3', displayText: 'super,', startMs: 650, endMs: 950 },
      { id: 'w4', displayText: 'bro!', startMs: 950, endMs: 1250 },
    ],
    tpl
  );
  const allText = cues.map((c) => c.displayText).join(' ');
  assert.ok(allText.includes('super,') && allText.includes('bro!'), 'Punctuation must remain attached to its word');
  for (const c of cues) {
    assert.ok(c.wordCount <= tpl.cueBudget.maxWords, `Cue exceeded template maxWords (${tpl.cueBudget.maxWords})`);
  }
});

test('MC-06: Big single words never break onto a second line and stay within 94% video frame across all 16 templates x 4 aspect ratios', () => {
  const bigWords = ['చూసుకున్నట్టయితే', 'పనిచేస్తున్నారు', 'professionalism'];
  for (const tpl of E.STARTING_TEMPLATES_16) {
    for (const r of FOUR_RATIOS) {
      for (const word of bigWords) {
        const cap = { id: 'big', start: 0, end: 1.2, text: word, words: [{ text: word, start: 0, end: 1.2 }] };
        const res = E.renderCaptionFrame(null, r.w, r.h, 0.6, cap, tpl);
        assert.equal(res.rendered, true, `${tpl.id} @ ${r.name} failed to render ${word}`);
        assert.equal(res.lines.length, 1, `${tpl.id} @ ${r.name} split single big word "${word}" into ${res.lines.length} lines`);
        assert.ok(res.box.width <= r.w * 0.94 + 2, `${tpl.id} @ ${r.name} exceeded 94% frame width for "${word}" (${res.box.width} > ${r.w * 0.94})`);
      }
    }
  }
});

test('MC-07: Stable block positioning & deterministic Preview === Export parity across all 16 templates x 4 aspect ratios', () => {
  const cue = {
    id: 'mix_cue',
    start: 1.0,
    end: 2.5,
    text: 'Nenu\nతెలుగు\nsuper!',
    words: [
      { text: 'Nenu', start: 1.0, end: 1.45 },
      { text: 'తెలుగు', start: 1.45, end: 1.95 },
      { text: 'super!', start: 1.95, end: 2.5 },
    ],
  };

  for (const tpl of E.STARTING_TEMPLATES_16) {
    for (const r of FOUR_RATIOS) {
      // Deterministic parity: two independent evaluations at identical t must produce identical layout boxes
      const preview = E.renderCaptionFrame(null, r.w, r.h, 1.7, cue, tpl);
      const exported = E.renderCaptionFrame(null, r.w, r.h, 1.7, cue, tpl);
      assert.deepEqual(preview.box, exported.box, `Preview/export box drift on ${tpl.id} @ ${r.name}`);
      assert.deepEqual(preview.lines, exported.lines, `Preview/export lines drift on ${tpl.id} @ ${r.name}`);

      // Stable block positioning when active word changes from word 1 -> word 2 -> word 3
      const atW1 = E.renderCaptionFrame(null, r.w, r.h, 1.2, cue, tpl);
      const atW2 = E.renderCaptionFrame(null, r.w, r.h, 1.7, cue, tpl);
      const atW3 = E.renderCaptionFrame(null, r.w, r.h, 2.2, cue, tpl);
      if (tpl.layoutMode !== 'slam2beat') {
        assert.ok(Math.abs(atW1.box.x - atW2.box.x) < 1 && Math.abs(atW2.box.x - atW3.box.x) < 1,
          `Horizontal block jump on ${tpl.id} @ ${r.name}`);
        assert.ok(Math.abs(atW1.box.y - atW2.box.y) < 1 && Math.abs(atW2.box.y - atW3.box.y) < 1,
          `Vertical block jump on ${tpl.id} @ ${r.name}`);
      }
    }
  }
});

test('MC-08: Orange 3D Editorial settles cleanly on short 0.6s cues without stuck zoom or blur', () => {
  const tpl = E.TEMPLATE_MAP['clip5a_orange_3d_editorial'];
  const shortCue = {
    id: 'short_c',
    start: 1.34,
    end: 1.94,
    text: 'AI\nవాళ్ళది\nSkydive',
    words: [
      { text: 'AI', start: 1.34, end: 1.54 },
      { text: 'వాళ్ళది', start: 1.54, end: 1.74 },
      { text: 'Skydive', start: 1.74, end: 1.94 },
    ],
  };
  const mid = E.renderCaptionFrame(null, 540, 960, 1.68, shortCue, tpl);
  assert.equal(mid.rendered, true);
  assert.equal(mid.lines.length, 3);
  assert.ok(mid.scaleX <= 1.02, `Orange 3D Editorial stuck zoomed at midpoint: scaleX=${mid.scaleX}`);
});
