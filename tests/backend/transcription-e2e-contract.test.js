'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');

const { createBackendApp } = require('../../backend/src/app');
const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');
const { GanaApiClient } = require('../../js/api-client');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function signHs256(payload, secret) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function makeWavBuffer(durationSec = 1) {
  const dataBytes = Math.max(3200, Math.floor(durationSec * 32000));
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  return buf;
}

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload)
  };
}

async function startTestServer({ providerFetchImpl, configuredProviders, jwtSecret = 'test-secret-key' }) {
  const providerRegistry = createProviderRegistry({
    providers: configuredProviders,
    fetchImpl: providerFetchImpl,
    maxRetries: 0
  });

  const app = createBackendApp({
    config: {
      mode: 'test',
      nodeEnv: 'test',
      ownerAdminEmail: 'ganacaptionsstudio@gmail.com',
      supabase: { jwtSecret },
      allowedFrontendOrigins: ['http://127.0.0.1']
    },
    providerRegistry,
    entitlementService: {
      async getUserEntitlements() {
        return { planCode: 'free' };
      }
    }
  });

  const server = http.createServer(app.handleRequest);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise(resolve => server.close(resolve))
  };
}

test('Transcription contract: owner catalogue, non-owner enforcement, missing key status, and exact model routing', async () => {
  const outboundCalls = [];
  const jwtSecret = 'owner-test-secret';
  const nowSec = Math.floor(Date.now() / 1000);
  const ownerToken = signHs256({
    sub: 'owner-1',
    email: 'ganacaptionsstudio@gmail.com',
    email_verified: true,
    exp: nowSec + 3600
  }, jwtSecret);
  const customerToken = signHs256({
    sub: 'user-2',
    email: 'customer@example.com',
    email_verified: true,
    exp: nowSec + 3600
  }, jwtSecret);

  const server = await startTestServer({
    jwtSecret,
    configuredProviders: {
      groqApiKey: 'groq-secret',
      deepgramApiKey: 'dg-secret',
      chariotApiKey: 'chariot-secret',
      cartesiaApiKey: 'cartesia-secret',
      gnaniApiKey: 'gnani-secret',
      geminiApiKey: '', // missing
      elevenlabsApiKey: '' // missing
    },
    providerFetchImpl: async (url, init = {}) => {
      const target = String(url);
      const bodyStr = Buffer.isBuffer(init.body) ? init.body.toString('utf8') : String(init.body || '');
      outboundCalls.push({ url: target, headers: init.headers || {}, bodyStr });

      if (target.includes('api.groq.com')) {
        assert.match(bodyStr, /whisper-large-v3-turbo/);
        return jsonResponse({
          text: 'Hello from Groq',
          segments: [{ start: 0, end: 1.0, text: 'Hello from Groq' }],
          words: [
            { word: 'Hello', start: 0, end: 0.3 },
            { word: 'from', start: 0.3, end: 0.6 },
            { word: 'Groq', start: 0.6, end: 1.0 }
          ]
        });
      }
      if (target.includes('api.chariot.in')) {
        assert.match(bodyStr, /chariot-1-asr-realtime/);
        return jsonResponse({
          text: 'Namaskaram world',
          duration: 1.2,
          words: [
            { text: 'Namaskaram', start: 0.0, end: 0.7 },
            { text: 'world', start: 0.7, end: 1.2 }
          ]
        });
      }
      return jsonResponse({ error: { message: 'Unexpected provider URL' } }, 500);
    }
  });

  try {
    // 1. Owner loads full catalogue; missing keys are explicitly flagged configured: false; Sarvam excluded
    const ownerCatRes = await fetch(`${server.baseUrl}/api/transcription-options`, {
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(ownerCatRes.status, 200);
    const ownerCat = await ownerCatRes.json();
    assert.equal(ownerCat.ownerAdmin, true);
    const byId = Object.fromEntries(ownerCat.providers.map(p => [p.id, p]));
    assert.equal(byId.sarvam, undefined);
    assert.equal(byId.groq.configured, true);
    assert.equal(byId.gemini.configured, false);
    assert.equal(byId.elevenlabs.configured, false);

    // 2. Non-owner gets empty manual catalogue
    const custCatRes = await fetch(`${server.baseUrl}/api/transcription-options`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    const custCat = await custCatRes.json();
    assert.equal(custCat.ownerAdmin, false);
    assert.deepEqual(custCat.providers, []);

    // 3. Non-owner cannot bypass restriction with direct API call
    const wav = makeWavBuffer(0.5);
    const custBypass = await fetch(`${server.baseUrl}/api/transcribe?provider=groq&model=whisper-large-v3-turbo`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customerToken}`, 'Content-Type': 'audio/wav' },
      body: wav
    });
    assert.equal(custBypass.status, 403);

    // 4. Unauthenticated manual selection returns 401
    const unauthManual = await fetch(`${server.baseUrl}/api/transcribe?provider=groq&model=whisper-large-v3`, {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: wav
    });
    assert.equal(unauthManual.status, 401);

    // 5. Missing API key fails clearly without silent fallback to another provider
    const missingKeyRes = await fetch(`${server.baseUrl}/api/transcribe?provider=gemini&model=gemini-2.5-flash`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'audio/wav' },
      body: wav
    });
    assert.equal(missingKeyRes.status, 400);
    const missingKeyJson = await missingKeyRes.json();
    assert.equal(missingKeyJson.error.code, 'PROVIDER_NOT_CONFIGURED');

    // 6. Owner model selection routes to exact Groq model
    const groqRes = await fetch(`${server.baseUrl}/api/transcribe?provider=groq&model=whisper-large-v3-turbo&language=en`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'audio/wav' },
      body: wav
    });
    assert.equal(groqRes.status, 200);
    const groqJson = await groqRes.json();
    assert.equal(groqJson.provider, 'groq');
    assert.equal(groqJson.model, 'whisper-large-v3-turbo');
    assert.equal(groqJson.timing_source, 'asr_word');
    assert.equal(groqJson.data.segments[0].text, 'Hello from Groq');

    // 7. Chariot preserves estimated word timing distinction
    const chariotRes = await fetch(`${server.baseUrl}/api/transcribe?provider=chariot&model=chariot-1-asr-realtime&language=te`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'audio/wav' },
      body: wav
    });
    assert.equal(chariotRes.status, 200);
    const chariotJson = await chariotRes.json();
    assert.equal(chariotJson.provider, 'chariot');
    assert.equal(chariotJson.timing_source, 'estimated');
    assert.ok(chariotJson.data.segments[0].words.every(w => w.timing_source === 'estimated'));
    assert.equal(outboundCalls.length, 2);
  } finally {
    await server.close();
  }
});

test('Transcription contract: provider HTTP errors and malformed responses surface accurately without mock fallback', async () => {
  const jwtSecret = 'err-test-secret';
  const ownerToken = signHs256({
    sub: 'owner-1',
    email: 'ganacaptionsstudio@gmail.com',
    email_verified: true,
    exp: Math.floor(Date.now() / 1000) + 3600
  }, jwtSecret);

  let mode = 'http401';
  const server = await startTestServer({
    jwtSecret,
    configuredProviders: { deepgramApiKey: 'bad-key', groqApiKey: 'groq-key' },
    providerFetchImpl: async () => {
      if (mode === 'http401') return jsonResponse({ err_msg: 'Invalid credentials' }, 401);
      return { ok: true, status: 200, text: async () => 'NOT_JSON_RESPONSE' };
    }
  });

  try {
    const wav = makeWavBuffer(0.5);
    const errRes = await fetch(`${server.baseUrl}/api/transcribe?provider=deepgram&model=nova-3`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'audio/wav' },
      body: wav
    });
    assert.equal(errRes.status, 401);
    const errJson = await errRes.json();
    assert.equal(errJson.success, false);
    assert.equal(errJson.error.code, 'PROVIDER_AUTH_FAILED');

    mode = 'malformed';
    const badJsonRes = await fetch(`${server.baseUrl}/api/transcribe?provider=deepgram&model=nova-3`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'audio/wav' },
      body: wav
    });
    assert.equal(badJsonRes.status, 502);
    const badJson = await badJsonRes.json();
    assert.equal(badJson.success, false);
    assert.equal(badJson.error.code, 'PROVIDER_MALFORMED_RESPONSE');
  } finally {
    await server.close();
  }
});

test('AuthManager + GanaApiClient refresh expired token and retry raw audio upload with refreshed bearer', async () => {
  const authSource = fs.readFileSync(path.join(__dirname, '../../js/auth.js'), 'utf8');
  const storageMap = new Map();
  const mockStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k)
  };
  const sandbox = {
    GANA_CONFIG: { supabaseUrl: 'https://example.supabase.co', supabasePublishableKey: 'anon-key' },
    localStorage: mockStorage,
    sessionStorage: mockStorage,
    URLSearchParams,
    TextEncoder,
    Buffer,
    console
  };
  const apiClient = new GanaApiClient({
    baseUrl: 'https://api.example.test',
    fetchImpl: async (url, init = {}) => {
      if (String(url).endsWith('/api/auth/refresh')) {
        return jsonResponse({
          success: true,
          data: { access_token: 'fresh-token-456', refresh_token: 'refresh-789' }
        });
      }
      if (String(url).includes('/api/transcribe')) {
        if (init.headers.Authorization === 'Bearer expired-token-123') {
          return jsonResponse({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Token expired' } }, 401);
        }
        assert.equal(init.headers.Authorization, 'Bearer fresh-token-456');
        return jsonResponse({ success: true, provider: 'groq', model: 'whisper-large-v3', data: { segments: [] } });
      }
      return jsonResponse({}, 404);
    }
  });
  sandbox.ganaApiClient = apiClient;
  vm.createContext(sandbox);
  vm.runInContext(authSource, sandbox);

  mockStorage.setItem('gana_auth_session_v1', JSON.stringify({
    accessToken: 'expired-token-123',
    refreshToken: 'refresh-123',
    user: { email: 'ganacaptionsstudio@gmail.com' }
  }));
  const auth = new sandbox.AuthManager({ apiClient, storage: mockStorage, sessionStorage: mockStorage });
  const res = await apiClient.request('/api/transcribe?provider=groq&model=whisper-large-v3', {
    method: 'POST',
    headers: { 'Content-Type': 'audio/wav' },
    body: Buffer.from('RIFF....WAVEfmt '),
    rawBody: true,
    auth: true
  });
  assert.equal(res.success, true);
  assert.equal(auth.getAccessToken(), 'fresh-token-456');
});
