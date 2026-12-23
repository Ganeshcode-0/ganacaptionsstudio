/**
 * Runtime composition tests — verifies server.js wiring using test-safe mocks.
 *
 * Tests the full app wiring path without real PostgreSQL, R2, or Supabase.
 * Uses in-memory mocks + ephemeral loopback port + Node's built-in test runner.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');

const { loadAndValidateEnv } = require('../../../backend/src/config/env');
const { createBackendApp } = require('../../../backend/src/app');
const { InMemoryProjectRepository } = require('../../../backend/src/repositories/project-repository');
const { LocalStorageAdapter } = require('../../../backend/src/storage/local.storage');
const { InMemoryJobQueue } = require('../../../backend/src/queue/postgres-queue');
const { createProviderRegistry } = require('../../../backend/src/providers/provider-registry');
const { createPlanCatalog } = require('../../../backend/src/billing/plans');
const { InMemoryEntitlementStore, EntitlementService } = require('../../../backend/src/billing/entitlement-service');
const { InMemoryBillingStore } = require('../../../backend/src/billing/webhook-handler');
const { AuthService } = require('../../../backend/src/services/auth-service');
const { createAuthMiddleware } = require('../../../backend/src/middleware/authentication');
const { createNoOpPool } = require('../../../backend/src/database/pg-pool');
const { parseWavMetadata } = require('../../../backend/src/media/wav-metadata');
const os = require('node:os');
const path = require('node:path');
const fsp = require('node:fs/promises');

// ─── Helpers ─────────────────────────────────────────────────────────────────

function signHs256Jwt(payload, secret) {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${sig}`;
}

function makePcmWav({ sampleRate = 16000, channels = 1, bitsPerSample = 16, dataBytes = 64, extraChunk = null } = {}) {
  const bytesPerSample = bitsPerSample / 8;
  const blockAlign = channels * bytesPerSample;
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0);
  fmt.writeUInt16LE(channels, 2);
  fmt.writeUInt32LE(sampleRate, 4);
  fmt.writeUInt32LE(sampleRate * blockAlign, 8);
  fmt.writeUInt16LE(blockAlign, 12);
  fmt.writeUInt16LE(bitsPerSample, 14);

  const makeChunk = (id, data) => {
    const header = Buffer.alloc(8);
    header.write(id, 0, 4, 'ascii');
    header.writeUInt32LE(data.length, 4);
    return data.length % 2 ? Buffer.concat([header, data, Buffer.alloc(1)]) : Buffer.concat([header, data]);
  };
  const chunks = [makeChunk('fmt ', fmt)];
  if (extraChunk) chunks.push(makeChunk(extraChunk.id || 'JUNK', Buffer.from(extraChunk.data || 'abc')));
  chunks.push(makeChunk('data', Buffer.alloc(dataBytes)));
  const body = Buffer.concat([Buffer.from('WAVE', 'ascii'), ...chunks]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 4, 'ascii');
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

async function request(server, { method = 'GET', path: urlPath = '/', headers = {}, body } = {}) {
  const addr = server.address();
  const port = addr.port;
  return new Promise((resolve, reject) => {
    const reqBody = body !== undefined ? JSON.stringify(body) : undefined;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: urlPath,
      method,
      headers: {
        'Content-Type': 'application/json',
        'Origin': 'http://localhost:5173',
        ...(reqBody ? { 'Content-Length': Buffer.byteLength(reqBody) } : {}),
        ...headers
      }
    }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        let json;
        try { json = JSON.parse(data); } catch (_) { json = data; }
        resolve({ status: res.statusCode, headers: res.headers, body: json });
      });
    });
    req.on('error', reject);
    if (reqBody) req.write(reqBody);
    req.end();
  });
}

async function buildTestApp(extraDeps = {}) {
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gana-runtime-test-'));
  const jwtSecret = crypto.randomBytes(32).toString('hex');

  const cfg = loadAndValidateEnv({
    SUPABASE_URL: 'https://dkehutmpxhriswpfxnvv.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    SUPABASE_JWT_SECRET: jwtSecret,
    ALLOWED_FRONTEND_ORIGINS: 'http://localhost:5173',
    RAZORPAY_MODE: 'test'
  }, { mode: 'test' });

  const mockFetch = async (url) => {
    if (url.includes('/auth/v1/signup')) return new Response(JSON.stringify({ user: { id: 'u1', email: 'a@b.com' } }), { status: 200 });
    if (url.includes('/auth/v1/token')) return new Response(JSON.stringify({ access_token: 'tok', refresh_token: 'ref' }), { status: 200 });
    if (url.includes('/auth/v1/logout')) return new Response('{}', { status: 204 });
    return new Response(JSON.stringify({}), { status: 200 });
  };

  const projectRepo = new InMemoryProjectRepository();
  const storage = new LocalStorageAdapter({ baseDir: tempDir });
  const queue = new InMemoryJobQueue();
  const planCatalog = createPlanCatalog();
  const entitlementStore = new InMemoryEntitlementStore({ planCatalog });
  const entitlementService = new EntitlementService(entitlementStore);
  const billingStore = new InMemoryBillingStore();
  const providerRegistry = createProviderRegistry({ providers: {} });

  const authService = new AuthService({
    supabaseUrl: cfg.supabase.url,
    supabasePublishableKey: cfg.supabase.publishableKey,
    fetchImpl: mockFetch
  });

  const authMiddleware = createAuthMiddleware({
    supabaseUrl: cfg.supabase.url,
    supabasePublishableKey: cfg.supabase.publishableKey,
    jwtSecret: cfg.supabase.jwtSecret,
    fetchImpl: mockFetch
  });

  const app = createBackendApp({
    config: cfg,
    authMiddleware,
    authService,
    projectRepo,
    storage,
    queue,
    providerRegistry,
    entitlementService,
    planCatalog,
    billingStore,
    ...extraDeps
  });

  const server = http.createServer(app.handleRequest);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  function makeJwt(userId = crypto.randomUUID(), role = 'authenticated') {
    return signHs256Jwt({
      sub: userId, role,
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: Math.floor(Date.now() / 1000)
    }, jwtSecret);
  }

  return { server, app, cfg, projectRepo, queue, jwtSecret, makeJwt, tempDir };
}

async function closeServer(server) {
  await new Promise((resolve) => server.close(resolve));
}

// ─── Tests ───────────────────────────────────────────────────────────────────

test('pg-pool: createNoOpPool returns health-check failure without throwing', async () => {
  const pool = createNoOpPool();
  const health = await pool.healthCheck();
  assert.strictEqual(health.ok, false);
  assert.ok(health.reason);
  await pool.end(); // must not throw
});

test('pg-pool: createNoOpPool query throws meaningful error', async () => {
  const pool = createNoOpPool();
  await assert.rejects(() => pool.query('SELECT 1'), /DATABASE_URL/);
});

test('transcription endpoint applies persisted Admin provider and fallback settings to automatic routing', async () => {
  const routingCalls = [];
  const providerRegistry = {
    selectForPlan(options) {
      routingCalls.push({ phase: 'select', options: { ...options } });
      return {
        primary: {
          name: 'groq',
          requireConfigured() {}
        }
      };
    },
    async transcribeWithPlanRouting(audioBuffer, options) {
      routingCalls.push({ phase: 'transcribe', options: { ...options }, byteLength: audioBuffer.length });
      return {
        provider: options.defaultProvider,
        model: 'mock-model',
        language: options.language,
        timing_source: 'estimated',
        segments: []
      };
    }
  };
  const adminService = {
    async getProviderSettings() {
      return { activeProvider: 'deepgram', fallbackEnabled: true };
    }
  };
  const { server, makeJwt } = await buildTestApp({ providerRegistry, adminService });
  const uid = crypto.randomUUID();
  const wav = makePcmWav({ dataBytes: 64 });

  try {
    const response = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: server.address().port,
        path: '/api/transcribe?provider=auto&language=english',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${makeJwt(uid)}`,
          'Content-Type': 'audio/wav',
          'Content-Length': wav.length,
          Origin: 'http://localhost:5173'
        }
      }, (res) => {
        let data = '';
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
      });
      req.on('error', reject);
      req.write(wav);
      req.end();
    });

    assert.equal(response.status, 200);
    assert.equal(routingCalls.length, 2);
    for (const call of routingCalls) {
      assert.equal(call.options.defaultProvider, 'deepgram');
      assert.equal(call.options.fallbackEnabled, true);
      assert.equal(call.options.planCode, 'free');
    }
    assert.equal(routingCalls[1].byteLength, wav.length);
    assert.equal(response.body.provider, 'deepgram');
  } finally {
    await closeServer(server);
  }
});

test('transcription endpoint derives Pro Creator entitlement from the server store before selecting Sarvam', async () => {
  const routingCalls = [];
  const expectedUserId = crypto.randomUUID();
  const entitlementService = {
    store: {
      async getUserPlan(userId) {
        assert.equal(userId, expectedUserId);
        return 'pro_creator';
      }
    },
    async assertAndConsumeQuota(args) {
      assert.equal(args.userId, expectedUserId);
      assert.equal(args.metricType, 'ai_minutes');
      return { deducted: false, ownerBypass: false };
    },
    async refundQuota() { return { refunded: false }; }
  };
  const providerRegistry = {
    selectForPlan(options) {
      routingCalls.push({ phase: 'select', options: { ...options } });
      assert.equal(options.planCode, 'pro_creator');
      return { primary: { name: 'sarvam', requireConfigured() {} } };
    },
    async transcribeWithPlanRouting(audioBuffer, options) {
      routingCalls.push({ phase: 'transcribe', options: { ...options }, byteLength: audioBuffer.length });
      return { provider: 'sarvam', model: 'saaras:v4', language: options.language, timing_source: 'asr_word', segments: [] };
    }
  };
  const adminService = {
    async getProviderSettings() {
      return { activeProvider: 'groq', fallbackEnabled: false };
    }
  };
  const { server, makeJwt } = await buildTestApp({ entitlementService, providerRegistry, adminService });
  const wav = makePcmWav({ dataBytes: 64 });

  try {
    const response = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: server.address().port,
        path: '/api/transcribe?provider=auto&language=telugu',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${makeJwt(expectedUserId)}`,
          'Content-Type': 'audio/wav',
          'Content-Length': wav.length,
          Origin: 'http://localhost:5173'
        }
      }, (res) => {
        let data = '';
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
      });
      req.on('error', reject);
      req.write(wav);
      req.end();
    });

    assert.equal(response.status, 200);
    assert.equal(routingCalls.length, 2);
    assert.equal(routingCalls[0].options.planCode, 'pro_creator');
    assert.equal(routingCalls[1].options.planCode, 'pro_creator');
    assert.equal(routingCalls[1].options.fallbackEnabled, false);
    assert.equal(response.body.provider, 'sarvam');
  } finally {
    await closeServer(server);
  }
});

test('WAV metadata parser measures duration from RIFF chunks, sample rate, channels and real data length', () => {
  const standard = parseWavMetadata(makePcmWav({
    sampleRate: 16000,
    channels: 1,
    bitsPerSample: 16,
    dataBytes: 32000
  }));
  assert.equal(standard.durationSec, 1);
  assert.equal(standard.sampleRate, 16000);
  assert.equal(standard.channels, 1);

  const stereo48kWithMetadata = parseWavMetadata(makePcmWav({
    sampleRate: 48000,
    channels: 2,
    bitsPerSample: 16,
    dataBytes: 192000,
    extraChunk: { id: 'JUNK', data: Buffer.from([1, 2, 3]) }
  }));
  assert.equal(stereo48kWithMetadata.durationSec, 1);
  assert.equal(stereo48kWithMetadata.channels, 2);
  assert.equal(stereo48kWithMetadata.dataChunks, 1);

  assert.throws(() => parseWavMetadata(makePcmWav({ dataBytes: 0 })), /missing valid fmt or data chunks/);
  assert.throws(() => parseWavMetadata(Buffer.from('RIFF0000WAVEfmt ')), /Invalid WAV RIFF size/);
});

test('direct transcription rejects media with unknown duration before charging quota or calling a provider', async () => {
  let quotaCalls = 0;
  let providerCalls = 0;
  const entitlementService = {
    store: { async getUserPlan() { return 'free'; } },
    async assertAndConsumeQuota() { quotaCalls += 1; return { deducted: true }; },
    async refundQuota() { return { refunded: true }; }
  };
  const providerRegistry = {
    selectForPlan() {
      return { primary: { name: 'deepgram', requireConfigured() {} } };
    },
    async transcribeWithPlanRouting() {
      providerCalls += 1;
      throw new Error('Provider must not be called with unknown duration.');
    }
  };
  const mediaTools = {
    async extractAudio() {
      throw new Error('Mock FFmpeg could not determine duration.');
    }
  };
  const { server, makeJwt } = await buildTestApp({ entitlementService, providerRegistry, mediaTools });
  const uid = crypto.randomUUID();
  const media = Buffer.from('not-a-wav-media-payload');
  try {
    const response = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: server.address().port,
        path: '/api/transcribe?provider=auto&language=english',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${makeJwt(uid)}`,
          'Content-Type': 'video/mp4',
          'Content-Length': media.length,
          Origin: 'http://localhost:5173'
        }
      }, (res) => {
        let data = '';
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: data }));
      });
      req.on('error', reject);
      req.write(media);
      req.end();
    });
    assert.equal(response.status, 400);
    assert.equal(quotaCalls, 0);
    assert.equal(providerCalls, 0);
  } finally {
    await closeServer(server);
  }
});

test('health endpoint returns alive=true', async () => {
  const { server } = await buildTestApp();
  try {
    const res = await request(server, { path: '/health' });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.ok, true);
    assert.strictEqual(res.body.status, 'alive');
  } finally {
    await closeServer(server);
  }
});

test('email/password registration and login are rejected because Google OAuth is the only supported sign-in method', async () => {
  const { server } = await buildTestApp();
  try {
    for (const route of ['/api/auth/register', '/api/auth/login']) {
      const res = await request(server, {
        method: 'POST',
        path: route,
        body: { email: 'test@example.com', password: 'not-used' }
      });
      assert.equal(res.status, 403, route);
      assert.equal(res.body.error.code, 'GOOGLE_AUTH_ONLY');
    }
  } finally {
    await closeServer(server);
  }
});

test('direct transcription rejects anonymous callers before accepting media', async () => {
  const { server } = await buildTestApp();
  try {
    const res = await request(server, {
      method: 'POST',
      path: '/api/transcribe?provider=auto&language=english',
      headers: { 'Content-Type': 'audio/wav' },
      body: {}
    });
    assert.equal(res.status, 401);
  } finally {
    await closeServer(server);
  }
});

test('direct transcription refunds its quota debit when provider execution fails', async () => {
  const refunds = [];
  const entitlementService = {
    store: { async getUserPlan() { return 'free'; } },
    async assertAndConsumeQuota(args) {
      assert.equal(args.metricType, 'ai_minutes');
      assert.equal(args.units, 1);
      return { deducted: true };
    },
    async refundQuota(args) {
      refunds.push(args);
      return { refunded: true };
    }
  };
  const providerRegistry = {
    selectForPlan(options) {
      assert.equal(options.planCode, 'free');
      assert.equal(options.defaultProvider, 'groq');
      return { primary: { name: 'groq', requireConfigured() {} } };
    },
    async transcribeWithPlanRouting() {
      throw new Error('Mock transcription failure');
    }
  };
  const { server, makeJwt } = await buildTestApp({ entitlementService, providerRegistry });
  const uid = crypto.randomUUID();
  const wav = makePcmWav({ dataBytes: 64 });
  try {
    const response = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: server.address().port,
        path: '/api/transcribe?provider=auto&language=english',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${makeJwt(uid)}`,
          'Content-Type': 'audio/wav',
          'Content-Length': wav.length,
          Origin: 'http://localhost:5173'
        }
      }, (res) => {
        let data = '';
        res.on('data', chunk => { data += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: data }));
      });
      req.on('error', reject);
      req.write(wav);
      req.end();
    });
    assert.notEqual(response.status, 200);
    assert.equal(refunds.length, 1);
    assert.equal(refunds[0].metricType, 'ai_minutes');
    assert.ok(refunds[0].jobId);
  } finally {
    await closeServer(server);
  }
});

test('canonical studio and admin routes serve their dedicated pages instead of the landing-page fallback', async () => {
  const { server, tempDir } = await buildTestApp();
  const siteDir = path.join(tempDir, 'static-site');
  await fsp.mkdir(siteDir, { recursive: true });
  await fsp.writeFile(path.join(siteDir, 'index.html'), '<main>LANDING_PAGE</main>');
  await fsp.writeFile(path.join(siteDir, 'studio-v2.html'), '<main>STUDIO_EDITOR_PAGE</main>');
  await fsp.writeFile(path.join(siteDir, 'admin.html'), '<main>ADMIN_CONTROL_PAGE</main>');

  // Rebuild a small app instance with an explicit static directory.
  await closeServer(server);
  const app = createBackendApp({
    config: loadAndValidateEnv({
      SUPABASE_URL: 'https://dkehutmpxhriswpfxnvv.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
      SUPABASE_JWT_SECRET: crypto.randomBytes(32).toString('hex'),
      ALLOWED_FRONTEND_ORIGINS: 'http://localhost:5173'
    }, { mode: 'test' }),
    frontendDir: siteDir,
    projectRepo: new InMemoryProjectRepository(),
    queue: new InMemoryJobQueue(),
    providerRegistry: createProviderRegistry({ providers: {} }),
    entitlementService: new EntitlementService(new InMemoryEntitlementStore({ planCatalog: createPlanCatalog() }))
  });
  const aliasServer = http.createServer(app.handleRequest);
  await new Promise((resolve) => aliasServer.listen(0, '127.0.0.1', resolve));
  try {
    for (const [route, marker] of [
      ['/studio-v2', 'STUDIO_EDITOR_PAGE'],
      ['/studio', 'STUDIO_EDITOR_PAGE'],
      ['/projects', 'STUDIO_EDITOR_PAGE'],
      ['/admin', 'ADMIN_CONTROL_PAGE'],
      ['/legacy-studio.html', 'LANDING_PAGE'],
      ['/legacy-studio', 'LANDING_PAGE'],
      ['/legacy-studio.html', 'LANDING_PAGE']
    ]) {
      const res = await request(aliasServer, { path: route });
      assert.strictEqual(res.status, 200, route + ' should return 200');
      assert.ok(String(res.body).includes(marker), route + ' served the wrong HTML document');
    }
  } finally {
    await closeServer(aliasServer);
  }
});

test('ready endpoint fails closed when PostgreSQL and durable central Drive storage are unavailable', async () => {
  const { server } = await buildTestApp();
  try {
    const res = await request(server, { path: '/ready' });
    assert.strictEqual(res.status, 503);
    assert.strictEqual(res.body.ok, false);
    assert.strictEqual(res.body.checks.databaseConfigured, false);
    assert.strictEqual(res.body.checks.databaseConnected, false);
    assert.strictEqual(res.body.checks.googleDriveConfigured, false);
    assert.strictEqual(res.body.checks.googleDriveConnected, false);
    assert.strictEqual(res.body.checks.googleDriveDurable, false);
    assert.strictEqual(res.body.checks.storageReady, false);
    assert.strictEqual(res.body.checks.queueReady, false);
    assert.strictEqual(res.body.checks.providersReady, false);
  } finally {
    await closeServer(server);
  }
});

test('ready endpoint verifies the PostgreSQL health client and still blocks missing primary Drive', async () => {
  const config = loadAndValidateEnv({
    SUPABASE_URL: 'https://dkehutmpxhriswpfxnvv.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
    SUPABASE_JWT_SECRET: crypto.randomBytes(32).toString('hex'),
    DATABASE_URL: 'postgresql://postgres:test@localhost:5432/test',
    ALLOWED_FRONTEND_ORIGINS: 'http://localhost:5173'
  }, { mode: 'test' });
  const fakeDb = {
    isConfigured: true,
    async healthCheck() { return { ok: true, latencyMs: 1 }; }
  };
  const { server } = await buildTestApp({ config, db: fakeDb });
  try {
    const res = await request(server, { path: '/ready' });
    assert.strictEqual(res.status, 503, 'Durable central Drive is required for production readiness');
    assert.strictEqual(res.body.checks.databaseConfigured, true);
    assert.strictEqual(res.body.checks.databaseConnected, true);
    assert.strictEqual(res.body.checks.googleDriveConfigured, false);
    assert.strictEqual(res.body.checks.storageReady, false);
    assert.strictEqual(res.body.checks.queueReady, true);
  } finally {
    await closeServer(server);
  }
});

test('ready endpoint returns checks object', async () => {
  const { server } = await buildTestApp();
  try {
    const res = await request(server, { path: '/ready' });
    assert.ok([200, 503].includes(res.status));
    assert.ok(typeof res.body.checks === 'object');
  } finally {
    await closeServer(server);
  }
});

test('public-config returns supabaseUrl and provider status (never secrets)', async () => {
  const { server } = await buildTestApp();
  try {
    const res = await request(server, { path: '/api/public-config' });
    assert.strictEqual(res.status, 200);
    assert.ok(res.body.supabaseUrl.startsWith('https://'));
    assert.ok(typeof res.body.providers === 'object');
    // Must never expose service_role or private keys
    const bodyStr = JSON.stringify(res.body);
    assert.ok(!bodyStr.includes('service_role'));
    assert.ok(!bodyStr.includes('GEMINI_API_KEY'));
    assert.ok(!bodyStr.includes('SARVAM_API_KEY'));
  } finally {
    await closeServer(server);
  }
});

test('CORS: blocked origin receives 403', async () => {
  const { server } = await buildTestApp();
  try {
    const res = await request(server, {
      path: '/health',
      headers: { 'Origin': 'https://evil.example.com' }
    });
    assert.strictEqual(res.status, 403);
  } finally {
    await closeServer(server);
  }
});

test('OPTIONS preflight returns 204 with CORS headers', async () => {
  const { server } = await buildTestApp();
  try {
    const res = await request(server, {
      method: 'OPTIONS',
      path: '/api/projects',
      headers: { 'Origin': 'http://localhost:5173', 'Access-Control-Request-Method': 'POST' }
    });
    assert.strictEqual(res.status, 204);
    assert.ok(res.headers['access-control-allow-methods']);
  } finally {
    await closeServer(server);
  }
});

test('missing JWT returns 401', async () => {
  const { server } = await buildTestApp();
  try {
    const res = await request(server, { path: '/api/projects' });
    assert.strictEqual(res.status, 401);
  } finally {
    await closeServer(server);
  }
});

test('invalid JWT signature returns 401', async () => {
  const { server } = await buildTestApp();
  try {
    const badToken = signHs256Jwt({ sub: 'u1', role: 'authenticated', exp: 9999999999 }, 'wrong-secret');
    const res = await request(server, {
      path: '/api/projects',
      headers: { Authorization: `Bearer ${badToken}` }
    });
    assert.strictEqual(res.status, 401);
  } finally {
    await closeServer(server);
  }
});

test('expired JWT returns 401', async () => {
  const { server, jwtSecret } = await buildTestApp();
  try {
    const expiredToken = signHs256Jwt({
      sub: 'u1', role: 'authenticated',
      exp: Math.floor(Date.now() / 1000) - 3600, // expired 1 hour ago
      iat: Math.floor(Date.now() / 1000) - 7200
    }, jwtSecret);
    const res = await request(server, {
      path: '/api/projects',
      headers: { Authorization: `Bearer ${expiredToken}` }
    });
    assert.strictEqual(res.status, 401);
  } finally {
    await closeServer(server);
  }
});

test('authenticated user: list projects returns empty array initially', async () => {
  const { server, makeJwt } = await buildTestApp();
  const uid = crypto.randomUUID();
  try {
    const res = await request(server, {
      path: '/api/projects',
      headers: { Authorization: `Bearer ${makeJwt(uid)}` }
    });
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.body.projects));
    assert.strictEqual(res.body.projects.length, 0);
  } finally {
    await closeServer(server);
  }
});

test('create project → get project → patch project → delete project', async () => {
  const { server, makeJwt } = await buildTestApp();
  const uid = crypto.randomUUID();
  const authHeader = `Bearer ${makeJwt(uid)}`;
  try {
    // Create
    const created = await request(server, {
      method: 'POST', path: '/api/projects',
      headers: { Authorization: authHeader },
      body: { title: 'Integration Test Project', language: 'te' }
    });
    assert.strictEqual(created.status, 201);
    const projectId = created.body.project.id;
    assert.ok(projectId);
    assert.strictEqual(created.body.project.title, 'Integration Test Project');

    // Get
    const fetched = await request(server, {
      path: `/api/projects/${projectId}`,
      headers: { Authorization: authHeader }
    });
    assert.strictEqual(fetched.status, 200);
    assert.strictEqual(fetched.body.project.id, projectId);

    // Patch
    const patched = await request(server, {
      method: 'PATCH', path: `/api/projects/${projectId}`,
      headers: { Authorization: authHeader },
      body: { title: 'Updated Title' }
    });
    assert.strictEqual(patched.status, 200);
    assert.strictEqual(patched.body.project.title, 'Updated Title');

    // Delete
    const deleted = await request(server, {
      method: 'DELETE', path: `/api/projects/${projectId}`,
      headers: { Authorization: authHeader }
    });
    assert.strictEqual(deleted.status, 200);
    assert.strictEqual(deleted.body.deleted, true);

    // Confirm gone
    const gone = await request(server, {
      path: `/api/projects/${projectId}`,
      headers: { Authorization: authHeader }
    });
    assert.strictEqual(gone.status, 404);
  } finally {
    await closeServer(server);
  }
});

test('IDOR: user A cannot access user B project', async () => {
  const { server, makeJwt } = await buildTestApp();
  const uidA = crypto.randomUUID();
  const uidB = crypto.randomUUID();
  try {
    // Create project as user A
    const created = await request(server, {
      method: 'POST', path: '/api/projects',
      headers: { Authorization: `Bearer ${makeJwt(uidA)}` },
      body: { title: 'User A Secret Project' }
    });
    const projectId = created.body.project.id;

    // User B tries to access
    const forbidden = await request(server, {
      path: `/api/projects/${projectId}`,
      headers: { Authorization: `Bearer ${makeJwt(uidB)}` }
    });
    assert.ok([403, 404].includes(forbidden.status), `Expected 403 or 404, got ${forbidden.status}`);
  } finally {
    await closeServer(server);
  }
});

test('media upload-url refuses Gana-owned storage in default local-first mode and never returns localhost URL', async () => {
  const { server, makeJwt } = await buildTestApp();
  const uid = crypto.randomUUID();
  try {
    // Create a project first
    const proj = await request(server, {
      method: 'POST', path: '/api/projects',
      headers: { Authorization: `Bearer ${makeJwt(uid)}` },
      body: { title: 'Media Test' }
    });
    const projectId = proj.body.project.id;

    // Request upload URL under default config (local-first, R2 disabled)
    const uploadRes = await request(server, {
      method: 'POST', path: '/api/media/upload-url',
      headers: { Authorization: `Bearer ${makeJwt(uid)}` },
      body: { projectId, assetRole: 'source_video', fileName: 'test.mp4', mimeType: 'video/mp4', sizeBytes: 1024 * 1024 }
    });
    assert.strictEqual(uploadRes.status, 400);
    assert.strictEqual(uploadRes.body.success, false);
    assert.strictEqual(uploadRes.body.error.code, 'BYOS_LOCAL_FIRST_MODE');
    assert.strictEqual(uploadRes.body.upload, undefined);
  } finally {
    await closeServer(server);
  }
});

test('media upload-url from different user returns 403 or 404', async () => {
  const { server, makeJwt } = await buildTestApp();
  const uidA = crypto.randomUUID();
  const uidB = crypto.randomUUID();
  try {
    const proj = await request(server, {
      method: 'POST', path: '/api/projects',
      headers: { Authorization: `Bearer ${makeJwt(uidA)}` },
      body: { title: 'Owner A Project' }
    });
    const projectId = proj.body.project.id;

    const attackerUpload = await request(server, {
      method: 'POST', path: '/api/media/upload-url',
      headers: { Authorization: `Bearer ${makeJwt(uidB)}` },
      body: { projectId, assetRole: 'source_video', fileName: 'hack.mp4', mimeType: 'video/mp4', sizeBytes: 100 }
    });
    assert.ok([403, 404].includes(attackerUpload.status),
      `Expected 403 or 404, got ${attackerUpload.status}`);
  } finally {
    await closeServer(server);
  }
});

test('background transcription fails closed when local-first storage cannot serve worker media', async () => {
  const { server, makeJwt } = await buildTestApp();
  const uid = crypto.randomUUID();
  try {
    const proj = await request(server, {
      method: 'POST', path: '/api/projects',
      headers: { Authorization: `Bearer ${makeJwt(uid)}` },
      body: { title: 'AI Job Test' }
    });
    const projectId = proj.body.project.id;

    const jobRes = await request(server, {
      method: 'POST', path: '/api/transcription',
      headers: { Authorization: `Bearer ${makeJwt(uid)}` },
      body: { projectId, provider: 'auto', language: 'te', mediaAssetId: crypto.randomUUID() }
    });
    assert.strictEqual(jobRes.status, 503);
    assert.strictEqual(jobRes.body.error.code, 'ASYNC_MEDIA_STORAGE_UNAVAILABLE');
  } finally {
    await closeServer(server);
  }
});

test('invalid provider name returns 400', async () => {
  const { server, makeJwt } = await buildTestApp();
  const uid = crypto.randomUUID();
  try {
    const proj = await request(server, {
      method: 'POST', path: '/api/projects',
      headers: { Authorization: `Bearer ${makeJwt(uid)}` },
      body: { title: 'Provider Test' }
    });
    const projectId = proj.body.project.id;

    const jobRes = await request(server, {
      method: 'POST', path: '/api/transcription',
      headers: { Authorization: `Bearer ${makeJwt(uid)}` },
      body: { projectId, provider: 'invalid-provider', language: 'te', assetId: crypto.randomUUID() }
    });
    assert.strictEqual(jobRes.status, 400);
  } finally {
    await closeServer(server);
  }
});

test('job status polling returns details for an owned queued job', async () => {
  const { server, makeJwt, queue } = await buildTestApp();
  const uid = crypto.randomUUID();
  try {
    const proj = await request(server, {
      method: 'POST', path: '/api/projects',
      headers: { Authorization: `Bearer ${makeJwt(uid)}` },
      body: { title: 'Job Poll Test' }
    });
    const queued = await queue.enqueue({
      userId: uid,
      projectId: proj.body.project.id,
      jobType: 'translation',
      provider: 'gemini',
      payload: { texts: ['hello'], targetLang: 'te' },
      idempotencyKey: crypto.randomUUID()
    });
    const jobId = queued.job.id;

    const status = await request(server, {
      path: `/api/jobs/${jobId}`,
      headers: { Authorization: `Bearer ${makeJwt(uid)}` }
    });
    assert.strictEqual(status.status, 200);
    assert.strictEqual(status.body.job.id, jobId);
  } finally {
    await closeServer(server);
  }
});

test('job cancel returns success for an owned queued job', async () => {
  const { server, makeJwt, queue } = await buildTestApp();
  const uid = crypto.randomUUID();
  try {
    const proj = await request(server, {
      method: 'POST', path: '/api/projects',
      headers: { Authorization: `Bearer ${makeJwt(uid)}` },
      body: { title: 'Cancel Test' }
    });
    const queued = await queue.enqueue({
      userId: uid,
      projectId: proj.body.project.id,
      jobType: 'translation',
      provider: 'gemini',
      payload: { texts: ['hello'], targetLang: 'te' },
      idempotencyKey: crypto.randomUUID()
    });
    const jobId = queued.job.id;

    const cancelled = await request(server, {
      method: 'POST', path: `/api/jobs/${jobId}/cancel`,
      headers: { Authorization: `Bearer ${makeJwt(uid)}` }
    });
    assert.strictEqual(cancelled.status, 200);
    assert.ok(cancelled.body.success);
  } finally {
    await closeServer(server);
  }
});

test('plans endpoint returns public plan list without auth', async () => {
  const { server } = await buildTestApp();
  try {
    const res = await request(server, { path: '/api/plans' });
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.body.plans));
    assert.ok(res.body.plans.length > 0);
  } finally {
    await closeServer(server);
  }
});

test('billing usage requires auth', async () => {
  const { server } = await buildTestApp();
  try {
    const res = await request(server, { path: '/api/billing/usage' });
    assert.strictEqual(res.status, 401);
  } finally {
    await closeServer(server);
  }
});

test('404 for unknown endpoint returns structured error', async () => {
  const { server, makeJwt } = await buildTestApp();
  const uid = crypto.randomUUID();
  try {
    const res = await request(server, {
      path: '/api/does-not-exist',
      headers: { Authorization: `Bearer ${makeJwt(uid)}` }
    });
    assert.strictEqual(res.status, 404);
    assert.ok(res.body.error);
    // Must never return a stack trace
    assert.ok(!JSON.stringify(res.body).includes('at Object'));
  } finally {
    await closeServer(server);
  }
});

test('response bodies never contain stack traces', async () => {
  const { server, makeJwt } = await buildTestApp();
  const uid = crypto.randomUUID();
  try {
    // Force a 404 error
    const res = await request(server, {
      path: '/api/projects/definitely-does-not-exist',
      headers: { Authorization: `Bearer ${makeJwt(uid)}` }
    });
    const bodyStr = JSON.stringify(res.body);
    assert.ok(!bodyStr.includes('at Object.<anonymous>'), 'Stack trace leaked to client');
    assert.ok(!bodyStr.includes('node_modules'), 'node_modules path leaked to client');
  } finally {
    await closeServer(server);
  }
});

test('graceful shutdown: beginShutdown causes 503 on new requests', async () => {
  const { server, app, makeJwt } = await buildTestApp();
  try {
    app.beginShutdown();
    const res = await request(server, { path: '/api/projects' });
    assert.strictEqual(res.status, 503);
    assert.ok(res.body.error?.code === 'SHUTTING_DOWN');
  } finally {
    await closeServer(server);
  }
});

test('Deepgram /api/config, /api/test-connection, and /api/transcribe work end-to-end without leaking keys', async () => {
  const mockDgServer = http.createServer((req, res) => {
    if (req.url === '/v1/projects') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ projects: [{ project_id: 'dg1' }] }));
    }
    if (req.url.startsWith('/v1/listen')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        results: {
          channels: [{
            detected_language: 'en',
            alternatives: [{
              transcript: 'Deepgram live',
              words: [
                { word: 'deepgram', punctuated_word: 'Deepgram', start: 0.0, end: 0.4 },
                { word: 'live', punctuated_word: 'live', start: 0.45, end: 0.8 }
              ]
            }]
          }]
        }
      }));
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => mockDgServer.listen(0, '127.0.0.1', resolve));
  const dgPort = mockDgServer.address().port;

  const dgRegistry = createProviderRegistry({
    providers: { deepgramApiKey: 'super_secret_dg_key' },
    baseUrls: { deepgram: `http://127.0.0.1:${dgPort}` }
  });

  const { server, makeJwt } = await buildTestApp({ providerRegistry: dgRegistry });
  try {
    const cfgRes = await request(server, { path: '/api/config' });
    assert.strictEqual(cfgRes.status, 200);
    assert.strictEqual(cfgRes.body.deepgramConfigured, true);
    assert.strictEqual(cfgRes.body.providers.deepgram.configured, true);
    assert.ok(!JSON.stringify(cfgRes.body).includes('super_secret_dg_key'));

    const pingRes = await request(server, { path: '/api/test-connection?provider=deepgram' });
    assert.strictEqual(pingRes.status, 200);
    assert.strictEqual(pingRes.body.success, true);
    assert.strictEqual(pingRes.body.status, 'connected');

    const port = server.address().port;
    const wavBuf = makePcmWav({ dataBytes: 64 });
    const txRes = await fetch(`http://127.0.0.1:${port}/api/transcribe?provider=deepgram&language=english`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        Authorization: `Bearer ${makeJwt(crypto.randomUUID())}`
      },
      body: wavBuf
    });
    const txJson = await txRes.json();
    assert.strictEqual(txRes.status, 200);
    assert.strictEqual(txJson.success, true);
    assert.strictEqual(txJson.provider, 'deepgram');
    assert.strictEqual(txJson.timing_source, 'asr_word');
    assert.strictEqual(txJson.data.segments[0].text, 'Deepgram live');
  } finally {
    await closeServer(server);
    await new Promise((resolve) => mockDgServer.close(resolve));
  }
});
