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
    return new Response('', { status: 200 });
  };

  const mockFetch = async (url, init) => {
    if (url.endsWith('/.well-known/jwks.json')) {
      return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
    }
    if (url.includes('/v1/speech-to-text')) {
      return new Response(JSON.stringify({text:'hello world',words:[{text:'hello',type:'word',start:0,end:0.45},{text:'world',type:'word',start:0.45,end:1.0}]}),{status:200});
    }
    if (url.includes(':generateContent')) {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify([{ start: 0, end: 1.0, text: 'hello world' }]) }] } }]
      }), { status: 200 });
    }
    if (url.endsWith('/subscriptions')) {
      return new Response(JSON.stringify({ id: 'sub_app_1' }), { status: 200 });
    }
    if (url.endsWith('/orders')) {
      return new Response(JSON.stringify({ id: 'order_app_1' }), { status: 200 });
    }
    if (url.includes('/payments/')) {
      return new Response(JSON.stringify({ id: 'pay_app_1', status: 'captured', amount: 54900, currency: 'INR' }), { status: 200 });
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
  const providerRegistry = createProviderRegistry({ providers: { geminiApiKey: 'g1', elevenlabsApiKey: 'el-test-key' }, fetchImpl: mockFetch });
  const entStore = new InMemoryEntitlementStore({ planOverrides: { creator: { amountPaise: 79900, razorpayPlanId: 'p_c', isActive: true } } });
  const entitlementService = new EntitlementService(entStore);
  const planCatalog = createPlanCatalog({ creator: { amountPaise: 79900, razorpayPlanId: 'p_c', isActive: true } });
  const billingStore = new InMemoryBillingStore();
  const gateway = new RazorpayGatewayClient({ mode: 'test', keyId: 'rzp_test_id', keySecret: 'rzp_test_sec', fetchImpl: mockFetch });
  const billingService = new BillingService({ gateway, billingRepo: billingStore, planCatalog });
  const authService = new AuthService({ supabaseUrl: cfg.supabase.url, supabasePublishableKey: cfg.supabase.publishableKey, fetchImpl: mockFetch });
  const authMiddleware = createAuthMiddleware({ supabaseUrl: cfg.supabase.url, fetchImpl: mockFetch });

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

    // /ready must fail closed when no live PostgreSQL health check is available.
    const readinessRes = await fetch(`${baseUrl}/ready`);
    const readiness = await readinessRes.json();
    assert.equal(readinessRes.status, 503);
    assert.equal(readiness.ok, false);
    assert.equal(readiness.checks.databaseConfigured, false);
    assert.equal(readiness.checks.databaseReachable, false);

    // 3. ES256 JWKS Authentication & Ownership Isolation
    const nowSec = Math.floor(Date.now() / 1000);
    const tokenUser1 = signEs256Jwt({ sub: '11111111-1111-4111-8111-111111111111', email: 'u1@example.com', exp: nowSec + 300 }, privateKey);
    const tokenUser2 = signEs256Jwt({ sub: '22222222-2222-4222-8222-222222222222', email: 'u2@example.com', exp: nowSec + 300 }, privateKey);
    const tokenAdmin = signEs256Jwt({ sub: '33333333-3333-4333-8333-333333333333', app_metadata: { role: 'admin' }, exp: nowSec + 300 }, privateKey);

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
    await storage.putObject(uploadInit.asset.r2ObjectKey, Buffer.from('RIFF....WAVE'));

    const txRes = await fetch(`${baseUrl}/api/transcription`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: project.id, provider: 'elevenlabs', language: 'te' })
    });
    assert.equal(txRes.status, 202);
    const txData = await txRes.json();
    // Attach key into job payload for worker test run
    queue.jobs.get(txData.job.id).payload.audioObjectKey = uploadInit.asset.r2ObjectKey;
    await worker.runOnce();
    await worker.stop();

    const jobPoll = await (await fetch(`${baseUrl}/api/jobs/${txData.job.id}`, {
      headers: { Authorization: `Bearer ${tokenUser1}` }
    })).json();
    assert.equal(jobPoll.job.status, 'completed');

    // 5. Billing checkout + verify + paid-user entitlements via HTTP API
    const freeUsage = await (await fetch(`${baseUrl}/api/billing/usage`, {
      headers: { Authorization: `Bearer ${tokenUser1}` }
    })).json();
    assert.equal(freeUsage.entitlements.planCode, 'free');
    assert.equal(freeUsage.entitlements.limits.freeTrialMinutes, 1);
    assert.equal(freeUsage.entitlements.limits.freeTrialMinutesUsed, 1);

    const checkoutRes = await fetch(`${baseUrl}/api/billing/checkout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ planCode: 'pro_plus', mode: 'order', currency: 'INR' })
    });
    assert.equal(checkoutRes.status, 201);
    const checkoutData = await checkoutRes.json();
    assert.equal(checkoutData.checkout.razorpayOrderId, 'order_app_1');
    assert.equal(checkoutData.checkout.amountPaise, 54900);

    const orderSig = crypto.createHmac('sha256', 'rzp_test_sec').update('order_app_1|pay_app_1').digest('hex');
    const verifyRes = await fetch(`${baseUrl}/api/billing/verify`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ razorpay_order_id: 'order_app_1', razorpay_payment_id: 'pay_app_1', razorpay_signature: orderSig })
    });
    assert.equal(verifyRes.status, 200);

    entStore.setUserPlan('11111111-1111-4111-8111-111111111111', 'pro_plus', 'active');
    const paidUsage = await (await fetch(`${baseUrl}/api/billing/usage`, {
      headers: { Authorization: `Bearer ${tokenUser1}` }
    })).json();
    assert.equal(paidUsage.entitlements.planCode, 'pro_plus');
    assert.equal(paidUsage.entitlements.limits.aiMinutesLimit, 60);
    assert.equal(paidUsage.entitlements.features.premiereProIntegration, true);
    assert.equal(paidUsage.entitlements.features.claudeMcpEnabled, true);
    assert.equal(paidUsage.entitlements.features.chatgptMcpEnabled, true);

    // Paid user can create >3 projects (free cap is 3)
    for (let i = 0; i < 3; i++) {
      const pRes = await fetch(`${baseUrl}/api/projects`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenUser1}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: `Paid Project ${i + 2}`, language: 'en' })
      });
      assert.equal(pRes.status, 201);
    }

    // 6. Admin-only reconciliation RBAC check
    const userReconcile = await fetch(`${baseUrl}/api/admin/billing/reconcile`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenUser1}` }
    });
    assert.equal(userReconcile.status, 403);
    const adminReconcile = await fetch(`${baseUrl}/api/admin/billing/reconcile`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAdmin}` }
    });
    assert.equal(adminReconcile.status, 200);

    // 6. Graceful shutdown signals 503 for new requests
    app.beginShutdown();
    const draining = await fetch(`${baseUrl}/api/projects`, { headers: { Authorization: `Bearer ${tokenUser1}` } });
    assert.equal(draining.status, 503);
  } finally {
    server.close();
    await fsp.rm(tempDir, { recursive: true, force: true });
  }
});
