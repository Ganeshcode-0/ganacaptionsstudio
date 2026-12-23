/**
 * PostgreSQL atomic job queue adapter (`FOR UPDATE SKIP LOCKED`, leases, heartbeats,
 * idempotency keys, crash recovery) plus in-memory queue mirror for deterministic unit tests.
 */

const crypto = require('crypto');
const { ConflictError, ForbiddenError, NotFoundError } = require('../errors/app-errors');
const { assertJobTransition, computeRetryDelayMs } = require('./job-state-machine');

function parseJsonField(value, fallback = {}) {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch (_) { return fallback; }
}

function mapJobRow(row, table = 'ai_jobs') {
  if (!row) return null;
  const payload = table === 'export_jobs'
    ? parseJsonField(row.export_settings_json, {})
    : parseJsonField(row.payload_json, {});
  const result = parseJsonField(row.result_json, null);
  return {
    ...row,
    id: row.id,
    userId: row.user_id ?? row.userId,
    projectId: row.project_id ?? row.projectId,
    jobType: row.job_type || (table === 'export_jobs' ? 'export' : row.jobType),
    provider: row.provider ?? null,
    status: row.status,
    priority: row.priority,
    attempts: Number(row.attempts || 0),
    maxAttempts: Number(row.max_attempts ?? row.maxAttempts ?? 0),
    nextRunAt: row.next_run_at ?? row.nextRunAt,
    leaseOwner: row.lease_owner ?? row.leaseOwner ?? null,
    lockedUntil: row.locked_until ?? row.lockedUntil ?? null,
    heartbeatAt: row.heartbeat_at ?? row.heartbeatAt ?? null,
    progressPct: Number(row.progress_pct ?? row.progressPct ?? 0),
    payload,
    result,
    errorCode: row.error_code ?? row.errorCode ?? null,
    errorMessage: row.error_message ?? row.errorMessage ?? null,
    idempotencyKey: row.idempotency_key ?? row.idempotencyKey,
    createdAt: row.created_at ?? row.createdAt,
    completedAt: row.completed_at ?? row.completedAt ?? null
  };
}

class PostgresJobQueue {
  constructor(db, table = 'ai_jobs') {
    if (table !== 'ai_jobs') {
      throw new Error('PostgresJobQueue supports ai_jobs only. export_jobs requires its own schema-specific queue adapter.');
    }
    if (!db || typeof db.query !== 'function') {
      throw new Error('PostgresJobQueue requires a database client with query().');
    }
    this.db = db;
    this.table = table;
  }

  async enqueue(jobSpec) {
    const res = await this.db.query(
      `INSERT INTO ${this.table}
        (user_id, project_id, job_type, provider, priority, max_attempts, payload_json, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING *`,
      [
        jobSpec.userId,
        jobSpec.projectId,
        jobSpec.jobType,
        jobSpec.provider || null,
        jobSpec.priority || 10,
        jobSpec.maxAttempts || 3,
        JSON.stringify(jobSpec.payload || {}),
        jobSpec.idempotencyKey
      ]
    );
    if (res.rows.length > 0) return { created: true, job: mapJobRow(res.rows[0], this.table) };
    const existing = await this.db.query(
      `SELECT * FROM ${this.table} WHERE idempotency_key = $1`,
      [jobSpec.idempotencyKey]
    );
    return { created: false, job: mapJobRow(existing.rows[0], this.table) };
  }

  async claimNextJob(workerId, leaseDurationMs = 60_000) {
    const lockUntilIso = new Date(Date.now() + leaseDurationMs).toISOString();
    const res = await this.db.query(
      `WITH candidate AS (
         SELECT id FROM ${this.table}
         WHERE status IN ('queued', 'retry_wait') AND next_run_at <= NOW()
         ORDER BY priority DESC, next_run_at ASC
         FOR UPDATE SKIP LOCKED
         LIMIT 1
       )
       UPDATE ${this.table} j
       SET status = 'processing',
           lease_owner = $1,
           locked_until = $2,
           heartbeat_at = NOW(),
           attempts = j.attempts + 1
       FROM candidate
       WHERE j.id = candidate.id
       RETURNING j.*`,
      [workerId, lockUntilIso]
    );
    return mapJobRow(res.rows[0], this.table);
  }

  async heartbeat(jobId, workerId, leaseDurationMs = 60_000, progressPct) {
    const lockUntilIso = new Date(Date.now() + leaseDurationMs).toISOString();
    const res = await this.db.query(
      `UPDATE ${this.table}
       SET locked_until = $3,
           heartbeat_at = NOW(),
           progress_pct = COALESCE($4, progress_pct)
       WHERE id = $1 AND lease_owner = $2 AND status = 'processing'
       RETURNING *`,
      [jobId, workerId, lockUntilIso, progressPct ?? null]
    );
    return mapJobRow(res.rows[0], this.table);
  }

  async reclaimExpiredLeases() {
    const res = await this.db.query(
      `UPDATE ${this.table}
       SET status = CASE WHEN attempts < max_attempts THEN 'queued' ELSE 'failed' END,
           lease_owner = NULL,
           locked_until = NULL,
           error_code = CASE WHEN attempts >= max_attempts THEN 'LEASE_EXPIRED_MAX_ATTEMPTS' ELSE 'LEASE_RECLAIMED' END
       WHERE status = 'processing' AND locked_until < NOW()
       RETURNING *`
    );
    return res.rows.map(row => mapJobRow(row, this.table));
  }

  async completeJob(jobId, workerId, result = {}) {
    const res = await this.db.query(
      `UPDATE ${this.table}
       SET status = 'completed',
           progress_pct = 100,
           result_json = $3,
           lease_owner = NULL,
           locked_until = NULL,
           completed_at = NOW()
       WHERE id = $1 AND lease_owner = $2 AND status = 'processing'
       RETURNING *`,
      [jobId, workerId, JSON.stringify(result)]
    );
    if (res.rows.length === 0) {
      const check = await this.db.query(`SELECT status, lease_owner FROM ${this.table} WHERE id = $1`, [jobId]);
      if (check.rows.length === 0) throw new NotFoundError('Job not found.');
      throw new ConflictError('Worker no longer holds lease on job.');
    }
    return mapJobRow(res.rows[0], this.table);
  }

  async failJob(jobId, workerId, errInfo = {}, retryBaseDelayMs = 2000) {
    const current = await this.db.query(`SELECT attempts, max_attempts FROM ${this.table} WHERE id = $1 AND lease_owner = $2`, [jobId, workerId]);
    if (current.rows.length === 0) {
      const check = await this.db.query(`SELECT status FROM ${this.table} WHERE id = $1`, [jobId]);
      if (check.rows.length === 0) throw new NotFoundError('Job not found.');
      throw new ConflictError('Worker no longer holds lease on job.');
    }
    const { attempts, max_attempts } = current.rows[0];
    const canRetry = errInfo.retryable !== false && attempts < max_attempts;
    const nextStatus = canRetry ? 'retry_wait' : 'failed';
    const nextRunAt = canRetry ? new Date(Date.now() + computeRetryDelayMs(attempts, retryBaseDelayMs)).toISOString() : null;

    const res = await this.db.query(
      `UPDATE ${this.table}
       SET status = $3,
           error_code = $4,
           error_message = $5,
           next_run_at = COALESCE($6::timestamptz, next_run_at),
           lease_owner = NULL,
           locked_until = NULL
       WHERE id = $1 AND lease_owner = $2
       RETURNING *`,
      [jobId, workerId, nextStatus, errInfo.code || 'JOB_ERROR', errInfo.message || 'Job execution failed.', nextRunAt]
    );
    return mapJobRow(res.rows[0], this.table);
  }

  async cancelOwnedJob(userId, jobId) {
    const check = await this.db.query(`SELECT * FROM ${this.table} WHERE id = $1`, [jobId]);
    if (check.rows.length === 0) throw new NotFoundError('Job not found.');
    if (check.rows[0].user_id !== userId) throw new ForbiddenError('Cannot cancel another user job.');
    const job = check.rows[0];
    if (['completed', 'failed', 'cancelled'].includes(job.status)) {
      return mapJobRow(job, this.table);
    }
    const res = await this.db.query(
      `UPDATE ${this.table}
       SET status = 'cancelled',
           lease_owner = NULL,
           locked_until = NULL
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [jobId, userId]
    );
    return mapJobRow(res.rows[0], this.table);
  }

  async getJobStatus(jobId) {
    const res = await this.db.query(`SELECT status FROM ${this.table} WHERE id = $1`, [jobId]);
    return res.rows[0]?.status || null;
  }

  async getOwnedJob(userId, jobId) {
    const res = await this.db.query(
      `SELECT * FROM ${this.table} WHERE id = $1`,
      [jobId]
    );
    if (res.rows.length === 0) throw new NotFoundError('Job not found.');
    if (res.rows[0].user_id !== userId) throw new ForbiddenError('Cannot view another user job.');
    return mapJobRow(res.rows[0], this.table);
  }
}

class InMemoryJobQueue {
  constructor(options = {}) {
    this.nowFn = options.nowFn || (() => Date.now());
    this.jobs = new Map();
    this.byIdempotency = new Map();
  }

  enqueue(jobSpec) {
    if (this.byIdempotency.has(jobSpec.idempotencyKey)) {
      const existing = this.jobs.get(this.byIdempotency.get(jobSpec.idempotencyKey));
      return { created: false, job: { ...existing } };
    }
    const nowIso = new Date(this.nowFn()).toISOString();
    const job = {
      id: jobSpec.id || crypto.randomUUID(),
      userId: jobSpec.userId,
      projectId: jobSpec.projectId,
      jobType: jobSpec.jobType,
      provider: jobSpec.provider || null,
      status: 'queued',
      priority: jobSpec.priority ?? 10,
      attempts: 0,
      maxAttempts: jobSpec.maxAttempts ?? 3,
      nextRunAt: this.nowFn(),
      leaseOwner: null,
      lockedUntil: null,
      heartbeatAt: null,
      progressPct: 0,
      payload: jobSpec.payload || {},
      result: null,
      errorCode: null,
      errorMessage: null,
      idempotencyKey: jobSpec.idempotencyKey,
      createdAt: nowIso
    };
    this.jobs.set(job.id, job);
    this.byIdempotency.set(job.idempotencyKey, job.id);
    return { created: true, job: { ...job } };
  }

  claimNextJob(workerId, leaseDurationMs = 30_000) {
    const now = this.nowFn();
    const eligible = [...this.jobs.values()]
      .filter(j => (j.status === 'queued' || j.status === 'retry_wait') && j.nextRunAt <= now)
      .sort((a, b) => (b.priority - a.priority) || (a.nextRunAt - b.nextRunAt));

    if (eligible.length === 0) return null;
    const job = eligible[0];
    if (job.status === 'retry_wait') {
      assertJobTransition('retry_wait', 'queued');
    }
    assertJobTransition('queued', 'processing');

    job.status = 'processing';
    job.leaseOwner = workerId;
    job.lockedUntil = now + leaseDurationMs;
    job.heartbeatAt = now;
    job.attempts += 1;
    return { ...job };
  }

  heartbeat(jobId, workerId, leaseDurationMs = 30_000, progressPct) {
    const job = this.jobs.get(jobId);
    if (!job || job.status !== 'processing' || job.leaseOwner !== workerId) return null;
    const now = this.nowFn();
    job.lockedUntil = now + leaseDurationMs;
    job.heartbeatAt = now;
    if (progressPct !== undefined) job.progressPct = Math.max(0, Math.min(100, progressPct));
    return { ...job };
  }

  completeJob(jobId, workerId, result = {}) {
    const job = this.jobs.get(jobId);
    if (!job) throw new NotFoundError('Job not found.');
    if (job.leaseOwner !== workerId) throw new ConflictError('Worker no longer holds lease on job.');
    assertJobTransition(job.status, 'completed');
    job.status = 'completed';
    job.progressPct = 100;
    job.result = result;
    job.leaseOwner = null;
    job.lockedUntil = null;
    job.completedAt = new Date(this.nowFn()).toISOString();
    return { ...job };
  }

  failJob(jobId, workerId, errInfo = {}, retryBaseDelayMs = 2000) {
    const job = this.jobs.get(jobId);
    if (!job) throw new NotFoundError('Job not found.');
    if (job.leaseOwner !== workerId) throw new ConflictError('Worker no longer holds lease on job.');

    const canRetry = errInfo.retryable !== false && job.attempts < job.maxAttempts;
    const nextStatus = canRetry ? 'retry_wait' : 'failed';
    assertJobTransition(job.status, nextStatus);

    job.status = nextStatus;
    job.errorCode = errInfo.code || 'JOB_ERROR';
    job.errorMessage = errInfo.message || 'Job execution failed.';
    job.leaseOwner = null;
    job.lockedUntil = null;
    if (canRetry) {
      job.nextRunAt = this.nowFn() + computeRetryDelayMs(job.attempts, retryBaseDelayMs);
    }
    return { ...job };
  }

  cancelOwnedJob(userId, jobId) {
    const job = this.jobs.get(jobId);
    if (!job) throw new NotFoundError('Job not found.');
    if (job.userId !== userId) throw new ForbiddenError('Cannot cancel another user job.');
    if (job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      return { ...job };
    }
    assertJobTransition(job.status, 'cancelled');
    job.status = 'cancelled';
    job.leaseOwner = null;
    job.lockedUntil = null;
    return { ...job };
  }

  reclaimExpiredLeases() {
    const now = this.nowFn();
    const reclaimed = [];
    for (const job of this.jobs.values()) {
      if (job.status === 'processing' && job.lockedUntil !== null && job.lockedUntil < now) {
        if (job.attempts < job.maxAttempts) {
          job.status = 'queued';
          job.nextRunAt = now;
          job.errorCode = 'LEASE_RECLAIMED';
        } else {
          job.status = 'failed';
          job.errorCode = 'LEASE_EXPIRED_MAX_ATTEMPTS';
        }
        job.leaseOwner = null;
        job.lockedUntil = null;
        reclaimed.push({ ...job });
      }
    }
    return reclaimed;
  }

  getJobStatus(jobId) {
    return this.jobs.get(jobId)?.status || null;
  }

  getOwnedJob(userId, jobId) {
    const job = this.jobs.get(jobId);
    if (!job) throw new NotFoundError('Job not found.');
    if (job.userId !== userId) throw new ForbiddenError('Cannot view another user job.');
    return { ...job };
  }
}

module.exports = {
  PostgresJobQueue,
  InMemoryJobQueue,
  mapJobRow
};
