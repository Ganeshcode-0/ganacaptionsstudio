'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');
const { GnaniProvider } = require('../../backend/src/providers/gnani/gnani-provider');
const { ChariotProvider } = require('../../backend/src/providers/chariot/chariot-provider');
const { Gemini35TranscribeProvider, parseDurationSeconds } = require('../../backend/src/providers/gemini35/gemini35-transcribe-provider');
const { loadAndValidateEnv } = require('../../backend/src/config/env');
const { InMemoryEntitlementStore, EntitlementService } = require('../../backend/src/billing/entitlement-service');

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload),
    json: async () => payload
  };
}

test('Free ASR allowlist defaults preserve Groq/Deepgram and block unapproved APIs', () => {
  const env = loadAndValidateEnv({ NODE_ENV: 'test' }, { mode: 'test' });
  assert.deepEqual(env.freeAsrProviderAllowlist, ['groq', 'deepgram']);

  const registry = createProviderRegistry({
    providers: { groqApiKey: 'groq-test', cartesiaApiKey: 'cartesia-test' }
  });
  assert.deepEqual(registry.freePlanAllowlist(), ['groq', 'deepgram']);
  assert.equal(
    registry.selectForPlan({ planCode: 'free', requestedProvider: 'auto', language: 'te' }).primary.name,
    'groq'
  );
  assert.throws(
    () => registry.selectForPlan({ planCode: 'free', requestedProvider: 'cartesia', language: 'te' }),
    /not enabled for the Free plan/
  );
});

test('Free ASR allowlist enables owner-approved providers in configured priority order', () => {
  const registry = createProviderRegistry({
    providers: {
      cartesiaApiKey: 'cartesia-test',
      groqApiKey: 'groq-test',
      chariotApiKey: 'chariot-test'
    },
    freePlanProviderAllowlist: ['cartesia', 'chariot', 'groq'],
    freePlanProviderPriority: ['chariot', 'cartesia', 'groq']
  });

  const selected = registry.selectForPlan({
    planCode: 'free',
    requestedProvider: 'auto',
    language: 'te'
  });
  assert.equal(selected.primary.name, 'chariot');
  assert.deepEqual(selected.fallbacks.map(p => p.name), ['cartesia', 'groq']);
  assert.throws(
    () => registry.selectForPlan({ planCode: 'free', requestedProvider: 'sarvam', language: 'te' }),
    /not enabled for the Free plan/
  );
});

test('Pro Creator routes to Sarvam while Free provider allowlist does not expose it', () => {
  const registry = createProviderRegistry({
    providers: { sarvamApiKey: 'sarvam-test', groqApiKey: 'groq-test' }
  });
  assert.throws(
    () => registry.selectForPlan({ planCode: 'free', requestedProvider: 'sarvam', language: 'te' }),
    /not enabled for the Free plan/
  );
  assert.equal(
    registry.selectForPlan({ planCode: 'pro_creator', requestedProvider: 'auto', language: 'te' }).primary.name,
    'sarvam'
  );
});

test('Gnani is excluded from automatic caption routing but remains explicitly selectable', () => {
  const registry = createProviderRegistry({
    providers: {
      gnaniApiKey: 'gnani-test',
      chariotApiKey: 'chariot-test',
      groqApiKey: 'groq-test'
    },
    freePlanProviderAllowlist: ['gnani', 'chariot', 'groq'],
    freePlanProviderPriority: ['gnani', 'chariot', 'groq']
  });
  const automatic = registry.selectForPlan({
    planCode: 'free',
    requestedProvider: 'auto',
    language: 'te'
  });
  assert.equal(automatic.primary.name, 'chariot');
  assert.deepEqual(automatic.fallbacks.map(provider => provider.name), ['groq']);
  assert.equal(
    registry.selectForPlan({ planCode: 'free', requestedProvider: 'gnani', language: 'te' }).primary.name,
    'gnani'
  );
});

test('Chariot adapter marks word timestamps as provider-estimated and never calls real provider in tests', async () => {
  let seenPath = '';
  let seenKey = '';
  let seenBody = '';
  const fetchImpl = async (url, init = {}) => {
    seenPath = new URL(url).pathname;
    seenKey = init.headers?.['chariotai-api-key'];
    seenBody = String(init.body || '');
    return jsonResponse({
      text: 'నమస్కారం బ్రో',
      request_id: 'mock-chariot-1',
      model_type: 'chariot-1-asr-realtime',
      words: [
        { text: 'నమస్కారం', start: 0.1, end: 0.75 },
        { text: 'బ్రో', start: 0.8, end: 1.1 }
      ]
    });
  };
  const provider = new ChariotProvider({
    apiKey: 'chariot-test',
    fetchImpl,
    maxRetries: 0
  });
  const result = await provider.transcribe(Buffer.from('mock-audio'), {
    language: 'te',
    durationSec: 1.2,
    mimeType: 'audio/wav'
  });
  assert.equal(seenPath, '/v1/asr/transcribe');
  assert.equal(seenKey, 'chariot-test');
  assert.match(seenBody, /high_accuracy/);
  assert.equal(result.timing_source, 'provider_estimated');
  assert.equal(result.segments[0].words[0].timing_source, 'provider_estimated');
  assert.equal(result.segments[0].words[1].end, 1.1);
});

test('Gnani Prisma adapter returns transcript without inventing word timestamps', async () => {
  let seenPath = '';
  let seenKey = '';
  let seenBody = '';
  const provider = new GnaniProvider({
    apiKey: 'gnani-test',
    fetchImpl: async (url, init = {}) => {
      seenPath = new URL(url).pathname;
      seenKey = init.headers?.['X-API-Key-ID'];
      seenBody = String(init.body || '');
      return jsonResponse({ success: true, transcript: 'మన వీడియో చాలా బాగుంది', request_id: 'mock-gnani-1' });
    },
    maxRetries: 0
  });
  const result = await provider.transcribe(Buffer.from('mock-audio'), {
    language: 'te',
    durationSec: 2,
    mode: 'codemix',
    mimeType: 'audio/wav'
  });
  assert.equal(seenPath, '/stt/v3');
  assert.equal(seenKey, 'gnani-test');
  assert.match(seenBody, /codemix/);
  assert.equal(result.timing_source, 'none');
  assert.deepEqual(result.segments[0].words, []);
});

test('Gemini 3.5 Transcribe parses native word offsets from VERBATIM response', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' }
  });
  let tokenCalls = 0;
  let requestUrl = '';
  let requestBody = null;
  const provider = new Gemini35TranscribeProvider({
    serviceAccountJson: { client_email: 'gana-test@example.iam.gserviceaccount.com', private_key: privateKey },
    projectId: 'gana-test-project',
    location: 'global',
    fetchImpl: async (url, init = {}) => {
      if (String(url).includes('oauth2.googleapis.com/token')) {
        tokenCalls += 1;
        assert.match(String(init.body), /urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer/);
        return { ok: true, status: 200, json: async () => ({ access_token: 'mock-vertex-access-token', expires_in: 3600 }) };
      }
      requestUrl = String(url);
      requestBody = JSON.parse(init.body);
      return jsonResponse({
        candidates: [{
          content: {
            parts: [{
              audioTranscription: {
                text: 'hello world',
                words: [
                  { word: 'hello', startOffset: { seconds: 0, nanos: 100000000 }, endOffset: { seconds: 0, nanos: 500000000 } },
                  { word: 'world', startOffset: { seconds: 0, nanos: 550000000 }, endOffset: { seconds: 1, nanos: 100000000 } }
                ]
              }
            }]
          }
        }]
      });
    },
    maxRetries: 0
  });

  const result = await provider.transcribe(Buffer.from('mock-audio'), {
    language: 'en',
    durationSec: 1.2,
    mimeType: 'audio/wav'
  });
  assert.equal(tokenCalls, 1);
  assert.match(requestUrl, /gemini-3\.5-transcribe:generateContent$/);
  assert.equal(requestBody.generationConfig.audioTranscriptionConfig.wordTimestamp, true);
  assert.equal(requestBody.generationConfig.audioTranscriptionConfig.mode, 'VERBATIM');
  assert.equal(result.timing_source, 'asr_word');
  assert.deepEqual(result.segments[0].words.map(w => [w.word, w.start, w.end]), [
    ['hello', 0.1, 0.5],
    ['world', 0.55, 1.1]
  ]);
  assert.equal(parseDurationSeconds('1.25s'), 1.25);
});

test('Quota reservations can be refunded after a failed transcription', async () => {
  const store = new InMemoryEntitlementStore();
  const service = new EntitlementService(store);
  const jobId = 'test-asr-job';
  await service.assertAndConsumeQuota({
    userId: 'test-user',
    jobId,
    metricType: 'ai_minutes',
    units: 2
  });
  assert.equal(store.getCounter('test-user').aiMinutesUsed, 2);
  const result = await service.refundQuota({ jobId, metricType: 'ai_minutes' });
  assert.equal(result.refunded, true);
  assert.equal(store.getCounter('test-user').aiMinutesUsed, 0);
});
