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
