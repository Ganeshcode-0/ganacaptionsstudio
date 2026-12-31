'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createBackendApp } = require('../../backend/src/app');
const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');
const { RoughCutStudioService, CaptionStudioService } = require('../../backend/src/workflows/workflows');
const { InMemoryProjectRepository } = require('../../backend/src/repositories/project-repository');
const { InMemoryJobQueue } = require('../../backend/src/queue/postgres-queue');

function makeFakeAuth() {
  return {
    async authenticateRequest(req) {
      const id = req.headers['x-test-user'] || 'roughcut-voiceover-user';
      return { id, email: id + '@test.gana', role: 'authenticated' };
    },
    async optionalAuth(req) {
      const id = req.headers['x-test-user'] || 'roughcut-voiceover-user';
      return { id, email: id + '@test.gana', role: 'authenticated' };
    }
  };
}

async function startTestServer(app) {
  const server = http.createServer(app.handleRequest);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    baseUrl: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise(resolve => server.close(resolve))
  };
}

function createTestApp(providerRegistry) {
  const projectRepo = new InMemoryProjectRepository();
  const roughCutService = new RoughCutStudioService({ projectRepo });
  return createBackendApp({
    env: {
      nodeEnv: 'test',
      corsAllowedOrigins: ['http://127.0.0.1'],
      rateLimitMaxRequests: 100
    },
    authMiddleware: makeFakeAuth(),
    projectRepo,
    captionService: new CaptionStudioService({ projectRepo }),
    roughCutService,
    jobQueue: new InMemoryJobQueue(),
    providerRegistry
  });
}

test('Rough Cut ElevenLabs voice list returns only public voice metadata', async () => {
  const registry = createProviderRegistry({ env: {} });
  registry.get('elevenlabs').apiKey = 'test-elevenlabs-key';
  const app = createTestApp(registry);
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    if (!String(url).startsWith('https://api.elevenlabs.io/')) return originalFetch(url, options);
    assert.match(String(url), /api\.elevenlabs\.io\/v1\/voices/);
    assert.strictEqual(options.headers['xi-api-key'], 'test-elevenlabs-key');
    return new Response(JSON.stringify({
      voices: [
        { voice_id: 'voice_12345678', name: 'Test Voice', category: 'premade', labels: { accent: 'neutral' } },
        { name: 'invalid-no-id' }
      ]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  const server = await startTestServer(app);
  try {
    const response = await fetch(server.baseUrl + '/api/rough-cut/voiceover/voices', {
      headers: { Authorization: 'Bearer test', 'x-test-user': 'roughcut-voiceover-user' }
    });
    assert.strictEqual(response.status, 200);
    const payload = await response.json();
    assert.strictEqual(payload.success, true);
    assert.deepStrictEqual(payload.voices.map(voice => voice.voiceId), ['voice_12345678']);
    assert.strictEqual(payload.voices[0].name, 'Test Voice');
  } finally {
    global.fetch = originalFetch;
    await server.close();
  }
});

test('Rough Cut ElevenLabs voice-over returns audio bytes without exposing the API key', async () => {
  const registry = createProviderRegistry({ env: {} });
  registry.get('elevenlabs').apiKey = 'test-elevenlabs-key';
  const app = createTestApp(registry);
  const originalFetch = global.fetch;
  const audioBytes = Buffer.from([0x49, 0x44, 0x33, 0x04, 0x05]);
  global.fetch = async (url, options) => {
    if (!String(url).startsWith('https://api.elevenlabs.io/')) return originalFetch(url, options);
    assert.match(String(url), /\/v1\/text-to-speech\/voice_12345678\?output_format=mp3_44100_128$/);
    assert.strictEqual(options.headers['xi-api-key'], 'test-elevenlabs-key');
    const body = JSON.parse(options.body);
    assert.strictEqual(body.text, 'Hello from Gana.');
    assert.strictEqual(body.model_id, 'eleven_multilingual_v2');
    return new Response(audioBytes, { status: 200, headers: { 'Content-Type': 'audio/mpeg' } });
  };

  const server = await startTestServer(app);
  try {
    const response = await fetch(server.baseUrl + '/api/rough-cut/voiceover', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test',
        'Content-Type': 'application/json',
        'x-test-user': 'roughcut-voiceover-user'
      },
      body: JSON.stringify({ text: 'Hello from Gana.', voiceId: 'voice_12345678' })
    });
    assert.strictEqual(response.status, 200);
    assert.match(response.headers.get('content-type'), /audio\/mpeg/);
    assert.deepStrictEqual(Buffer.from(await response.arrayBuffer()), audioBytes);
  } finally {
    global.fetch = originalFetch;
    await server.close();
  }
});

test('Rough Cut ElevenLabs voice-over rejects invalid voice IDs before calling the provider', async () => {
  const registry = createProviderRegistry({ env: {} });
  registry.get('elevenlabs').apiKey = 'test-elevenlabs-key';
  const app = createTestApp(registry);
  const originalFetch = global.fetch;
  let providerCalled = false;
  global.fetch = async (url, options) => {
    if (!String(url).startsWith('https://api.elevenlabs.io/')) return originalFetch(url, options);
    providerCalled = true;
    throw new Error('Provider must not be called for invalid input.');
  };
  const server = await startTestServer(app);
  try {
    const response = await fetch(server.baseUrl + '/api/rough-cut/voiceover', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test',
        'Content-Type': 'application/json',
        'x-test-user': 'roughcut-voiceover-user'
      },
      body: JSON.stringify({ text: 'Hello from Gana.', voiceId: 'not-valid' })
    });
    assert.strictEqual(response.status, 400);
    assert.strictEqual(providerCalled, false);
  } finally {
    global.fetch = originalFetch;
    await server.close();
  }
});
