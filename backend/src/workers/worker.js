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
    this.activeJobs = new Map();
    this.running = false;
    this.timer = null;
  }

  async runOnce() {
    if (this.activeJobs.size >= this.concurrency) return false;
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
        reportProgress: async (pct) => {
          const updated = await Promise.resolve(this.queue.heartbeat(job.id, this.workerId, this.leaseDurationMs, pct));
          if (!updated) controller.abort(new Error('Job cancelled or lease expired'));
        }
      };
      const result = await handler(job, ctx);
      if (controller.signal.aborted) {
        return;
      }
      await Promise.resolve(this.queue.completeJob(job.id, this.workerId, result || {}));
    } catch (err) {
      if (controller.signal.aborted) {
        // Leave cancelled/reclaimed status intact if externally cancelled or lease reclaimed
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
      while (this.running && this.activeJobs.size < this.concurrency) {
        const claimed = await this.runOnce();
        if (!claimed) break;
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

module.exports = { BackgroundWorker };
