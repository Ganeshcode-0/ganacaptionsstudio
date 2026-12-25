'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const renderSpec = require('../../js/render-spec');
const templates = require('../../js/five-templates');

renderSpec.setTemplateSpecs(templates.getAll());

test('The Studio template catalogue contains exactly five stable, unique templates', () => {
  const all = templates.getAll();
  assert.equal(all.length, 5);
  assert.deepEqual(all.map(item => item.id), [
    'gana_clean',
    'gana_kinetic',
    'gana_editorial',
    'gana_podcast',
    'gana_cinematic_depth'
  ]);
  assert.equal(new Set(all.map(item => item.id)).size, 5);
  for (const item of all) {
    assert.equal(item.style.templateId, item.id);
    assert.ok(item.spec && typeof item.spec === 'object');
    assert.ok(item.description.length > 20);
  }
});

test('Applying a template changes presentation fields only and preserves transcript and every timing value', () => {
  const words = [
    { text: 'మన', start: 0.125, end: 0.310, startMs: 125, endMs: 310, timing_source: 'asr_word' },
    { text: 'వీడియో', start: 0.330, end: 0.780, startMs: 330, endMs: 780, timing_source: 'manual' }
  ];
  const cue = {
    id: 'cue-1',
    text: 'మన వీడియో',
    start: 0.125,
    end: 0.780,
    startMs: 125,
    endMs: 780,
    timingSource: 'asr_word',
    words
  };
  const before = JSON.parse(JSON.stringify(cue));
  templates.applyToCaption(cue, 'gana_kinetic');

  assert.equal(cue.text, before.text);
  assert.deepEqual(cue.words, before.words);
  assert.equal(cue.start, before.start);
  assert.equal(cue.end, before.end);
  assert.equal(cue.startMs, before.startMs);
  assert.equal(cue.endMs, before.endMs);
  assert.equal(cue.timingSource, before.timingSource);
  assert.equal(cue.tplId, 'gana_kinetic');
  assert.equal(cue.templateId, 'gana_kinetic');
  assert.equal(cue.ganaTemplateVersion, 1);
});

test('Legacy template IDs migrate to one of the five without changing word data', () => {
  const words = [
    { text: 'Hello', startMs: 80, endMs: 420, timing_source: 'asr_word' },
    { text: 'world', startMs: 450, endMs: 900, timing_source: 'manual' }
  ];
  const project = {
    id: 'project-1',
    captions: [
      { id: 'a', text: 'Hello world', start: 0.08, end: 0.9, startMs: 80, endMs: 900, words, tplId: 'tpl_word_by_word' },
      { id: 'b', text: 'A second cue', start: 1, end: 2, words: [], templateId: 'clip9_emerald_serif_editorial' },
      { id: 'c', text: 'A custom cue', start: 2.2, end: 2.8, words: [], templateId: 'custom_old_saved_template' }
    ]
  };
  const beforeWords = JSON.parse(JSON.stringify(project.captions[0].words));
  const result = templates.migrateProject(project);
  assert.equal(result.changed, true);
  assert.equal(result.migratedCaptions, 3);
  assert.deepEqual(project.captions.map(c => c.tplId), [
    'gana_kinetic',
    'gana_editorial',
    'gana_clean'
  ]);
  assert.deepEqual(project.captions[0].words, beforeWords);
  assert.equal(project.captions[0].startMs, 80);
  assert.equal(project.captions[0].endMs, 900);
  assert.equal(project.ganaTemplateSystemVersion, 1);

  const secondPass = templates.migrateProject(project);
  assert.equal(secondPass.changed, false);
  assert.equal(secondPass.migratedCaptions, 0);
});

test('Unknown and removed template IDs resolve safely to Gana Clean', () => {
  assert.equal(templates.resolveId('removed_template_2024'), 'gana_clean');
  assert.equal(templates.resolveId('custom_old_saved_template'), 'gana_clean');
  assert.equal(templates.resolveId('gana_podcast'), 'gana_podcast');
  assert.equal(templates.getById('does-not-exist').id, 'gana_clean');
});

test('Template-card markup is generated from the same canonical five-item catalogue', () => {
  for (const item of templates.getAll()) {
    const markup = templates.renderCardHtml(item);
    assert.ok(markup.includes('display:flex'));
    assert.ok(markup.includes('text-shadow'));
    assert.ok(markup.length > 100);
  }
});

test('Word highlight uses half-open intervals and activates the next word at a shared boundary', () => {
  const cue = {
    start: 0.1,
    end: 0.9,
    startMs: 100,
    endMs: 900,
    words: [
      { text: 'one', startMs: 100, endMs: 400 },
      { text: 'two', startMs: 400, endMs: 700 },
      { text: 'three', startMs: 700, endMs: 900 }
    ]
  };
  assert.equal(renderSpec.resolveActiveWords(cue, 399).activeIndex, 0);
  assert.equal(renderSpec.resolveActiveWords(cue, 400).activeIndex, 1);
  assert.equal(renderSpec.resolveActiveWords(cue, 700).activeIndex, 2);
  assert.equal(renderSpec.resolveActiveWords(cue, 900).activeIndex, 2);
  assert.equal(renderSpec.resolveActiveWords(cue, 901).activeIndex, -1);
});

test('There is never more than one active word even when recognizer intervals overlap', () => {
  const cue = {
    start: 0,
    end: 1,
    words: [
      { text: 'first', start: 0, end: 0.65 },
      { text: 'second', start: 0.6, end: 0.9 }
    ]
  };
  const state = renderSpec.resolveActiveWords(cue, 625);
  assert.equal(state.activeIndex, 1);
  assert.equal(state.active.length, 1);
});

test('Kinetic pop is template-specific; Clean and Editorial keep a neutral scale', () => {
  const cue = {
    start: 0,
    end: 1,
    words: [{ text: 'hello', startMs: 0, endMs: 500 }]
  };
  const clean = renderSpec.evaluateTemplateFrame(cue, templates.getById('gana_clean'), 300);
  const kinetic = renderSpec.evaluateTemplateFrame(cue, templates.getById('gana_kinetic'), 300);
  const editorial = renderSpec.evaluateTemplateFrame(cue, templates.getById('gana_editorial'), 300);
  assert.equal(clean.activeWordIndex, 0);
  assert.equal(kinetic.activeWordIndex, 0);
  assert.equal(editorial.activeWordIndex, 0);
  assert.equal(clean.wordScale, 1);
  assert.ok(kinetic.wordScale > 1);
  assert.equal(editorial.wordScale, 1);
});

test('Studio V2 only loads the five-template registry, not the retired 16+45 galleries', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(require('node:path').join(__dirname, '../../studio-v2.html'), 'utf8');
  assert.match(html, /js\/five-templates\.js/);
  assert.doesNotMatch(html, /js\/pro-templates\.js/);
  assert.doesNotMatch(html, /js\/exact-template-engine\.js/);
  assert.doesNotMatch(html, /60\+ templates/);
  assert.doesNotMatch(html, /btnSaveCustomTemplate/);
});

test('All five templates have genuinely distinct visual signatures and shared layout helpers handle Telugu/mixed text', () => {
  const signatures = new Set(templates.getAll().map(t => {
    const s = t.style;
    return [s.fontFamily, s.italic, s.uppercase, s.highlightStyle, s.bgOpacity > 0, s.behindPerson, s.textAlign].join('|');
  }));
  assert.equal(signatures.size, 5);

  const graphemes = renderSpec.segmentGraphemes('తెలుగు');
  assert.deepEqual(graphemes, ['తె', 'లు', 'గు']);

  const wrapped = renderSpec.wrapCaptionWords(
    [{ text: 'Nenu' }, { text: 'తెలుగు' }, { text: 'super,' }, { text: 'bro!' }],
    s => s.length * 14,
    180,
    2
  );
  assert.equal(wrapped.length, 2);
  assert.ok(wrapped.every(line => line.words.length >= 1));

  for (const [w, h] of [[540, 960], [960, 540], [540, 540], [540, 675]]) {
    const px = renderSpec.computeResponsiveFontSize(34, w, h);
    assert.ok(px >= 16 && px <= 72, `Unexpected font size ${px} for ${w}x${h}`);
  }
});
