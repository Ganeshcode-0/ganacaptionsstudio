'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ElevenLabsProvider } = require('../../backend/src/providers/elevenlabs/elevenlabs-provider');
const { loadAndValidateEnv } = require('../../backend/src/config/env');

test('loadAndValidateEnv collects ELEVEN_LAB_API_1..15 in order without duplicates', () => {
  const env = {
    NODE_ENV: 'test',
    ELEVENLABS_API_KEY: 'key_primary',
    ELEVEN_LAB_API_1: 'key_1',
    ELEVEN_LAB_API_2: 'key_2',
    ELEVEN_LAB_API_15: 'key_15'
  };
  const cfg = loadAndValidateEnv(env);
  assert.deepEqual(cfg.providers.elevenlabsApiKeys, ['key_primary', 'key_1', 'key_2', 'key_15']);
});

test('ElevenLabsProvider automatically fails over across keys when credits/quota are exhausted', async () => {
  const attemptedKeys = [];
  const provider = new ElevenLabsProvider({
    apiKeys: ['key_exhausted_1', 'key_exhausted_2', 'key_working_3'],
    maxRetries: 0,
    fetchImpl: async (_url, opts) => {
      const usedKey = opts.headers['xi-api-key'];
      attemptedKeys.push(usedKey);
      if (usedKey === 'key_exhausted_1') {
        return { ok: false, status: 402, text: async () => JSON.stringify({ detail: { message: 'Quota exceeded' } }) };
      }
      if (usedKey === 'key_exhausted_2') {
        return { ok: false, status: 429, text: async () => JSON.stringify({ detail: { message: 'Credits limit reached' } }) };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          text: 'Hello world',
          language_code: 'eng',
          words: [
            { type: 'word', text: 'Hello', start: 0.0, end: 0.4 },
            { type: 'word', text: 'world', start: 0.45, end: 0.9 }
          ]
        })
      };
    }
  });

  const result = await provider.transcribe(Buffer.from('RIFF0000WAVEfmt '), { language: 'en' });
  assert.equal(result.segments[0].text, 'Hello world');
  assert.deepEqual(attemptedKeys, ['key_exhausted_1', 'key_exhausted_2', 'key_working_3']);
});
