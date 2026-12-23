/**
 * Standalone background worker loop with concurrency bounds, heartbeats, cancellation,
 * timeout enforcement, lease-loss abort, and graceful drain.
 */

const crypto = require('crypto');

class BackgroundWorker {
  constructor(options = {}) {
    this.workerId = options.workerId || `worker-${crypto.randomUUID().slice(0, 8)}`;
    this.queue = options.queue;
    this.handlers = options.handlers || {};
    this.concurrency = Math.max(1, options.concurrency || 2);
    this.leaseDurationMs = options.leaseDurationMs || 30_000;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs || 5_000;
    this.pollIntervalMs = options.pollIntervalMs || 200;
    this.logger = options.logger || console;
    this.activeJobs = new Map();
    this.running = false;
    this.timer = null;
  }

  async runOnce() {
    if (this.activeJobs.size >= this.concurrency) return false;
    // Recover expired PostgreSQL leases before claiming new work. The UPDATE
    // is atomic, so multiple workers can safely run this on every poll.
    if (typeof this.queue.reclaimExpiredLeases === 'function') {
      const reclaimed = await Promise.resolve(this.queue.reclaimExpiredLeases());
      for (const expiredJob of (Array.isArray(reclaimed) ? reclaimed : [])) {
        if (expiredJob?.status === 'failed' && typeof this.handlers.onTerminalFailure === 'function') {
          try {
            await this.handlers.onTerminalFailure(expiredJob);
          } catch (err) {
            this.logger?.error?.('[GanaWorker] Terminal lease-failure quota refund failed:', err?.message || err);
          }
        }
      }
    }
    const job = await Promise.resolve(this.queue.claimNextJob(this.workerId, this.leaseDurationMs));
    if (!job) return false;

    const controller = new AbortController();
    const tracker = { job, controller, promise: null };
    this.activeJobs.set(job.id, tracker);

    tracker.promise = this.executeJob(job, controller).finally(() => {
      this.activeJobs.delete(job.id);
    });
    return true;
  }

  async _isJobCancelled(jobId) {
    if (typeof this.queue.getJobStatus !== 'function') return false;
    try {
      return await Promise.resolve(this.queue.getJobStatus(jobId)) === 'cancelled';
    } catch (_) {
      return false;
    }
  }

  async _refundCancelledJob(job) {
    if (await this._isJobCancelled(job.id) && typeof this.handlers.onCancelled === 'function') {
      try {
        await this.handlers.onCancelled(job);
      } catch (err) {
        this.logger?.error?.('[GanaWorker] Cancellation quota refund failed:', err?.message || err);
      }
    }
  }

  async executeJob(job, controller) {
    const handler = this.handlers[job.jobType];
    if (typeof handler !== 'function') {
      await Promise.resolve(this.queue.failJob(job.id, this.workerId, {
        code: 'UNKNOWN_JOB_TYPE',
        message: `No handler registered for "${job.jobType}".`,
        retryable: false
      }));
      return;
    }

    const hbTimer = setInterval(async () => {
      try {
        const alive = await Promise.resolve(this.queue.heartbeat(job.id, this.workerId, this.leaseDurationMs));
        if (!alive) {
          controller.abort(new Error('Job lease lost or cancelled'));
        }
      } catch (_) {}
    }, this.heartbeatIntervalMs);
    if (typeof hbTimer.unref === 'function') hbTimer.unref();

    try {
      const ctx = {
        workerId: this.workerId,
        signal: controller.signal,
        isCancelled: async () => await this._isJobCancelled(job.id),
        reportProgress: async (pct) => {
          const updated = await Promise.resolve(this.queue.heartbeat(job.id, this.workerId, this.leaseDurationMs, pct));
          if (!updated) controller.abort(new Error('Job cancelled or lease expired'));
        }
      };
      const result = await handler(job, ctx);
      if (controller.signal.aborted) {
        await this._refundCancelledJob(job);
        return;
      }
      await Promise.resolve(this.queue.completeJob(job.id, this.workerId, result || {}));
    } catch (err) {
      if (controller.signal.aborted) {
        // Cancellation is terminal and refunds its reservation; lease loss is
        // not cancellation because another worker may continue the same job.
        await this._refundCancelledJob(job);
        return;
      }
      await Promise.resolve(this.queue.failJob(job.id, this.workerId, {
        code: err.code || 'WORKER_EXECUTION_ERROR',
        message: err.message,
        retryable: err.retryable !== false
      }));
    } finally {
      clearInterval(hbTimer);
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    const tick = async () => {
      if (!this.running) return;
      try {
        while (this.running && this.activeJobs.size < this.concurrency) {
          const claimed = await this.runOnce();
          if (!claimed) break;
        }
      } catch (err) {
        // A transient PostgreSQL outage must not permanently stop the worker
        // polling loop. Log and retry on the next scheduled tick.
        this.logger?.error?.('[GanaWorker] Queue polling failed:', err?.message || err);
      }
      if (this.running) {
        this.timer = setTimeout(tick, this.pollIntervalMs);
        if (typeof this.timer.unref === 'function') this.timer.unref();
      }
    };
    tick();
  }

  async stop({ abortActive = false } = {}) {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (abortActive) {
      for (const tracker of this.activeJobs.values()) {
        tracker.controller.abort(new Error('Worker shutting down'));
      }
    }
    await Promise.allSettled([...this.activeJobs.values()].map(t => t.promise));
  }
}

// ─── Standalone Worker Process Runner (Render Worker Service) ────────────────

if (require.main === module) {
  const path = require('path');
  const os = require('os');
  const { loadAndValidateEnv, summarizeConfigForLog } = require('../config/env');
  const { createLogger } = require('../utils/logger');
  const { createPgPool, createNoOpPool } = require('../database/pg-pool');
  const { PostgresProjectRepository, InMemoryProjectRepository } = require('../repositories/project-repository');
  const { R2StorageAdapter } = require('../storage/r2.storage');
  const { SupabaseStorageAdapter } = require('../storage/supabase.storage');
  const { LocalStorageAdapter } = require('../storage/local.storage');
  const { PostgresJobQueue, InMemoryJobQueue } = require('../queue/postgres-queue');
  const { createProviderRegistry } = require('../providers/provider-registry');
  const { createJobHandlers } = require('./job-processor');
  const { createPlanCatalog } = require('../billing/plans');
  const { InMemoryEntitlementStore, EntitlementService } = require('../billing/entitlement-service');
  const { PostgresEntitlementStore } = require('../billing/postgres-entitlement-store');
  const mediaTools = require('../media/ffmpeg-pipeline');

  let config;
  try {
    config = loadAndValidateEnv(process.env);
  } catch (err) {
    console.error('[WORKER FATAL] Environment validation failed:', err.message);
    process.exit(1);
  }

  const logger = createLogger({ service: 'gana-worker', level: config.nodeEnv === 'production' ? 'info' : 'debug' });
  logger.info({ msg: 'Starting Gana Captions Studio background worker process', config: summarizeConfigForLog(config) });

  let db;
  let projectRepo;
  if (config.databaseUrl) {
    db = createPgPool({
      connectionString: config.databaseUrl,
      ssl: true,
      sslRejectUnauthorized: config.nodeEnv === 'production',
      logger
    });
    projectRepo = new PostgresProjectRepository(db);
  } else {
    logger.warn({ msg: 'DATABASE_URL not set — using in-memory queue and repository' });
    db = createNoOpPool();
    projectRepo = new InMemoryProjectRepository();
  }

  const providerRegistry = createProviderRegistry({
    providers: config.providers,
    timeoutMs: config.jobTimeoutSeconds * 1000,
    maxRetries: 2
  });

  const isR2Enabled = config.storageMode === 'optional-r2' &&
    config.enableOptionalR2Archive === true &&
    Boolean(config.r2.endpoint && config.r2.accessKeyId && config.r2.secretAccessKey && config.r2.bucketMedia);

  let storage = null;
  if (isR2Enabled) {
    storage = new R2StorageAdapter({
      accountId: config.r2.accountId,
      accessKeyId: config.r2.accessKeyId,
      secretAccessKey: config.r2.secretAccessKey,
      bucketMedia: config.r2.bucketMedia,
      bucketExports: config.r2.bucketExports,
      endpoint: config.r2.endpoint
    });
  } else {
    logger.info({ msg: 'Worker running in local-first mode (no Gana-owned archive storage; temp processing uses isolated scratch files with guaranteed cleanup)' });
  }

  const queue = config.databaseUrl ? new PostgresJobQueue(db) : new InMemoryJobQueue();
  const planCatalog = createPlanCatalog();
  const entitlementStore = config.databaseUrl
    ? new PostgresEntitlementStore(db, { planCatalog })
    : new InMemoryEntitlementStore({ planCatalog });
  const entitlementService = new EntitlementService(entitlementStore);
  const jobHandlers = createJobHandlers({ providerRegistry, storage, projectRepo, mediaTools, entitlementService });

  const workers = [];
  const concurrency = config.workerConcurrency || 2;
  for (let i = 0; i < concurrency; i++) {
    const worker = new BackgroundWorker({
      queue,
      handlers: jobHandlers,
      workerId: `worker-${process.pid}-${i + 1}`,
      pollIntervalMs: 2000,
      leaseDurationMs: config.jobTimeoutSeconds * 1000
    });
    workers.push(worker);
    worker.start();
  }
  logger.info({ msg: `${workers.length} worker threads active and listening for jobs` });

  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ msg: `Worker received ${signal} — draining active jobs` });
    await Promise.all(workers.map(w => w.stop({ abortActive: false })));
    try { await db.end(); } catch (_) {}
    logger.info({ msg: 'Worker shutdown complete' });
    process.exit(0);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = { BackgroundWorker };
