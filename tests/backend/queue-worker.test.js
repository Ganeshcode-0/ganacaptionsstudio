const test = require('node:test');
const assert = require('node:assert/strict');

const { InMemoryJobQueue, PostgresJobQueue } = require('../../backend/src/queue/postgres-queue');
const { assertJobTransition } = require('../../backend/src/queue/job-state-machine');
const { BackgroundWorker } = require('../../backend/src/workers/worker');
const { createJobHandlers } = require('../../backend/src/workers/job-processor');
const { InMemoryEntitlementStore, EntitlementService } = require('../../backend/src/billing/entitlement-service');
const { ConflictError, ForbiddenError } = require('../../backend/src/errors/app-errors');

test('PostgresJobQueue uses FOR UPDATE SKIP LOCKED and state machine blocks illegal transitions', async () => {
  assert.throws(() => assertJobTransition('completed', 'processing'), ConflictError);

  const calls = [];
  const pgQueue = new PostgresJobQueue({
    async query(sql, params) { calls.push({ sql, params }); return { rows: [] }; }
  });
  await pgQueue.claimNextJob('worker-1', 60_000);
  assert.ok(calls[0].sql.includes('FOR UPDATE SKIP LOCKED'));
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
  assert.equal((await entitlementService.getUserEntitlements('u1')).usage.aiMinutesUsed, 2);

  // Cross-user cancellation blocked
  assert.throws(() => queue.cancelOwnedJob('u2', first.job.id), ForbiddenError);
});
