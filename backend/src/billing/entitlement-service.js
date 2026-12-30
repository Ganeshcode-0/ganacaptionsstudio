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
    this.trialUsage = new Map();
    this.trialLedgerByJobId = new Map();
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

  getTrialUsage(userId) {
    const record = this.trialUsage.get(userId) || { usedMinutes: 0, reservedMinutes: 0 };
    return {
      usedMinutes: record.usedMinutes,
      reservedMinutes: record.reservedMinutes,
      remainingMinutes: Math.max(0, 2 - record.usedMinutes - record.reservedMinutes)
    };
  }

  async reserveTrialMinutes({ userId, jobId, units }) {
    if (!userId || !jobId || !Number.isInteger(units) || units <= 0) {
      throw new ValidationError('userId, jobId, and positive trial minutes are required.');
    }
    const old = this.trialLedgerByJobId.get(jobId);
    if (old && old.userId !== userId) throw new ValidationError('Trial reservation job belongs to a different user.');
    if (old?.status === 'consumed') return { reservedMinutes: old.minutes, alreadyConsumed: true, deduplicated: true };
    if (old?.status === 'reserved') return { reservedMinutes: old.minutes, alreadyReserved: true, deduplicated: true };

    const usage = this.trialUsage.get(userId) || { usedMinutes: 0, reservedMinutes: 0 };
    const reservedMinutes = Math.min(units, Math.max(0, 2 - usage.usedMinutes - usage.reservedMinutes));
    if (!reservedMinutes) {
      this.trialUsage.set(userId, usage);
      return { reservedMinutes: 0 };
    }
    usage.reservedMinutes += reservedMinutes;
    this.trialUsage.set(userId, usage);
    this.trialLedgerByJobId.set(jobId, { userId, minutes: reservedMinutes, status: 'reserved' });
    return { reservedMinutes };
  }

  async commitTrialMinutes({ jobId }) {
    const entry = this.trialLedgerByJobId.get(jobId);
    if (!entry) return { committed: false, reason: 'not_found' };
    if (entry.status === 'consumed') return { committed: true, alreadyCommitted: true, minutes: entry.minutes };
    if (entry.status !== 'reserved') return { committed: false, reason: entry.status };
    const usage = this.trialUsage.get(entry.userId) || { usedMinutes: 0, reservedMinutes: 0 };
    usage.reservedMinutes = Math.max(0, usage.reservedMinutes - entry.minutes);
    usage.usedMinutes = Math.min(2, usage.usedMinutes + entry.minutes);
    entry.status = 'consumed';
    this.trialUsage.set(entry.userId, usage);
    this.trialLedgerByJobId.set(jobId, entry);
    return { committed: true, minutes: entry.minutes };
  }

  async releaseTrialMinutes({ jobId }) {
    const entry = this.trialLedgerByJobId.get(jobId);
    if (!entry || entry.status !== 'reserved') return { released: false, reason: entry?.status || 'not_found' };
    const usage = this.trialUsage.get(entry.userId) || { usedMinutes: 0, reservedMinutes: 0 };
    usage.reservedMinutes = Math.max(0, usage.reservedMinutes - entry.minutes);
    entry.status = 'refunded';
    this.trialUsage.set(entry.userId, usage);
    this.trialLedgerByJobId.set(jobId, entry);
    return { released: true, minutes: entry.minutes };
  }
}

class EntitlementService {
  constructor(store) {
    this.store = store || new InMemoryEntitlementStore();
  }

  async getUserEntitlements(userId, period = currentBillingPeriodStart(), options = {}) {
    const usage = await this.store.getCounter(userId, period);
    if (options.isOwnerAdmin === true) {
      return {
        planCode: 'owner_admin',
        unlimited: true,
        limits: {
          aiMinutesLimit: null,
          roughCutMinutesLimit: null,
          freeTrialMinutes: 2,
          firstTwoMinutesFree: true,
          maxProjects: null,
          maxBrandKits: null,
          maxStorageBytes: null,
          maxFileUploadBytes: null,
          maxExportsPerMonth: null,
          retentionDays: null,
          workspaceMembersLimit: null,
          sharedMinutesPerWorkspace: null,
          exportTier: 'unlimited'
        },
        features: {
          templatesTier: 'full',
          roughCutEnabled: true,
          wordMaskingEnabled: true,
          behindPersonMasking: true,
          premiereProIntegration: true,
          claudeMcpEnabled: true,
          chatgptMcpEnabled: true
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

    const plan = await this.store.getEffectivePlan(userId);
    const trialUsage = typeof this.store.getTrialUsage === 'function'
      ? await this.store.getTrialUsage(userId)
      : { usedMinutes: 0, remainingMinutes: 2 };
    return {
      planCode: plan.planCode,
      unlimited: false,
      limits: {
        aiMinutesLimit: plan.aiMinutesLimit,
        freeTrialMinutes: trialUsage.remainingMinutes,
        freeTrialMinutesUsed: trialUsage.usedMinutes,
        firstTwoMinutesFree: plan.firstTwoMinutesFree !== false,
        maxProjects: plan.maxProjects,
        maxBrandKits: plan.maxBrandKits,
        maxStorageBytes: plan.maxStorageBytes,
        maxFileUploadBytes: plan.maxFileUploadBytes ?? null,
        maxExportsPerMonth: plan.maxExportsPerMonth,
        retentionDays: plan.retentionDays,
        workspaceMembersLimit: plan.workspaceMembersLimit ?? 1,
        sharedMinutesPerWorkspace: plan.sharedMinutesPerWorkspace ?? null,
        ...(plan.teamStorageUploadStatus ? { teamStorageUploadStatus: plan.teamStorageUploadStatus } : {}),
        exportTier: plan.exportTier
      },
      features: {
        templatesTier: plan.templatesTier || 'limited',
        roughCutEnabled: Boolean(plan.roughCutEnabled),
        wordMaskingEnabled: Boolean(plan.wordMaskingEnabled || plan.behindPersonMasking),
        behindPersonMasking: Boolean(plan.behindPersonMasking),
        premiereProIntegration: Boolean(plan.premiereProIntegration),
        claudeMcpEnabled: Boolean(plan.claudeMcpEnabled),
        chatgptMcpEnabled: Boolean(plan.chatgptMcpEnabled)
      },
      usage: { ...usage },
      remaining: {
        aiMinutes: plan.aiMinutesLimit == null ? null : Math.max(0, plan.aiMinutesLimit - usage.aiMinutesUsed),
        exports: plan.maxExportsPerMonth == null ? null : Math.max(0, plan.maxExportsPerMonth - usage.exportsCount),
        storageBytes: plan.maxStorageBytes == null ? null : Math.max(0, plan.maxStorageBytes - usage.storageBytesUsed)
      }
    };
  }

  async assertCanCreateProject(userId, currentProjectCount, options = {}) {
    if (options.isOwnerAdmin === true) {
      return;
    }
    const plan = await this.store.getEffectivePlan(userId);
    if (plan.maxProjects != null && currentProjectCount >= plan.maxProjects) {
      throw new QuotaExceededError(`Project limit reached (${plan.maxProjects}) for plan "${plan.planCode}".`, {
        planCode: plan.planCode,
        limit: plan.maxProjects
      });
    }
  }

  async getTrialUsage(userId) {
    return typeof this.store.getTrialUsage === 'function'
      ? this.store.getTrialUsage(userId)
      : { usedMinutes: 0, reservedMinutes: 0, remainingMinutes: 2 };
  }

  async reserveTrialMinutes({ userId, jobId, units }) {
    return typeof this.store.reserveTrialMinutes === 'function'
      ? this.store.reserveTrialMinutes({ userId, jobId, units })
      : { reservedMinutes: 0 };
  }

  async commitTrialMinutes({ jobId }) {
    return typeof this.store.commitTrialMinutes === 'function'
      ? this.store.commitTrialMinutes({ jobId })
      : { committed: false, reason: 'unsupported' };
  }

  async releaseTrialMinutes({ jobId }) {
    return typeof this.store.releaseTrialMinutes === 'function'
      ? this.store.releaseTrialMinutes({ jobId })
      : { released: false, reason: 'unsupported' };
  }

  async refundQuota({ jobId, metricType }) {
    if (typeof this.store.refundQuotaAtomic === 'function') {
      return this.store.refundQuotaAtomic({ jobId, metricType });
    }
    const key = `${jobId}:${metricType}`;
    const entry = this.store.ledgerByKey?.get(key);
    if (!entry) return { refunded: false, reason: 'not_found' };
    const counter = await this.store.getCounter(entry.userId, entry.billingPeriodStart);
    if (metricType === 'ai_minutes') counter.aiMinutesUsed = Math.max(0, counter.aiMinutesUsed - entry.deltaUnits);
    else if (metricType === 'rough_cut_minutes') counter.roughCutMinutesUsed = Math.max(0, counter.roughCutMinutesUsed - entry.deltaUnits);
    else if (metricType === 'exports') counter.exportsCount = Math.max(0, counter.exportsCount - entry.deltaUnits);
    else if (metricType === 'storage_bytes') counter.storageBytesUsed = Math.max(0, counter.storageBytesUsed - entry.deltaUnits);
    this.store.ledgerByKey.delete(key);
    return { refunded: true, units: entry.deltaUnits };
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
    if (isOwnerAdmin === true) {
      return {
        deduplicated: false,
        deducted: false,
        ownerBypass: true,
        entry: { userId, jobId, metricType, deltaUnits: 0, billingPeriodStart: period, idempotencyKey: `${jobId}:${metricType}:owner` }
      };
    }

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

    const idempotencyKey = `${jobId}:${metricType}`;
    if (this.store.ledgerByKey.has(idempotencyKey)) {
      return { deduplicated: true, deducted: false, entry: this.store.ledgerByKey.get(idempotencyKey) };
    }

    const plan = await this.store.getEffectivePlan(userId);
    const counter = await this.store.getCounter(userId, period);

    if (metricType === 'ai_minutes') {
      if (plan.aiMinutesLimit != null && counter.aiMinutesUsed + units > plan.aiMinutesLimit) {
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
      if (plan.maxExportsPerMonth != null && counter.exportsCount + units > plan.maxExportsPerMonth) {
        throw new QuotaExceededError('Monthly export limit exceeded.', {
          limit: plan.maxExportsPerMonth,
          used: counter.exportsCount,
          requested: units
        });
      }
      counter.exportsCount += units;
    } else if (metricType === 'storage_bytes') {
      if (plan.maxStorageBytes != null && counter.storageBytesUsed + units > plan.maxStorageBytes) {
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
}

module.exports = {
  currentBillingPeriodStart,
  InMemoryEntitlementStore,
  EntitlementService
};
