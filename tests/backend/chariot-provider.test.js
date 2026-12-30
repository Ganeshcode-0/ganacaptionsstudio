'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');
const { ChariotProvider } = require('../../backend/src/providers/chariot/chariot-provider');
const { ProviderError } = require('../../backend/src/errors/app-errors');

function jsonResponse(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(payload) };
}

test('Chariot-1-ASR file adapter sends model/style settings and normalizes estimated word timings', async () => {
  let requestUrl = '';
  let requestHeaders = {};
  let requestBody = '';
  const provider = new ChariotProvider({
    apiKey: 'chariot-test-secret',
    baseUrl: 'https://mock.chariot.test',
    maxRetries: 0,
    fetchImpl: async (url, options = {}) => {
      requestUrl = String(url);
      requestHeaders = options.headers || {};
      requestBody = Buffer.isBuffer(options.body) ? options.body.toString('utf8') : String(options.body || '');
      return jsonResponse({
        model_type: 'chariot-1-asr-realtime',
        request_id: 'req-test-1',
        text: 'నమస్కారం bro',
        duration: 1.6,
        words: [
          { text: 'నమస్కారం', start: 0.12, end: 0.74 },
          { text: 'bro', start: 0.79, end: 1.12 }
        ]
      });
    }
  });

  const result = await provider.transcribe(Buffer.from('RIFF....WAVEfmt '), {
    language: 'te',
    scriptMode: 'tenglish',
    model: 'chariot-1-asr-realtime',
    durationSec: 1.6,
    mimeType: 'audio/wav'
  });

  assert.equal(requestUrl, 'https://mock.chariot.test/v1/asr/transcribe');
  assert.equal(requestHeaders['chariotai-api-key'], 'chariot-test-secret');
  assert.match(requestBody, /name="model_type"[\s\S]*?chariot-1-asr-realtime/);
  assert.match(requestBody, /name="mode"[\s\S]*?high_accuracy/);
  assert.match(requestBody, /name="style"[\s\S]*?codemix/);
  assert.match(requestBody, /name="include_timestamps"[\s\S]*?true/);
  assert.match(requestBody, /name="language"[\s\S]*?te/);
  assert.match(requestBody, /name="input_audio_file"/);
  assert.equal(result.provider, 'chariot');
  assert.equal(result.model, 'chariot-1-asr-realtime');
  assert.equal(result.timing_source, 'estimated');
  assert.match(result.timing_note, /estimated word boundaries/);
  assert.equal(result.segments[0].words.length, 2);
  assert.equal(result.segments[0].words[0].word, 'నమస్కారం');
  assert.equal(result.segments[0].words[0].start, 0.12);
  assert.equal(result.segments[0].words[0].timing_source, 'estimated');
});

test('Chariot testConnection does not submit a billable test audio clip', async () => {
  const provider = new ChariotProvider({ apiKey: 'chariot-test-secret' });
  const status = await provider.testConnection();
  assert.equal(status.configured, true);
  assert.equal(status.status, 'configured_unverified');
  assert.equal(status.success, false);
});

test('Chariot authentication errors become provider authentication errors', async () => {
  const provider = new ChariotProvider({
    apiKey: 'bad-key',
    maxRetries: 0,
    fetchImpl: async () => jsonResponse({ message: 'Invalid API key' }, 401)
  });
  await assert.rejects(
    provider.transcribe(Buffer.from('audio'), { language: 'te' }),
    error => error instanceof ProviderError && error.code === 'PROVIDER_AUTH_FAILED'
  );
});

test('Chariot adapter remains available internally but only ElevenLabs is listed for every plan', () => {
  const registry = createProviderRegistry({
    providers: { elevenlabsApiKey: 'elevenlabs-test', chariotApiKey: 'chariot-test-secret', groqApiKey: 'groq-test-secret' }
  });
  assert.equal(registry.get('chariot').isConfigured(), true);
  for (const planCode of ['free', 'creator', 'pro', 'agency', 'agency_plus', 'team']) {
    const options = registry.listTranscriptionOptions({ planCode });
    assert.deepEqual(options.map(item => item.id), ['elevenlabs']);
    assert.equal(options[0].planAllowed, true);
  }
});

  const registry = createProviderRegistry({
    providers: { chariotApiKey: 'chariot-test-secret', groqApiKey: 'groq-test-secret' }
  });
  const free = registry.listTranscriptionOptions({ planCode: 'free' });
  const paid = registry.listTranscriptionOptions({ planCode: 'pro' });
  assert.equal(free.find(item => item.id === 'chariot').planAllowed, false);
  assert.equal(paid.find(item => item.id === 'chariot').planAllowed, true);
  assert.equal(paid.some(item => item.id === 'sarvam'), false);
});
