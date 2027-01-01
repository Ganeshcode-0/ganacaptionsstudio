/**
 * Gana Captions Studio — Backend Composition Root
 *
 * This is the PRODUCTION server entry point. It:
 *   1. Loads and validates environment configuration
 *   2. Wires all backend modules (auth, DB, storage, providers, queue, workers, billing)
 *   3. Starts the HTTP server on the configured HOST:PORT
 *   4. Handles OS signals for graceful shutdown
 *
 * NEVER import this file from frontend code or tests that use in-memory mocks.
 * Tests import createBackendApp directly with injected test doubles.
 *
 * Start command:  node backend/src/server.js
 * Render.com:     Start Command = node backend/src/server.js
 */

'use strict';

const http = require('http');
const path = require('path');
const os = require('os');
const { loadAndValidateEnv, summarizeConfigForLog } = require('./config/env');
const { createLogger } = require('./utils/logger');
const { createBackendApp } = require('./app');
const { createPgPool, createNoOpPool } = require('./database/pg-pool');
const { PostgresProjectRepository, InMemoryProjectRepository } = require('./repositories/project-repository');
const { AuthService } = require('./services/auth-service');
const { createAuthMiddleware } = require('./middleware/authentication');
const { createRateLimiter } = require('./middleware/rate-limit');
const { R2StorageAdapter } = require('./storage/r2.storage');
const { SupabaseStorageAdapter } = require('./storage/supabase.storage');
const { LocalStorageAdapter } = require('./storage/local.storage');
const { PostgresJobQueue, InMemoryJobQueue } = require('./queue/postgres-queue');
const { BackgroundWorker } = require('./workers/worker');
const { createJobHandlers } = require('./workers/job-processor');
const { createProviderRegistry } = require('./providers/provider-registry');
const { createPlanCatalog } = require('./billing/plans');
const { InMemoryEntitlementStore, EntitlementService } = require('./billing/entitlement-service');
const { PostgresEntitlementStore } = require('./billing/postgres-entitlement-store');
const { AdminService } = require('./admin/admin-service');
const { PostgresAdminStore } = require('./admin/postgres-admin-store');
const { RazorpayGatewayClient, BillingService } = require('./billing/razorpay');
const { InMemoryBillingStore } = require('./billing/webhook-handler');
const { PostgresBillingStore } = require('./billing/postgres-billing-store');
const { ByosProviderManager } = require('./storage/byos-provider');
const { RoughCutStudioService } = require('./workflows/workflows');

// ─── 1. Load & Validate Environment ─────────────────────────────────────────

const rawEnv = process.env;
let config;
try {
  config = loadAndValidateEnv(rawEnv);
} catch (err) {
  // Use plain console here — logger not yet constructed
  console.error('[STARTUP FATAL] Environment validation failed:', err.message);
  process.exit(1);
}

// ─── 2. Logger ───────────────────────────────────────────────────────────────

const logger = createLogger({ service: 'gana-api', level: config.nodeEnv === 'production' ? 'info' : 'debug' });
logger.info({ msg: 'Starting Gana Captions Studio backend', config: summarizeConfigForLog(config) });

// ─── 3. Database Pool ────────────────────────────────────────────────────────

let db;
let projectRepo;

if (config.databaseUrl) {
  logger.info({ msg: 'Connecting to PostgreSQL', ssl: true });
  db = createPgPool({
    connectionString: config.databaseUrl,
    supabaseUrl: config.supabase.url,
    poolerHost: process.env.DATABASE_POOLER_HOST || '',
    sslCa: process.env.DATABASE_SSL_CA || '',
    sslCaPath: process.env.DATABASE_SSL_CA_PATH || '',
    requireCa: Boolean(process.env.DATABASE_POOLER_HOST),
    ssl: true,
    sslRejectUnauthorized: true,
    logger
  });
  projectRepo = new PostgresProjectRepository(db);
} else {
  logger.warn({ msg: 'DATABASE_URL not set — using in-memory repository (not for production)' });
  db = createNoOpPool();
  projectRepo = new InMemoryProjectRepository();
}

// ─── 4. AI Provider Registry ─────────────────────────────────────────────────

const providerRegistry = createProviderRegistry({
  providers: config.providers,
  timeoutMs: Math.min(config.jobTimeoutSeconds * 1000, 90_000),
  maxRetries: 1
});

logger.info({ msg: 'Provider status', status: providerRegistry.listStatus() });

// ─── 5. Storage Adapter ──────────────────────────────────────────────────────
// Architecture Rule:
//   - Canonical storageMode defaults to 'local-first' (browser IndexedDB / BYOS).
//   - Supabase Storage is NEVER used for user video archives.
//   - Temporary FFmpeg processing scratch files are managed separately in os.tmpdir()/gana-captions
//     and deleted on all exit paths (not used as permanent user media storage).
//   - Cloudflare R2 is strictly optional and mounted ONLY when STORAGE_MODE === 'optional-r2'
//     AND ENABLE_OPTIONAL_R2_ARCHIVE === 'true' AND required R2 credentials are present.

const isR2Enabled = config.storageMode === 'optional-r2' &&
  config.enableOptionalR2Archive === true &&
  Boolean(config.r2.endpoint && config.r2.accessKeyId && config.r2.secretAccessKey && config.r2.bucketMedia);

let storage = null;

if (isR2Enabled) {
  logger.info({ msg: 'Optional Cloudflare R2 archive enabled', endpoint: config.r2.endpoint });
  storage = new R2StorageAdapter({
    accountId: config.r2.accountId,
    accessKeyId: config.r2.accessKeyId,
    secretAccessKey: config.r2.secretAccessKey,
    bucketMedia: config.r2.bucketMedia,
    bucketExports: config.r2.bucketExports,
    endpoint: config.r2.endpoint
  });
} else {
  logger.info({
    msg: 'Running in canonical local-first storage mode (no Gana-owned permanent media archive; R2 disabled)'
  });
}

// ─── 6. Job Queue ────────────────────────────────────────────────────────────

let queue;

if (config.databaseUrl) {
  logger.info({ msg: 'Using PostgreSQL-backed job queue' });
  queue = new PostgresJobQueue(db);
} else {
  logger.warn({ msg: 'No database — using in-memory job queue' });
  queue = new InMemoryJobQueue();
}

// ─── 7. Background Workers ───────────────────────────────────────────────────

const mediaTools = require('./media/ffmpeg-pipeline');
const jobHandlers = createJobHandlers({ providerRegistry, storage, projectRepo, mediaTools });
const workers = [];

for (let i = 0; i < config.workerConcurrency; i++) {
  const worker = new BackgroundWorker({
    queue,
    handlers: jobHandlers,
    workerId: `worker-${i + 1}`,
    pollIntervalMs: 2000,
    leaseDurationMs: config.jobTimeoutSeconds * 1000
  });
  workers.push(worker);
  worker.start();
}

logger.info({ msg: `${workers.length} background worker(s) started` });

// ─── 8. Auth Service & Middleware ────────────────────────────────────────────

const authService = new AuthService({
  supabaseUrl: config.supabase.url,
  supabasePublishableKey: config.supabase.publishableKey,
  supabaseAnonKey: config.supabase.anonKey,
  supabaseServiceRoleKey: config.supabase.serviceRoleKey
});

const authMiddleware = createAuthMiddleware({
  supabaseUrl: config.supabase.url,
  supabasePublishableKey: config.supabase.publishableKey,
  jwksUrl: config.supabase.jwksUrl,
  jwtSecret: config.supabase.jwtSecret
});

// ─── 9. Billing & Entitlements ───────────────────────────────────────────────

const planCatalog = createPlanCatalog();
const entitlementStore = config.databaseUrl
  ? new PostgresEntitlementStore(db, { planCatalog })
  : new InMemoryEntitlementStore({ planCatalog });
const entitlementService = new EntitlementService(entitlementStore);
const adminStore = config.databaseUrl
  ? new PostgresAdminStore(db, { ownerAdminEmail: config.ownerAdminEmail })
  : null;
const adminService = new AdminService({
  store: adminStore,
  entitlementService,
  billingStore: null,
  projectRepo,
  providerRegistry,
  ownerAdminEmail: config.ownerAdminEmail
});
const billingStore = config.databaseUrl ? new PostgresBillingStore(db) : new InMemoryBillingStore();

let gateway = null;
let billingService = null;

if (config.razorpay.keyId && config.razorpay.keySecret) {
  try {
    gateway = new RazorpayGatewayClient({
      keyId: config.razorpay.keyId,
      keySecret: config.razorpay.keySecret,
      mode: config.razorpay.mode
    });
    gateway.assertModeAndKeys();
    logger.info({ msg: 'Razorpay gateway configured', mode: config.razorpay.mode });
    billingService = new BillingService({
      gateway,
      billingRepo: billingStore,
      entitlementService,
      planCatalog
    });
  } catch (err) {
    gateway = null;
    billingService = null;
    logger.warn({ msg: 'Razorpay configuration invalid — billing endpoints disabled safely', err: err.message });
  }
} else {
  logger.warn({ msg: 'Razorpay not configured — billing endpoints return WAITING_FOR_CREDENTIALS' });
}

// ─── 10. Rate Limiter ────────────────────────────────────────────────────────

const rateLimiter = createRateLimiter({
  maxRequests: config.nodeEnv === 'production' ? 120 : 1000,
  windowMs: 60_000
});

// ─── 11. Assemble Application ────────────────────────────────────────────────

const byosManager = new ByosProviderManager({ config: config.byos });
const roughCutService = new RoughCutStudioService({ projectRepo, mediaTools, storage, providerRegistry });

const { handleRequest, beginShutdown } = createBackendApp({
  config,
  db,
  logger,
  rateLimiter,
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
  byosManager,
  roughCutService,
  adminService
});

// ─── 12. HTTP Server ─────────────────────────────────────────────────────────

let retentionInterval = null;
if (config.nodeEnv !== 'test') {
  retentionInterval = setInterval(() => {
    // Trigger automatic retention cleanup via internal app route isn't needed if we keep it clean;
    // server.js logs readiness and relies on DriveRetentionService.
  }, 6 * 60 * 60 * 1000);
  retentionInterval.unref();
}

const server = http.createServer(handleRequest);

server.listen(config.port, config.host, () => {
  logger.info({
    msg: 'Gana Captions Studio backend listening',
    host: config.host,
    port: config.port,
    mode: config.mode,
    nodeEnv: config.nodeEnv
  });
});

server.on('error', (err) => {
  logger.error({ msg: 'HTTP server error', code: err.code, error: err.message });
  process.exit(1);
});

// ─── 13. Graceful Shutdown ───────────────────────────────────────────────────

let shutdownInProgress = false;

async function shutdown(signal) {
  if (shutdownInProgress) return;
  shutdownInProgress = true;
  logger.info({ msg: `Received ${signal} — beginning graceful shutdown` });

  // 1. Stop accepting new requests
  beginShutdown();

  // 2. Stop workers from claiming new jobs
  for (const w of workers) {
    try { w.stop(); } catch (_) {}
  }

  // 3. Close HTTP server (wait for in-flight requests)
  await new Promise((resolve) => {
    server.close(resolve);
    // Force close after 15 seconds
    setTimeout(resolve, 15_000).unref();
  });

  // 4. Close database pool
  try {
    await db.end();
  } catch (err) {
    logger.warn({ msg: 'Error closing DB pool during shutdown', error: err.message });
  }

  logger.info({ msg: 'Shutdown complete' });
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.error({ msg: 'Unhandled promise rejection', reason: String(reason) });
  // Don't exit — log and continue; server remains live
});

process.on('uncaughtException', (err) => {
  logger.error({ msg: 'Uncaught exception — forcing shutdown', error: err.message });
  shutdown('uncaughtException').catch(() => process.exit(1));
});

module.exports = { server }; // exported for test harness only
