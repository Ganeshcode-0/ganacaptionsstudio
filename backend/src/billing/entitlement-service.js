/**
 * Central server-authoritative entitlement & retry-safe usage ledger service.
 * Never trusts browser-supplied quota counters. Deduplicates usage by idempotencyKey.
 */

const { QuotaExceededError, ValidationError } = require('../errors/app-errors');
const { createPlanCatalog } = require('./plans');

function currentBillingPeriodStart(now = new Date()) {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

class InMemoryEntitlementStore {
  constructor(options = {}) {
    this.planCatalog = options.planCatalog || createPlanCatalog(options.planOverrides);
    this.userPlans = new Map();
    this.counters = new Map();
    this.ledgerByKey = new Map();
  }

  setUserPlan(userId, planCode, status = 'active') {
    this.userPlans.set(userId, { planCode, status });
  }

  getEffectivePlan(userId) {
    const sub = this.userPlans.get(userId);
    if (sub && ['active', 'authenticated', 'grace_period'].includes(sub.status)) {
      return this.planCatalog.getPlan(sub.planCode) || this.planCatalog.getPlan('free');
    }
    return this.planCatalog.getPlan('free');
  }

  getCounter(userId, period = currentBillingPeriodStart()) {
    const key = `${userId}:${period}`;
    if (!this.counters.has(key)) {
      this.counters.set(key, {
        userId,
        periodStart: period,
        aiMinutesUsed: 0,
        roughCutMinutesUsed: 0,
        exportsCount: 0,
        storageBytesUsed: 0
      });
    }
    return this.counters.get(key);
  }
}

class EntitlementService {
  constructor(store) {
    this.store = store || new InMemoryEntitlementStore();
  }

  getUserEntitlements(userId, period = currentBillingPeriodStart(), options = {}) {
    const usage = this.store.getCounter(userId, period);
    if (options.isOwnerAdmin === true) {
      return {
        planCode: 'owner_admin',
        unlimited: true,
        limits: {
          aiMinutesLimit: null,
          roughCutMinutesLimit: null,
          maxProjects: null,
          maxBrandKits: null,
          maxStorageBytes: null,
          maxExportsPerMonth: null,
          retentionDays: null,
          exportTier: 'unlimited'
        },
        usage: { ...usage },
        remaining: {
          aiMinutes: null,
          roughCutMinutes: null,
          exports: null,
          storageBytes: null
        },
        note: 'Unlimited application entitlements; physical Google Drive space and third-party API quotas still apply.'
      };
    }

    const plan = this.store.getEffectivePlan(userId);
    return {
      planCode: plan.planCode,
      unlimited: false,
      limits: {
        aiMinutesLimit: plan.aiMinutesLimit,
        maxProjects: plan.maxProjects,
        maxBrandKits: plan.maxBrandKits,
        maxStorageBytes: plan.maxStorageBytes,
        maxExportsPerMonth: plan.maxExportsPerMonth,
        retentionDays: plan.retentionDays,
        exportTier: plan.exportTier
      },
      usage: { ...usage },
      remaining: {
        aiMinutes: Math.max(0, plan.aiMinutesLimit - usage.aiMinutesUsed),
        exports: Math.max(0, plan.maxExportsPerMonth - usage.exportsCount),
        storageBytes: Math.max(0, plan.maxStorageBytes - usage.storageBytesUsed)
      }
    };
  }

  assertCanCreateProject(userId, currentProjectCount, options = {}) {
    if (options.isOwnerAdmin === true) {
      return;
    }
    const plan = this.store.getEffectivePlan(userId);
    if (currentProjectCount >= plan.maxProjects) {
      throw new QuotaExceededError(`Project limit reached (${plan.maxProjects}) for plan "${plan.planCode}".`, {
        planCode: plan.planCode,
        limit: plan.maxProjects
      });
    }
  }

  /**
   * Idempotently checks quota and records usage once per (jobId, metricType).
   * Safe against background worker retries or duplicate clicks.
   * Failed jobs must NOT call this method (or pass jobSucceeded: false) so no credits are deducted.
   */
  async assertAndConsumeQuota({
    userId,
    jobId,
    metricType,
    units,
    period = currentBillingPeriodStart(),
    isOwnerAdmin = false,
    jobSucceeded = true,
    provider = null,
    model = null,
    videoDurationSec = null,
    processingDurationSec = null
  }) {
    if (!userId || !jobId || !Number.isInteger(units) || units <= 0) {
      throw new ValidationError('userId, jobId, and positive integer units are required.');
    }
    if (jobSucceeded === false) {
      return { deduplicated: false, deducted: false, skippedReason: 'job_failed' };
    }
    // Delegate to the atomic PostgreSQL usage RPC when the persistent store is active.
    if (typeof this.store.consumeQuotaAtomic === 'function') {
      return this.store.consumeQuotaAtomic({
        userId,
        jobId,
        metricType,
        units,
        period,
        isOwnerAdmin,
        provider,
        model,
        videoDurationSec,
        processingDurationSec
      });
    }
    if (isOwnerAdmin === true) {
      return {
        deduplicated: false,
        deducted: false,
        ownerBypass: true,
        entry: { userId, jobId, metricType, deltaUnits: 0, billingPeriodStart: period, idempotencyKey: `${jobId}:${metricType}:owner` }
      };
    }
    const idempotencyKey = `${jobId}:${metricType}`;
    if (this.store.ledgerByKey.has(idempotencyKey)) {
      return { deduplicated: true, deducted: false, entry: this.store.ledgerByKey.get(idempotencyKey) };
    }

    const plan = this.store.getEffectivePlan(userId);
    const counter = this.store.getCounter(userId, period);

    if (metricType === 'ai_minutes') {
      if (counter.aiMinutesUsed + units > plan.aiMinutesLimit) {
        throw new QuotaExceededError('Monthly AI minutes quota exceeded.', {
          limit: plan.aiMinutesLimit,
          used: counter.aiMinutesUsed,
          requested: units
        });
      }
      counter.aiMinutesUsed += units;
    } else if (metricType === 'rough_cut_minutes') {
      counter.roughCutMinutesUsed = (counter.roughCutMinutesUsed || 0) + units;
    } else if (metricType === 'exports') {
      if (counter.exportsCount + units > plan.maxExportsPerMonth) {
        throw new QuotaExceededError('Monthly export limit exceeded.', {
          limit: plan.maxExportsPerMonth,
          used: counter.exportsCount,
          requested: units
        });
      }
      counter.exportsCount += units;
    } else if (metricType === 'storage_bytes') {
      if (counter.storageBytesUsed + units > plan.maxStorageBytes) {
        throw new QuotaExceededError('Storage quota exceeded.', {
          limit: plan.maxStorageBytes,
          used: counter.storageBytesUsed,
          requested: units
        });
      }
      counter.storageBytesUsed += units;
    } else {
      throw new ValidationError(`Unsupported usage metric "${metricType}".`);
    }

    const entry = { userId, jobId, metricType, deltaUnits: units, billingPeriodStart: period, idempotencyKey };
    this.store.ledgerByKey.set(idempotencyKey, entry);
    return { deduplicated: false, deducted: true, entry, counter: { ...counter } };
  }

  /**
   * Refunds a quota reservation when the upstream transcription fails.
   * PostgreSQL uses the existing refund_usage_quota RPC; the in-memory store
   * reverses the corresponding counter and removes the idempotency ledger row.
   */
  async refundQuota({ jobId, metricType }) {
    if (!jobId || !metricType) {
      throw new ValidationError('jobId and metricType are required to refund quota.');
    }
    if (typeof this.store.refundQuotaAtomic === 'function') {
      return this.store.refundQuotaAtomic({ jobId, metricType });
    }
    const key = String(jobId) + ':' + String(metricType);
    const entry = this.store.ledgerByKey?.get(key);
    if (!entry) return { refunded: false, reason: 'reservation_not_found' };

    const counterKey = entry.userId + ':' + entry.billingPeriodStart;
    const counter = this.store.counters?.get(counterKey);
    if (counter) {
      if (metricType === 'ai_minutes') counter.aiMinutesUsed = Math.max(0, counter.aiMinutesUsed - entry.deltaUnits);
      else if (metricType === 'rough_cut_minutes') counter.roughCutMinutesUsed = Math.max(0, counter.roughCutMinutesUsed - entry.deltaUnits);
      else if (metricType === 'exports') counter.exportsCount = Math.max(0, counter.exportsCount - entry.deltaUnits);
      else if (metricType === 'storage_bytes') counter.storageBytesUsed = Math.max(0, counter.storageBytesUsed - entry.deltaUnits);
    }
    this.store.ledgerByKey.delete(key);
    return { refunded: true, entry };
  }
}

module.exports = {
  currentBillingPeriodStart,
  InMemoryEntitlementStore,
  EntitlementService
};
