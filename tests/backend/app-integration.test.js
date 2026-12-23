const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const { loadAndValidateEnv } = require('../../backend/src/config/env');
const { createBackendApp } = require('../../backend/src/app');
const { InMemoryProjectRepository } = require('../../backend/src/repositories/project-repository');
const { R2StorageAdapter } = require('../../backend/src/storage/r2.storage');
const { InMemoryJobQueue } = require('../../backend/src/queue/postgres-queue');
const { BackgroundWorker } = require('../../backend/src/workers/worker');
const { createJobHandlers } = require('../../backend/src/workers/job-processor');
const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');
const { createPlanCatalog } = require('../../backend/src/billing/plans');
const { InMemoryEntitlementStore, EntitlementService } = require('../../backend/src/billing/entitlement-service');
const { RazorpayGatewayClient, BillingService } = require('../../backend/src/billing/razorpay');
const { InMemoryBillingStore } = require('../../backend/src/billing/webhook-handler');
const { AuthService } = require('../../backend/src/services/auth-service');
const { createAuthMiddleware } = require('../../backend/src/middleware/authentication');

function signEs256Jwt(payload, privateKey, kid = 'kid-1') {
  const h = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid })).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.sign('sha256', Buffer.from(`${h}.${p}`), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${h}.${p}.${sig}`;
}

test('Full connected Backend App enforces CORS, ES256 JWKS Auth, Project Ownership, Uploads, Async Jobs, Billing, and Graceful Shutdown', async () => {
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gana-app-int-'));
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'kid-1', alg: 'ES256', use: 'sig' };

  const cfg = loadAndValidateEnv({
    SUPABASE_URL: 'https://dkehutmpxhriswpfxnvv.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key',
    ALLOWED_FRONTEND_ORIGINS: 'http://127.0.0.1:5173',
    STORAGE_MODE: 'optional-r2',
    ENABLE_OPTIONAL_R2_ARCHIVE: 'true',
    R2_ENDPOINT: 'https://testacct.r2.cloudflarestorage.com',
    R2_ACCESS_KEY_ID: 'r2_test_key',
    R2_SECRET_ACCESS_KEY: 'r2_test_sec',
    R2_BUCKET_MEDIA: 'gana-media-test',
    R2_BUCKET_EXPORTS: 'gana-exports-test',
    RAZORPAY_MODE: 'test',
    RAZORPAY_KEY_ID: 'rzp_test_id',
    RAZORPAY_KEY_SECRET: 'rzp_test_sec',
    RAZORPAY_WEBHOOK_SECRET: 'wh_sec_1'
  }, { mode: 'test' });

  const r2Objects = new Map();
  const r2MockFetch = async (url, init = {}) => {
    const key = new URL(url).pathname;
    if (init.method === 'PUT') {
      r2Objects.set(key, Buffer.isBuffer(init.body) ? init.body : Buffer.from(init.body || ''));
      return new Response('', { status: 200 });
    }
    if (init.method === 'GET') {
      const buf = r2Objects.get(key);
      if (!buf) return new Response('', { status: 404 });
      return new Response(buf, { status: 200 });
    }
    if (init.method === 'HEAD') {
      const buf = r2Objects.get(key);
      return buf
        ? new Response(null, { status: 200, headers: { 'content-length': String(buf.length) } })
        : new Response(null, { status: 404 });
    }
    return new Response('', { status: 200 });
  };

  const mockFetch = async (url, init) => {
    if (url.endsWith('/.well-known/jwks.json')) {
      return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
    }
    if (url.includes(':generateContent')) {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify([{ start: 0, end: 1.0, text: 'hello world' }]) }] } }]
      }), { status: 200 });
    }
    if (url.includes('/openai/v1/audio/transcriptions')) {
      return new Response(JSON.stringify({
        text: 'hello world',
        duration: 1,
        segments: [{ start: 0, end: 1, text: 'hello world' }],
        words: [
          { word: 'hello', start: 0, end: 0.45 },
          { word: 'world', start: 0.5, end: 1 }
        ]
      }), { status: 200 });
    }
    if (url.endsWith('/subscriptions')) {
      return new Response(JSON.stringify({ id: 'sub_app_1' }), { status: 200 });
    }
    if (url.includes('/payments/')) {
      return new Response(JSON.stringify({ id: 'pay_app_1', status: 'captured', amount: 79900, currency: 'INR' }), { status: 200 });
    }
    if (init?.method === 'POST' && url.includes('/auth/v1/signup')) {
      return new Response(JSON.stringify({ user: { id: 'u-1' }, access_token: 'tok-u1' }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };

  const storage = new R2StorageAdapter({
    endpoint: cfg.r2.endpoint,
    accessKeyId: cfg.r2.accessKeyId,
    secretAccessKey: cfg.r2.secretAccessKey,
    bucketMedia: cfg.r2.bucketMedia,
    bucketExports: cfg.r2.bucketExports,
    fetchImpl: r2MockFetch
  });
  const projectRepo = new InMemoryProjectRepository();
  const queue = new InMemoryJobQueue();
  const providerRegistry = createProviderRegistry({ providers: { groqApiKey: 'g1' }, fetchImpl: mockFetch });
  const entStore = new InMemoryEntitlementStore({ planOverrides: { creator: { amountPaise: 79900, razorpayPlanId: 'p_c', isActive: true } } });
  const entitlementService = new EntitlementService(entStore);
  const planCatalog = createPlanCatalog({ creator: { amountPaise: 79900, razorpayPlanId: 'p_c', isActive: true } });
  const billingStore = new InMemoryBillingStore();
  const gateway = new RazorpayGatewayClient({ mode: 'test', keyId: 'rzp_test_id', keySecret: 'rzp_test_sec', fetchImpl: mockFetch });
  const billingService = new BillingService({ gateway, billingRepo: billingStore, planCatalog });
  const authService = new AuthService({ supabaseUrl: cfg.supabase.url, supabasePublishableKey: cfg.supabase.publishableKey, fetchImpl: mockFetch });
  const authMiddleware = createAuthMiddleware({ supabaseUrl: cfg.supabase.url, fetchImpl: mockFetch });
  const indicShiftCalls = [];
  const indicShiftService = {
    async analyze(input) {
      indicShiftCalls.push(input);
      return { model: input.model, tokenCount: 3, exactRoundTrip: true, tokenIdsPreview: [1, 2, 3] };
    }
  };

  const handlers = createJobHandlers({ providerRegistry, storage, entitlementService });
  const worker = new BackgroundWorker({ queue, handlers, workerId: 'app-worker-1', heartbeatIntervalMs: 50 });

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
    billingService,
    billingStore,
    gateway,
    fetchImpl: mockFetch,
    indicShiftService,
    logger: { debug() {}, info() {}, warn() {}, error() {} }
  });

  const server = http.createServer(app.handleRequest);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Health & Public Config (no secrets exposed)
    const pub = await (await fetch(`${baseUrl}/api/public-config`)).json();
    assert.equal(pub.supabaseUrl, 'https://dkehutmpxhriswpfxnvv.supabase.co');
    assert.equal(pub.supabasePublishableKey, 'sb_publishable_test_key');
    assert.ok(!JSON.stringify(pub).includes('rzp_test_sec'));

    // 2. CORS Rejection vs Allowlist
    const badCors = await fetch(`${baseUrl}/health`, { headers: { Origin: 'https://evil.example' } });
    assert.equal(badCors.status, 403);
    const okCors = await fetch(`${baseUrl}/health`, { headers: { Origin: 'http://127.0.0.1:5173' } });
    assert.equal(okCors.status, 200);
    assert.equal(okCors.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5173');

    // 3. ES256 JWKS Authentication & Ownership Isolation
    const nowSec = Math.floor(Date.now() / 1000);
    const tokenUser1 = signEs256Jwt({ sub: '11111111-1111-4111-8111-111111111111', email: 'u1@example.com', exp: nowSec + 300 }, privateKey);
    const tokenUser2 = signEs256Jwt({ sub: '22222222-2222-4222-8222-222222222222', email: 'u2@example.com', exp: nowSec + 300 }, privateKey);
    const tokenAdmin = signEs256Jwt({ sub: '33333333-3333-4333-8333-333333333333', app_metadata: { role: 'admin' }, exp: nowSec + 300 }, privateKey);

    // Indic Shift is a separate authenticated text tool, not a transcription provider.
    const indicRes = await fetch(`${baseUrl}/api/indic-shift/analyze`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'మన వీడియో చాలా బాగుంది', model: '131k' })
    });
    assert.equal(indicRes.status, 200);
    const indicPayload = await indicRes.json();
    assert.equal(indicPayload.result.tokenCount, 3);
    assert.equal(indicPayload.result.exactRoundTrip, true);
    assert.deepEqual(indicShiftCalls, [{ text: 'మన వీడియో చాలా బాగుంది', model: '131k' }]);

    const anonymousIndicRes = await fetch(`${baseUrl}/api/indic-shift/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'hello', model: '262k' })
    });
    assert.equal(anonymousIndicRes.status, 401, 'Indic Shift analysis requires a signed-in Studio session');

    const createRes = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'My Studio Project', language: 'te' })
    });
    assert.equal(createRes.status, 201);
    const { project } = await createRes.json();

    // User 2 blocked from reading User 1's project
    const crossRead = await fetch(`${baseUrl}/api/projects/${project.id}`, {
      headers: { Authorization: `Bearer ${tokenUser2}` }
    });
    assert.equal(crossRead.status, 403);

    // 4. Signed Upload URL -> PutObject -> Async Transcription -> Worker Run -> Job Completed
    const uploadInitRes = await fetch(`${baseUrl}/api/media/upload-url`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: project.id, fileName: 'audio.wav', mimeType: 'audio/wav', sizeBytes: 128, assetRole: 'extracted_audio' })
    });
    assert.equal(uploadInitRes.status, 201);
    const uploadInit = await uploadInitRes.json();
    const uploadedWav = Buffer.alloc(128);
    uploadedWav.write('RIFF', 0, 'ascii');
    uploadedWav.write('WAVE', 8, 'ascii');
    await storage.putObject(uploadInit.asset.r2ObjectKey, uploadedWav);

    const completeUpload = await fetch(`${baseUrl}/api/media/complete-upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId: uploadInit.asset.id, durationSec: 1 })
    });
    assert.equal(completeUpload.status, 200);
    const verifiedUpload = await completeUpload.json();
    assert.equal(verifiedUpload.asset.status, 'verified');

    const txRes = await fetch(`${baseUrl}/api/transcription`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: project.id,
        mediaAssetId: uploadInit.asset.id,
        provider: 'auto',
        language: 'te'
      })
    });
    assert.equal(txRes.status, 202);
    const txData = await txRes.json();
    assert.equal(txData.job.payload.audioObjectKey, uploadInit.asset.r2ObjectKey);
    await worker.runOnce();
    await worker.stop();

    const jobPoll = await (await fetch(`${baseUrl}/api/jobs/${txData.job.id}`, {
      headers: { Authorization: `Bearer ${tokenUser1}` }
    })).json();
    assert.equal(jobPoll.job.status, 'completed');

    // 5. Admin-only reconciliation RBAC check
    const userReconcile = await fetch(`${baseUrl}/api/admin/billing/reconcile`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}` }
    });
    assert.equal(userReconcile.status, 403);
    const adminReconcile = await fetch(`${baseUrl}/api/admin/billing/reconcile`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAdmin}` }
    });
    assert.equal(adminReconcile.status, 503, 'billing reconciliation remains disabled until durable persistence is implemented');

    // 6. Graceful shutdown signals 503 for new requests
    app.beginShutdown();
    const draining = await fetch(`${baseUrl}/api/projects`, { headers: { Authorization: `Bearer ${tokenUser1}` } });
    assert.equal(draining.status, 503);
  } finally {
    server.close();
    await fsp.rm(tempDir, { recursive: true, force: true });
  }
});
