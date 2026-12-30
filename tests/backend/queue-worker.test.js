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
    provider: 'elevenlabs',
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
    get: name => {
      assert.equal(name, 'elevenlabs');
      return {
        requireConfigured() {},
        transcribe: async (_audio, options) => {
          assert.equal(options.model, 'scribe_v1');
          return {
            provider: 'elevenlabs',
            model: 'scribe_v1',
            timing_source: 'asr_word',
            segments: [{ start: 0, end: 1, text: 'hi', words: [] }]
          };
        }
      };
    },
    resolveModel: (name, model) => {
      assert.equal(name, 'elevenlabs');
      return model || 'scribe_v1';
    }
  };
  const handlers = createJobHandlers({ providerRegistry: mockRegistry, entitlementService });
  const worker2 = new BackgroundWorker({ workerId: 'worker-2', queue, handlers, heartbeatIntervalMs: 50 });

  await worker2.runOnce();
  await worker2.stop();

  const done = queue.getOwnedJob('u1', first.job.id);
  assert.equal(done.status, 'completed');
  assert.equal(done.progressPct, 100);
  // The first two minutes are lifetime trial credits, not monthly allowance.
  assert.equal((await entitlementService.getUserEntitlements('u1')).usage.aiMinutesUsed, 0);
  assert.equal((await entitlementService.getTrialUsage('u1')).usedMinutes, 2);

  // Cross-user cancellation blocked
  assert.throws(() => queue.cancelOwnedJob('u2', first.job.id), ForbiddenError);
});


test('Background transcription worker rejects queued jobs that request a non-ElevenLabs ASR provider', async () => {
  let providerLookups = 0;
  const handlers = createJobHandlers({
    providerRegistry: {
      get() { providerLookups += 1; throw new Error('No provider should be selected'); },
      resolveModel() { throw new Error('No model should be resolved'); }
    }
  });
  await assert.rejects(
    handlers.transcription({
      provider: 'groq',
      payload: { provider: 'groq', audioBuffer: Buffer.from('audio') },
      userId: 'u1',
      id: 'legacy-job'
    }, { reportProgress: async () => {} }),
    /only ElevenLabs is enabled/i
  );
  assert.equal(providerLookups, 0);
});


test('Transcription worker consumes trial before monthly minutes and rolls both back after provider failure', async () => {
  const store = new InMemoryEntitlementStore();
  store.setUserPlan('paid-user', 'pro_creator');
  const entitlementService = new EntitlementService(store);
  let shouldFail = true;
  const registry = {
    get: () => ({
      requireConfigured() {},
      transcribe: async (_audio, options) => {
        assert.equal(options.model, 'scribe_v1');
        if (shouldFail) throw new Error('temporary provider failure');
        return { provider: 'elevenlabs', model: 'scribe_v1', segments: [] };
      }
    }),
    resolveModel: () => 'scribe_v1'
  };
  const handlers = createJobHandlers({ providerRegistry: registry, entitlementService });
  const job = {
    id: 'trial-monthly-job',
    userId: 'paid-user',
    provider: 'elevenlabs',
    payload: { audioBuffer: Buffer.from('audio'), durationSec: 180 }
  };
  const ctx = { reportProgress: async () => {} };

  await assert.rejects(handlers.transcription(job, ctx), /temporary provider failure/);
  assert.deepEqual(await entitlementService.getTrialUsage('paid-user'), {
    usedMinutes: 0, reservedMinutes: 0, remainingMinutes: 2
  });
  assert.equal((await entitlementService.getUserEntitlements('paid-user')).usage.aiMinutesUsed, 0);

  shouldFail = false;
  await handlers.transcription(job, ctx);
  assert.deepEqual(await entitlementService.getTrialUsage('paid-user'), {
    usedMinutes: 2, reservedMinutes: 0, remainingMinutes: 0
  });
  assert.equal((await entitlementService.getUserEntitlements('paid-user')).usage.aiMinutesUsed, 1);
});
