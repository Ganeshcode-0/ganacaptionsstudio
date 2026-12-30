'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const jsDir = path.resolve(__dirname, '../../js');
const { TransliterationEngine, transliterationEngine } = require(path.join(jsDir, 'transliteration.js'));
const { TranscriptionService } = require(path.join(jsDir, 'transcription.js'));

test('js/transcription.js normalizers populate per-word textTenglish/romanized without fabricating timings', () => {
  globalThis.transliterationEngine = transliterationEngine;
  const svc = new TranscriptionService();

  // 1. Groq: populates per-word textTenglish & romanized, drops words with non-finite timings
  const groqCaps = svc.normalizeGroq({
    segments: [{
      start: 0,
      end: 2.0,
      text: 'స్టూడియోతో వీడియో',
      words: [
        { id: 'groq_w1', word: 'స్టూడియోతో', start: 0.1, end: 0.9, timing_source: 'asr_word' },
        { word: 'వీడియో', start: 1.0, end: 1.8, timing_source: 'asr_word' },
        { word: 'broken', start: 'NaN', end: 2.0 }
      ]
    }]
  }, 'te');
  assert.equal(groqCaps.length, 1);
  assert.equal(groqCaps[0].words.length, 2);
  assert.equal(groqCaps[0].words[0].id, 'groq_w1');
  assert.equal(groqCaps[0].words[0].textTenglish, 'Studio tho');
  assert.equal(groqCaps[0].words[0].romanized, 'Studio tho');
  assert.equal(groqCaps[0].words[0].timingSource, 'asr_word');
  assert.equal(groqCaps[0].words[0].timing_source, 'asr_word');
  assert.equal(groqCaps[0].words[0].start, 0.1);
  assert.equal(groqCaps[0].words[0].end, 0.9);
  assert.equal(groqCaps[0].words[1].textTenglish, 'video');

  // 2. ElevenLabs: populates per-word textTenglish & romanized
  const elevenCaps = svc.normalizeElevenLabs({
    words: [
      { id: 'el_w1', text: 'పేజీని', type: 'word', start: 0.2, end: 0.8 },
      { text: 'ఫాలో', type: 'word', start: 0.9, end: 1.4 }
    ]
  }, 'te');
  assert.equal(elevenCaps.length, 1);
  assert.equal(elevenCaps[0].words.length, 2);
  assert.equal(elevenCaps[0].words[0].id, 'el_w1');
  assert.equal(elevenCaps[0].words[0].textTenglish, 'page ni');
  assert.equal(elevenCaps[0].words[0].timingSource, 'asr_word');
  assert.equal(elevenCaps[0].words[0].timing_source, 'asr_word');
  assert.equal(elevenCaps[0].words[1].textTenglish, 'follow');
  assert.equal(elevenCaps[0].textTenglish, 'page ni follow');

  // 3. Sarvam: supports parallel-array timestamps and populates per-word textTenglish
  const sarvamCaps = svc.normalizeSarvam({
    transcript: 'నమస్కారం ఫ్రెండ్స్',
    timestamps: {
      words: ['నమస్కారం', 'ఫ్రెండ్స్'],
      start_time_seconds: [0.1, 0.8],
      end_time_seconds: [0.7, 1.5]
    }
  }, 'te');
  assert.equal(sarvamCaps.length, 1);
  assert.equal(sarvamCaps[0].words.length, 2);
  assert.equal(sarvamCaps[0].words[0].textTenglish, 'namaskaram');
  assert.equal(sarvamCaps[0].words[1].textTenglish, 'friends');
  assert.equal(sarvamCaps[0].words[0].timingSource, 'asr_word');
  assert.equal(sarvamCaps[0].words[0].timing_source, 'asr_word');

  // 4. Gemini: populates per-word textTenglish, preserves estimated provenance, never fabricates missing word timings
  const geminiCaps = svc.normalizeGemini({
    segments: [{
      start: 0,
      end: 1.5,
      text: 'గణ స్టూడియోతో',
      words: [
        { id: 'gem_1', word: 'గణ', start: 0.0, end: 0.5 },
        { id: 'gem_2', word: 'స్టూడియోతో', start: 0.6, end: 1.4 },
        { word: 'missing_time' }
      ]
    }]
  }, 'te');
  assert.equal(geminiCaps.length, 1);
  assert.equal(geminiCaps[0].timingSource, 'estimated');
  assert.equal(geminiCaps[0].words.length, 2);
  assert.equal(geminiCaps[0].words[0].id, 'gem_1');
  assert.equal(geminiCaps[0].words[0].textTenglish, 'Gana');
  assert.equal(geminiCaps[0].words[1].textTenglish, 'Studio tho');
  assert.equal(geminiCaps[0].words[1].timingSource, 'estimated');
  assert.equal(geminiCaps[0].words[1].timing_source, 'estimated');
});

test('TransliterationEngine.romanizeWords and rechunkCaptions handle 1-to-many without breaking timings', () => {
  const engine = new TransliterationEngine();
  const words = engine.romanizeWords([
    { id: 'w1', text: 'గణ', start: 0.0, end: 0.4, timingSource: 'asr_word' },
    { id: 'w2', text: 'స్టూడియోతో', start: 0.45, end: 1.1, timingSource: 'asr_word' },
    { id: 'w3', text: 'వీడియో', start: 1.15, end: 1.8, timingSource: 'asr_word' }
  ]);
  assert.equal(words[1].id, 'w2');
  assert.equal(words[1].start, 0.45);
  assert.equal(words[1].end, 1.1);
  assert.equal(words[1].textTenglish, 'Studio tho');

  const rechunked = engine.rechunkCaptions([{
    id: 'cap_1',
    start: 0.0,
    end: 1.8,
    text: 'గణ స్టూడియోతో వీడియో',
    textTenglish: 'Gana Studio tho video',
    words
  }], 2);
  assert.equal(rechunked.length, 2);
  assert.equal(rechunked[0].words[1].id, 'w2');
  assert.equal(rechunked[0].words[1].start, 0.45);
  assert.equal(rechunked[0].words[1].end, 1.1);
  assert.equal(rechunked[0].textTenglish, 'Gana Studio tho');
  assert.equal(rechunked[1].textTenglish, 'video');
});
