'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ValidationError } = require('../../backend/src/errors/app-errors');
const { transliterationEngine } = require('../../backend/src/utils/transliteration');
const { GeminiProvider, MAX_INLINE_AUDIO_BYTES } = require('../../backend/src/providers/gemini/gemini-provider');
const { CartesiaProvider, MAX_CARTESIA_AUDIO_BYTES } = require('../../backend/src/providers/cartesia/cartesia-provider');
const { ChariotProvider, MAX_CHARIOT_AUDIO_BYTES } = require('../../backend/src/providers/chariot/chariot-provider');
const { SarvamProvider } = require('../../backend/src/providers/sarvam/sarvam-provider');
const { GnaniProvider } = require('../../backend/src/providers/gnani/gnani-provider');
const { IndicWhisperXProvider } = require('../../backend/src/providers/indic-whisperx/indic-whisperx-provider');
const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload)
  };
}

test('GeminiProvider never labels LLM-generated word boundaries as asr_word', async () => {
  const provider = new GeminiProvider({
    apiKey: 'gemini-test-key',
    maxRetries: 0,
    fetchImpl: async () => jsonResponse({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify([{
              start: 0,
              end: 1.8,
              text: 'హలో ఫ్రెండ్స్',
              textTelugu: 'హలో ఫ్రెండ్స్',
              textTenglish: 'hello friends',
              words: [
                { word: 'హలో', start: 0.0, end: 0.7 },
                { word: 'ఫ్రెండ్స్', start: 0.75, end: 1.8 }
              ]
            }])
          }]
        }
      }]
    })
  });

  const res = await provider.transcribe(Buffer.from('RIFF....WAVEfmt '), { language: 'te' });
  assert.equal(res.timing_source, 'estimated');
  assert.match(res.timing_note, /LLM-estimated/i);
  assert.equal(res.segments[0].timing_source, 'estimated');
  assert.equal(res.segments[0].words.length, 2);
  assert.ok(res.segments[0].words.every(w => w.timing_source === 'estimated'));
});

test('Backend providers are decoupled from frontend js/transliteration.js', () => {
  const providerFiles = [
    'backend/src/providers/groq/groq-provider.js',
    'backend/src/providers/deepgram/deepgram-provider.js',
    'backend/src/providers/gnani/gnani-provider.js',
    'backend/src/providers/sarvam/sarvam-provider.js'
  ];
  for (const rel of providerFiles) {
    const content = fs.readFileSync(path.resolve(__dirname, '../..', rel), 'utf8');
    assert.doesNotMatch(content, /js\/transliteration/, `${rel} must not import frontend js/transliteration.js`);
  }
});

test('Backend transliterationEngine.romanizeWords preserves IDs/timings and handles 1-to-many transliteration', () => {
  const nativeWords = [
    { id: 'w_native_1', word: 'స్టూడియోతో', start: 0.1, end: 0.9, timing_source: 'asr_word' },
    { id: 'w_native_2', word: 'పేజీని', start: 1.0, end: 1.6, timing_source: 'asr_word' }
  ];
  const romanized = transliterationEngine.romanizeWords(nativeWords);
  assert.equal(romanized.length, 2);
  assert.equal(romanized[0].id, 'w_native_1');
  assert.equal(romanized[0].start, 0.1);
  assert.equal(romanized[0].end, 0.9);
  assert.equal(romanized[0].timing_source, 'asr_word');
  assert.equal(romanized[0].textTenglish, 'Studio tho');
  assert.equal(romanized[0].romanized, 'Studio tho');
  assert.equal(romanized[1].id, 'w_native_2');
  assert.equal(romanized[1].start, 1.0);
  assert.equal(romanized[1].end, 1.6);
  assert.equal(romanized[1].textTenglish, 'page ni');
});

test('SarvamProvider sends Saaras v4 with_timestamps & mode params and normalizes words + romanization', async () => {
  let seenBody = '';
  const provider = new SarvamProvider({
    apiKey: 'sarvam-test-key',
    maxRetries: 0,
    fetchImpl: async (_url, init) => {
      seenBody = Buffer.isBuffer(init.body) ? init.body.toString('utf8') : String(init.body || '');
      return jsonResponse({
        transcript: 'స్టూడియోతో వీడియో',
        language_code: 'te-IN',
        words: [
          { text: 'స్టూడియోతో', start: 0.12, end: 0.78 },
          { text: 'వీడియో', start: 0.82, end: 1.35 }
        ]
      });
    }
  });

  const res = await provider.transcribe(Buffer.from('RIFF....WAVEfmt '), {
    language: 'te',
    mode: 'codemix'
  });

  assert.match(seenBody, /name="model"[\s\S]*?saaras:v4/);
  assert.match(seenBody, /name="mode"[\s\S]*?codemix/);
  assert.match(seenBody, /name="with_timestamps"[\s\S]*?true/);
  assert.equal(res.model, 'saaras:v4');
  assert.equal(res.mode, 'codemix');
  assert.equal(res.timing_source, 'asr_word');
  assert.equal(res.segments[0].words.length, 2);
  assert.equal(res.segments[0].words[0].textTenglish, 'Studio tho');
  assert.equal(res.segments[0].words[0].timing_source, 'asr_word');
  assert.equal(res.segments[0].words[1].textTenglish, 'video');
});

test('Cartesia (25 MB), Gemini (15 MB), and Chariot (50 MB) reject oversized unchunked uploads before network', async () => {
  let fetchCalled = false;
  const failIfCalled = async () => {
    fetchCalled = true;
    throw new Error('fetch should not be called for oversized upload');
  };

  assert.equal(MAX_CARTESIA_AUDIO_BYTES, 25 * 1024 * 1024);
  assert.equal(MAX_INLINE_AUDIO_BYTES, 15 * 1024 * 1024);
  assert.equal(MAX_CHARIOT_AUDIO_BYTES, 50 * 1024 * 1024);

  const cartesia = new CartesiaProvider({ apiKey: 'c-key', fetchImpl: failIfCalled });
  await assert.rejects(
    () => cartesia.transcribe(Buffer.alloc(MAX_CARTESIA_AUDIO_BYTES + 1)),
    err => err instanceof ValidationError && /25 MB/i.test(err.message)
  );

  const gemini = new GeminiProvider({ apiKey: 'g-key', fetchImpl: failIfCalled });
  await assert.rejects(
    () => gemini.transcribe(Buffer.alloc(MAX_INLINE_AUDIO_BYTES + 1)),
    err => err instanceof ValidationError && /exceeds/i.test(err.message)
  );

  const chariot = new ChariotProvider({ apiKey: 'ch-key', fetchImpl: failIfCalled });
  await assert.rejects(
    () => chariot.transcribe(Buffer.alloc(MAX_CHARIOT_AUDIO_BYTES + 1)),
    err => err instanceof ValidationError && /50 MB/i.test(err.message)
  );

  assert.equal(fetchCalled, false);
});

test('IndicWhisperX remains unconfigured and excluded from user catalog until sidecar URL is set', () => {
  const sidecar = new IndicWhisperXProvider({});
  assert.equal(sidecar.isConfigured(), false);
  const reg = createProviderRegistry({ providers: {} });
  const opts = reg.listTranscriptionOptions({ planCode: 'owner_admin' });
  assert.equal(opts.some(o => o.id === 'indic_whisperx'), false);
});

test('Gnani and Chariot keep estimated timing provenance clearly identified', async () => {
  const gnani = new GnaniProvider({
    apiKey: 'gn-key',
    fetchImpl: async () => jsonResponse({ transcript: 'నమస్కారం', detected_language_code: 'te-IN' })
  });
  const gnRes = await gnani.transcribe(Buffer.from('RIFF....WAVEfmt '), { language: 'te', durationSec: 1.2 });
  assert.equal(gnRes.timing_source, 'estimated');
  assert.ok(gnRes.segments[0].words.every(w => w.timing_source === 'estimated'));

  const chariot = new ChariotProvider({
    apiKey: 'ch-key',
    fetchImpl: async () => jsonResponse({
      text: 'నమస్కారం',
      duration: 1.2,
      words: [{ text: 'నమస్కారం', start: 0.1, end: 0.9 }]
    })
  });
  const chRes = await chariot.transcribe(Buffer.from('RIFF....WAVEfmt '), { language: 'te' });
  assert.equal(chRes.timing_source, 'estimated');
  assert.ok(chRes.segments[0].words.every(w => w.timing_source === 'estimated'));
});
