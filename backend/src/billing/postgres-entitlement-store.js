/**
 * PostgreSQL-backed Entitlement Store using atomic SQL RPCs
 * (`consume_usage_quota` & `refund_usage_quota`) from migration 005.
 */

'use strict';

const { createPlanCatalog } = require('./plans');
const { currentBillingPeriodStart } = require('./entitlement-service');
const { QuotaExceededError } = require('../errors/app-errors');

class PostgresEntitlementStore {
  constructor(db, options = {}) {
    if (!db || typeof db.query !== 'function') {
      throw new Error('PostgresEntitlementStore requires a database pool with a query() function.');
    }
    this.db = db;
    this.planCatalog = options.planCatalog || createPlanCatalog(options.planOverrides);
  }

  async getEffectivePlan(userId) {
    const res = await this.db.query(
      `SELECT sp.plan_code, cs.status
       FROM customer_subscriptions cs
       JOIN subscription_plans sp ON sp.id = cs.plan_id
       WHERE cs.user_id = $1
         AND cs.status IN ('active', 'authenticated', 'grace_period')
       ORDER BY cs.created_at DESC
       LIMIT 1`,
      [userId]
    );
    const code = res.rows[0]?.plan_code || 'free';
    return this.planCatalog.getPlan(code) || this.planCatalog.getPlan('free');
  }

  async getTrialUsage(userId) {
    const res = await this.db.query(
      `SELECT minutes_used, minutes_reserved
       FROM public.transcription_trial_usage
       WHERE user_id = $1`,
      [userId]
    );
    const row = res.rows?.[0] || {};
    const usedMinutes = Number(row.minutes_used || 0);
    const reservedMinutes = Number(row.minutes_reserved || 0);
    return {
      usedMinutes,
      reservedMinutes,
      remainingMinutes: Math.max(0, 2 - usedMinutes - reservedMinutes)
    };
  }

  async reserveTrialMinutes({ userId, jobId, units }) {
    const res = await this.db.query(
      `SELECT public.reserve_transcription_trial_minutes($1, $2, $3, 2) AS result`,
      [userId, jobId, units]
    );
    return res.rows?.[0]?.result || { reservedMinutes: 0 };
  }

  async commitTrialMinutes({ jobId }) {
    const res = await this.db.query(
      `SELECT public.commit_transcription_trial_minutes($1) AS result`,
      [jobId]
    );
    return res.rows?.[0]?.result || { committed: false };
  }

  async releaseTrialMinutes({ jobId }) {
    const res = await this.db.query(
      `SELECT public.release_transcription_trial_minutes($1) AS result`,
      [jobId]
    );
    return res.rows?.[0]?.result || { released: false };
  }

  async getCounter(userId, period = currentBillingPeriodStart()) {
    const res = await this.db.query(
      `SELECT user_id, period_start, ai_minutes_used, rough_cut_minutes_used, exports_count, storage_bytes_used
       FROM monthly_usage_counters
       WHERE user_id = $1 AND period_start = $2::date`,
      [userId, period]
    );
    const r = res.rows[0];
    return {
      userId,
      periodStart: period,
      aiMinutesUsed: Number(r?.ai_minutes_used || 0),
      roughCutMinutesUsed: Number(r?.rough_cut_minutes_used || 0),
      exportsCount: Number(r?.exports_count || 0),
      storageBytesUsed: Number(r?.storage_bytes_used || 0)
    };
  }

  async consumeQuotaAtomic({
    userId,
    jobId,
    metricType,
    units,
    period = currentBillingPeriodStart(),
    isOwnerAdmin = false,
    provider = null,
    model = null,
    videoDurationSec = null,
    processingDurationSec = null
  }) {
    const plan = await this.getEffectivePlan(userId);
    let limit = null;
    if (!isOwnerAdmin) {
      if (metricType === 'ai_minutes') limit = plan.aiMinutesLimit;
      else if (metricType === 'exports') limit = plan.maxExportsPerMonth;
      else if (metricType === 'storage_bytes') limit = plan.maxStorageBytes;
    }

    const res = await this.db.query(
      `SELECT public.consume_usage_quota($1, $2, $3, $4, $5::date, $6, $7, $8, $9, $10, $11) AS result`,
      [userId, jobId, metricType, units, period, limit, Boolean(isOwnerAdmin), provider, model, videoDurationSec, processingDurationSec]
    );
    const result = res.rows[0]?.result || {};
    if (result.exceeded) {
      throw new QuotaExceededError(`Monthly ${metricType} quota exceeded.`, {
        used: result.used,
        limit: result.limit,
        requested: result.requested
      });
    }
    return result;
  }

  async refundQuotaAtomic({ jobId, metricType }) {
    const res = await this.db.query(
      `SELECT public.refund_usage_quota($1, $2) AS result`,
      [jobId, metricType]
    );
    return res.rows[0]?.result || { refunded: false };
  }
}

module.exports = { PostgresEntitlementStore };
