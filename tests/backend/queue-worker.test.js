const test = require('node:test');
const assert = require('node:assert/strict');

const { InMemoryJobQueue, PostgresJobQueue, mapJobRow } = require('../../backend/src/queue/postgres-queue');
const { assertJobTransition } = require('../../backend/src/queue/job-state-machine');
const { BackgroundWorker } = require('../../backend/src/workers/worker');
const { createJobHandlers } = require('../../backend/src/workers/job-processor');
const { InMemoryEntitlementStore, EntitlementService } = require('../../backend/src/billing/entitlement-service');
const { ConflictError, ForbiddenError } = require('../../backend/src/errors/app-errors');

test('PostgreSQL queue rows are normalized to the camelCase worker contract', () => {
  const raw = {
    id: 'job-1',
    user_id: 'user-1',
    project_id: 'project-1',
    job_type: 'transcription',
    provider: 'groq',
    status: 'processing',
    priority: 10,
    attempts: 2,
    max_attempts: 3,
    payload_json: { audioObjectKey: 'source/1.wav', durationSec: 60 },
    result_json: null,
    next_run_at: '2026-12-22T10:00:00.000Z',
    lease_owner: 'worker-1',
    locked_until: '2026-12-22T10:01:00.000Z',
    heartbeat_at: '2026-12-22T10:00:10.000Z',
    progress_pct: 35,
    error_code: null,
    error_message: null,
    idempotency_key: 'idem-1',
    created_at: '2026-12-22T09:59:00.000Z'
  };
  const mapped = mapJobRow(raw);
  assert.equal(mapped.userId, 'user-1');
  assert.equal(mapped.projectId, 'project-1');
  assert.equal(mapped.jobType, 'transcription');
  assert.equal(mapped.maxAttempts, 3);
  assert.equal(mapped.attempts, 2);
  assert.equal(mapped.payload.audioObjectKey, 'source/1.wav');
  assert.equal(mapped.leaseOwner, 'worker-1');
  assert.equal(mapped.progressPct, 35);
  assert.equal(mapped.idempotencyKey, 'idem-1');
});

test('PostgresJobQueue uses FOR UPDATE SKIP LOCKED and state machine blocks illegal transitions', async () => {
  assert.throws(() => assertJobTransition('completed', 'processing'), ConflictError);

  const calls = [];
  const pgQueue = new PostgresJobQueue({
    async query(sql, params) { calls.push({ sql, params }); return { rows: [] }; }
  });
  await pgQueue.claimNextJob('worker-1', 60_000);
  assert.ok(calls[0].sql.includes('FOR UPDATE SKIP LOCKED'));
  assert.throws(
    () => new PostgresJobQueue({ async query() { return { rows: [] }; } }, 'export_jobs'),
    /schema-specific queue adapter/
  );
  assert.throws(() => new PostgresJobQueue(null), /requires a database client/);
});

test('Worker refunds transcription usage only after terminal failure, preserving charges through retries', async () => {
  const refunds = [];
  const entitlementService = {
    async assertAndConsumeQuota() { return { deducted: true }; },
    async refundQuota(args) { refunds.push(args); return { refunded: true }; }
  };
  const providerRegistry = {
    get() {
      return {
        async transcribe() {
          const err = new Error('Mock provider failure');
          err.retryable = true;
          throw err;
        }
      };
    }
  };
  const handlers = createJobHandlers({ providerRegistry, entitlementService });
  const ctx = { reportProgress: async () => {}, signal: new AbortController().signal };
  const payload = { userId: 'u1', id: 'job-1', payload: { audioBuffer: Buffer.from('wav'), durationSec: 60 }, attempts: 1, maxAttempts: 3 };

  await assert.rejects(handlers.transcription(payload, ctx), /Mock provider failure/);
  assert.equal(refunds.length, 0, 'a retryable non-terminal failure must keep the single job debit');

  const finalJob = { ...payload, id: 'job-2', attempts: 3, maxAttempts: 3 };
  await assert.rejects(handlers.transcription(finalJob, ctx), /Mock provider failure/);
  assert.deepEqual(refunds, [{ jobId: 'job-2', metricType: 'ai_minutes' }]);
});

test('Worker refunds export usage on non-retryable renderer failure and preserves the renderer error', async () => {
  const refunds = [];
  const entitlementService = {
    async assertAndConsumeQuota() { return { deducted: true }; },
    async refundQuota(args) { refunds.push(args); return { refunded: true }; }
  };
  const mediaTools = {
    async renderExport() {
      const err = new Error('Mock export renderer failed');
      err.retryable = false;
      throw err;
    }
  };
  const handlers = createJobHandlers({ mediaTools, entitlementService });
  const ctx = { reportProgress: async () => {}, signal: new AbortController().signal };

  await assert.rejects(
    handlers.export({ id: 'export-1', userId: 'u1', payload: {}, attempts: 1, maxAttempts: 3 }, ctx),
    /Mock export renderer failed/
  );
  assert.deepEqual(refunds, [{ jobId: 'export-1', metricType: 'exports' }]);
});

test('Worker refunds the original quota debit after a later retry fails terminally', async () => {
  const refunds = [];
  let debitCount = 0;
  const entitlementService = {
    async assertAndConsumeQuota() {
      debitCount += 1;
      return debitCount === 1
        ? { deducted: true, entry: { deltaUnits: 1 } }
        : { deducted: false, deduplicated: true, entryId: 'existing-ledger-entry' };
    },
    async refundQuota(args) { refunds.push(args); return { refunded: true }; }
  };
  const providerRegistry = {
    get() {
      return {
        async transcribe() {
          const err = new Error('provider failed again');
          err.retryable = true;
          throw err;
        }
      };
    }
  };
  const handlers = createJobHandlers({ providerRegistry, entitlementService });
  const ctx = { reportProgress: async () => {}, signal: new AbortController().signal };
  const firstAttempt = {
    id: 'retry-job',
    userId: 'u1',
    attempts: 1,
    maxAttempts: 3,
    payload: { audioBuffer: Buffer.from('wav'), durationSec: 60 }
  };
  await assert.rejects(handlers.transcription(firstAttempt, ctx), /provider failed again/);
  assert.equal(refunds.length, 0);

  const finalAttempt = { ...firstAttempt, attempts: 3 };
  await assert.rejects(handlers.transcription(finalAttempt, ctx), /provider failed again/);
  assert.equal(debitCount, 2);
  assert.deepEqual(refunds, [{ jobId: 'retry-job', metricType: 'ai_minutes' }]);
});

test('BackgroundWorker automatically reclaims expired leases before claiming new jobs', async () => {
  let now = 1_000_000;
  const queue = new InMemoryJobQueue({ nowFn: () => now });
  const enqueued = queue.enqueue({
    userId: 'u1',
    projectId: 'p1',
    jobType: 'translation',
    provider: 'gemini',
    payload: { texts: ['hello'], targetLang: 'te' },
    idempotencyKey: 'lease-auto-recovery'
  });
  const stale = queue.claimNextJob('crashed-worker', 1000);
  assert.equal(stale.id, enqueued.job.id);
  now += 2000;

  const completed = [];
  const worker = new BackgroundWorker({
    workerId: 'recovery-worker',
    queue,
    handlers: {
      translation: async () => {
        completed.push(true);
        return { translated: true };
      }
    },
    heartbeatIntervalMs: 10_000
  });

  assert.equal(await worker.runOnce(), true);
  await worker.stop();
  assert.deepEqual(completed, [true]);
  assert.equal(queue.getOwnedJob('u1', enqueued.job.id).status, 'completed');
});

test('BackgroundWorker retries queue polling after a transient lease-recovery error', async () => {
  let attempts = 0;
  let loggedErrors = 0;
  const queue = {
    async reclaimExpiredLeases() {
      attempts += 1;
      if (attempts === 1) throw new Error('temporary database outage');
      return [];
    },
    async claimNextJob() { return null; }
  };
  const worker = new BackgroundWorker({
    workerId: 'poll-recovery-worker',
    queue,
    handlers: {},
    pollIntervalMs: 10,
    logger: { error() { loggedErrors += 1; } }
  });

  worker.start();
  await new Promise(resolve => setTimeout(resolve, 60));
  await worker.stop();

  assert.ok(attempts >= 2, 'worker must retry after the first poll fails');
  assert.equal(loggedErrors, 1);
});

test('BackgroundWorker refunds a started job when the user explicitly cancels it', async () => {
  const queue = new InMemoryJobQueue();
  const queued = queue.enqueue({
    userId: 'u-cancel',
    projectId: 'p-cancel',
    jobType: 'transcription',
    payload: {},
    idempotencyKey: 'cancel-running-job'
  });
  let started;
  const startedPromise = new Promise(resolve => { started = resolve; });
  const refunds = [];
  const worker = new BackgroundWorker({
    workerId: 'cancel-worker',
    queue,
    heartbeatIntervalMs: 5,
    handlers: {
      async transcription(_job, ctx) {
        started();
        await new Promise(resolve => {
          if (ctx.signal.aborted) return resolve();
          ctx.signal.addEventListener('abort', resolve, { once: true });
        });
        throw new Error('handler interrupted by explicit cancellation');
      },
      async onCancelled(job) {
        refunds.push({ jobId: job.id, metricType: 'ai_minutes' });
      }
    }
  });

  assert.equal(await worker.runOnce(), true);
  await startedPromise;
  queue.cancelOwnedJob('u-cancel', queued.job.id);
  // Keep the test event loop alive long enough for the worker's unref'ed
  // heartbeat to observe the cancellation and abort the handler.
  await new Promise(resolve => setTimeout(resolve, 30));
  await worker.stop();
  assert.deepEqual(refunds, [{ jobId: queued.job.id, metricType: 'ai_minutes' }]);
  assert.equal(queue.getOwnedJob('u-cancel', queued.job.id).status, 'cancelled');
});

test('BackgroundWorker does not refund usage when a worker loses its lease to another attempt', async () => {
  let status = 'processing';
  let heartbeatCount = 0;
  let started;
  const startedPromise = new Promise(resolve => { started = resolve; });
  const refunds = [];
  const job = {
    id: 'lease-lost-job',
    userId: 'u-lease',
    projectId: 'p-lease',
    jobType: 'transcription',
    status: 'processing',
    attempts: 1,
    maxAttempts: 3,
    payload: {}
  };
  const queue = {
    async reclaimExpiredLeases() { return []; },
    async claimNextJob() { return { ...job }; },
    async heartbeat() {
      heartbeatCount += 1;
      return null;
    },
    async getJobStatus() { return status; },
    async completeJob() { throw new Error('should not complete after lease loss'); },
    async failJob() { throw new Error('should not fail a reclaimed job'); }
  };
  const worker = new BackgroundWorker({
    workerId: 'lease-loser',
    queue,
    heartbeatIntervalMs: 5,
    handlers: {
      async transcription(_job, ctx) {
        started();
        await new Promise(resolve => {
          if (ctx.signal.aborted) return resolve();
          ctx.signal.addEventListener('abort', resolve, { once: true });
        });
        throw new Error('lease lost');
      },
      async onCancelled() { refunds.push('unexpected'); }
    }
  });

  assert.equal(await worker.runOnce(), true);
  await startedPromise;
  status = 'queued';
  // Keep the test event loop alive long enough for heartbeat to detect the
  // lost lease, rather than treating that state as a user cancellation.
  await new Promise(resolve => setTimeout(resolve, 30));
  await worker.stop();
  assert.equal(heartbeatCount > 0, true);
  assert.deepEqual(refunds, []);
});

test('BackgroundWorker refunds quota when lease recovery marks the final attempt failed', async () => {
  let fakeNow = 1_000_000;
  const queue = new InMemoryJobQueue({ nowFn: () => fakeNow });
  const queued = queue.enqueue({
    userId: 'u-terminal',
    projectId: 'p-terminal',
    jobType: 'transcription',
    payload: {},
    maxAttempts: 1,
    idempotencyKey: 'terminal-lease-expired'
  });
  const firstClaim = queue.claimNextJob('crashed-worker', 100);
  assert.equal(firstClaim.status, 'processing');
  fakeNow += 1_000;

  const refunds = [];
  const worker = new BackgroundWorker({
    workerId: 'recovery-worker',
    queue,
    handlers: {
      async onTerminalFailure(job) {
        refunds.push({ jobId: job.id, status: job.status, metricType: 'ai_minutes' });
      }
    }
  });

  assert.equal(await worker.runOnce(), false);
  assert.deepEqual(refunds, [{
    jobId: queued.job.id,
    status: 'failed',
    metricType: 'ai_minutes'
  }]);
  assert.equal(queue.getOwnedJob('u-terminal', queued.job.id).status, 'failed');
});

test('BackgroundWorker handles priority claim, idempotent enqueue, crash lease recovery, cancellation, and retry-safe quota billing', async () => {
  let fakeNow = 1_000_000;
  const queue = new InMemoryJobQueue({ nowFn: () => fakeNow });
  const entStore = new InMemoryEntitlementStore();
  const entitlementService = new EntitlementService(entStore);

  const first = queue.enqueue({
    userId: 'u1',
    projectId: 'p1',
    jobType: 'transcription',
    provider: 'gemini',
    priority: 20,
    idempotencyKey: 'job-key-1',
    payload: { audioBuffer: Buffer.from('wav'), durationSec: 120 }
  });
  const dup = queue.enqueue({
    userId: 'u1',
    projectId: 'p1',
    jobType: 'transcription',
    idempotencyKey: 'job-key-1'
  });
  assert.equal(first.created, true);
  assert.equal(dup.created, false);
  assert.equal(dup.job.id, first.job.id);

  // Worker 1 claims and then simulates a crash (lease expires without completion)
  const claimed = queue.claimNextJob('crashed-worker', 5_000);
  assert.equal(claimed.status, 'processing');
  fakeNow += 10_000;
  const reclaimed = queue.reclaimExpiredLeases();
  assert.equal(reclaimed.length, 1);
  assert.equal(reclaimed[0].status, 'queued');

  // Worker 2 recovers and runs handler with mocked provider + entitlement debit
  const mockRegistry = {
    get: () => ({
      transcribe: async () => ({
        provider: 'gemini',
        timing_source: 'asr_word',
        segments: [{ start: 0, end: 1, text: 'hi', words: [] }]
      })
    })
  };
  const handlers = createJobHandlers({ providerRegistry: mockRegistry, entitlementService });
  const worker2 = new BackgroundWorker({ workerId: 'worker-2', queue, handlers, heartbeatIntervalMs: 50 });

  await worker2.runOnce();
  await worker2.stop();

  const done = queue.getOwnedJob('u1', first.job.id);
  assert.equal(done.status, 'completed');
  assert.equal(done.progressPct, 100);
  // Quota consumed once (120s -> 2 minutes) even if retried with same job.id
  await entitlementService.assertAndConsumeQuota({ userId: 'u1', jobId: first.job.id, metricType: 'ai_minutes', units: 2 });
  assert.equal(entitlementService.getUserEntitlements('u1').usage.aiMinutesUsed, 2);

  // Cross-user cancellation blocked
  assert.throws(() => queue.cancelOwnedJob('u2', first.job.id), ForbiddenError);
});
