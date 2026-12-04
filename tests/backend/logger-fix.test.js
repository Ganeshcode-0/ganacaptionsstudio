const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fsp = require('node:fs/promises');

const { createLogger } = require('../../backend/src/utils/logger');
const { loadAndValidateEnv } = require('../../backend/src/config/env');
const { createBackendApp } = require('../../backend/src/app');
const { InMemoryProjectRepository } = require('../../backend/src/repositories/project-repository');
const { InMemoryJobQueue } = require('../../backend/src/queue/postgres-queue');
const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');
const { createPlanCatalog } = require('../../backend/src/billing/plans');
const { InMemoryEntitlementStore, EntitlementService } = require('../../backend/src/billing/entitlement-service');
const { RazorpayGatewayClient, BillingService } = require('../../backend/src/billing/razorpay');
const { InMemoryBillingStore } = require('../../backend/src/billing/webhook-handler');
const { AuthService } = require('../../backend/src/services/auth-service');
const { createAuthMiddleware } = require('../../backend/src/middleware/authentication');

test('logger.js serializes object-style log calls cleanly without [object Object] while preserving redaction', () => {
  const lines = [];
  const logger = createLogger({
    service: 'gana-test',
    level: 'debug',
    sink: (line) => lines.push(line)
  });

  logger.info({ msg: 'Postgres pool connected cleanly', host: 'db.local', secret: 'top_secret_value' });
  logger.error({ message: 'Worker job failed', jobId: 'j_1', token: 'Bearer abc.def.ghi' });
  logger.info('Plain string message', { apiKey: 'AIzaTestSecret12345' });

  assert.equal(lines.length, 3);
  for (const raw of lines) {
    assert.equal(raw.includes('[object Object]'), false);
  }

  const first = JSON.parse(lines[0]);
  assert.equal(first.message, 'Postgres pool connected cleanly');
  assert.equal(first.host, 'db.local');
  assert.equal(first.secret, '[REDACTED]');

  const second = JSON.parse(lines[1]);
  assert.equal(second.message, 'Worker job failed');
  assert.equal(second.jobId, 'j_1');
  assert.equal(second.token, '[REDACTED]');
});

test('Public bootstrap routes /api/rough-cut/capabilities and /api/config succeed without 401 before login', async () => {
  const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gana-pub-routes-'));
  const cfg = loadAndValidateEnv({
    SUPABASE_URL: 'https://bjclzgplwieezifzvhkl.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key',
    ALLOWED_FRONTEND_ORIGINS: 'http://127.0.0.1:5173',
    STORAGE_MODE: 'local-first',
    RAZORPAY_MODE: 'test',
    RAZORPAY_KEY_ID: 'rzp_test_id',
    RAZORPAY_KEY_SECRET: 'rzp_test_sec',
    RAZORPAY_WEBHOOK_SECRET: 'wh_sec_1'
  }, { mode: 'test' });

  const projectRepo = new InMemoryProjectRepository();
  const billingStore = new InMemoryBillingStore();
  const entitlementService = new EntitlementService(new InMemoryEntitlementStore());
  const planCatalog = createPlanCatalog({});

  const authService = new AuthService({ config: cfg });
  const app = createBackendApp({
    config: cfg,
    logger: createLogger({ level: 'error', sink: () => {} }),
    authService,
    authMiddleware: createAuthMiddleware({ authService }),
    projectRepo,
    jobQueue: new InMemoryJobQueue(),
    storage: {
      mode: 'local-first',
      isCloudConfigured: () => false,
      createPresignedUploadUrl: async () => ({}),
      createPresignedDownloadUrl: async () => ({})
    },
    providers: createProviderRegistry({ providers: {} }),
    entitlementService,
    billingService: new BillingService({
      gateway: new RazorpayGatewayClient({ mode: 'test', keyId: 'rzp_test_id', keySecret: 'rzp_test_sec' }),
      billingRepo: billingStore,
      planCatalog
    }),
    billingStore,
    mediaStorageRoot: tempDir,
    uploadDir: path.join(tempDir, 'uploads')
  });

  const server = http.createServer(app.handleRequest);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const capRes = await fetch(`http://127.0.0.1:${port}/api/rough-cut/capabilities`);
    assert.equal(capRes.status, 200);
    const capBody = await capRes.json();
    assert.equal(capBody.success, true);
    assert.ok(capBody.transcription && typeof capBody.transcription === 'object');

    const cfgRes = await fetch(`http://127.0.0.1:${port}/api/config`);
    assert.equal(cfgRes.status, 200);
    const cfgBody = await cfgRes.json();
    assert.equal(cfgBody.success, true);
    assert.ok('supabaseUrl' in cfgBody);
  } finally {
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
    await fsp.rm(tempDir, { recursive: true, force: true });
  }
});
