/**
 * PostgreSQL-backed Admin Control Center store.
 * Every dashboard metric, user record, subscription, payment, usage row,
 * knowledge doc, integration record, provider setting, and audit log is read/written
 * directly against Supabase PostgreSQL (never fabricated metrics or hardcoded users).
 */

'use strict';

const { NotFoundError, ValidationError } = require('../errors/app-errors');

class PostgresAdminStore {
  constructor(db, options = {}) {
    if (!db || typeof db.query !== 'function') {
      throw new Error('PostgresAdminStore requires a database pool with a query() function.');
    }
    this.db = db;
    this.ownerAdminEmail = String(options.ownerAdminEmail || process.env.OWNER_ADMIN_EMAIL || 'ganacaptionsstudio@gmail.com')
      .trim()
      .toLowerCase();
  }

  async recordAudit({ actor, action, targetType, targetId, metadata = {} }) {
    const res = await this.db.query(
      `INSERT INTO audit_logs (actor_user_id, actor_role, action, target_type, target_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING id, actor_user_id, actor_role, action, target_type, target_id, metadata, created_at`,
      [
        actor?.id || null,
        actor?.role || 'owner_admin',
        String(action),
        String(targetType),
        String(targetId || ''),
        JSON.stringify(metadata || {})
      ]
    );
    const r = res.rows[0];
    return {
      id: r.id,
      actorUserId: r.actor_user_id,
      actorRole: r.actor_role,
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      metadata: r.metadata,
      createdAt: r.created_at
    };
  }

  async listAuditLogs({ limit = 100 } = {}) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 100, 500));
    const res = await this.db.query(
      `SELECT id, actor_user_id, actor_role, action, target_type, target_id, metadata, created_at
       FROM audit_logs
       ORDER BY created_at DESC
       LIMIT $1`,
      [safeLimit]
    );
    return res.rows.map((r) => ({
      id: r.id,
      actorUserId: r.actor_user_id,
      actorRole: r.actor_role,
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      metadata: r.metadata,
      createdAt: r.created_at
    }));
  }

  async getOverview() {
    const [
      usersRes,
      newUsersRes,
      projectsRes,
      subsRes,
      revRes,
      usageRes,
      jobsRes,
      settingRes,
      planCountsRes
    ] = await Promise.all([
      this.db.query(`SELECT COUNT(*)::int AS total FROM profiles WHERE deleted_at IS NULL`),
      this.db.query(`SELECT COUNT(*)::int AS total FROM profiles WHERE deleted_at IS NULL AND created_at >= NOW() - INTERVAL '30 days'`),
      this.db.query(`SELECT COUNT(*)::int AS total FROM projects WHERE archived_at IS NULL`),
      this.db.query(
        `SELECT status, COUNT(*)::int AS count FROM customer_subscriptions GROUP BY status`
      ),
      this.db.query(
        `SELECT UPPER(currency) AS currency, COALESCE(SUM(amount_paise), 0)::bigint AS total
         FROM payment_transactions WHERE status = 'captured' GROUP BY UPPER(currency)`
      ),
      this.db.query(
        `SELECT
           COALESCE(SUM(ai_minutes_used), 0)::bigint AS ai_minutes_used,
           COALESCE(SUM(rough_cut_minutes_used), 0)::bigint AS rough_cut_minutes_used,
           COALESCE(SUM(exports_count), 0)::bigint AS exports_count,
           COALESCE(SUM(storage_bytes_used), 0)::bigint AS storage_bytes_used
         FROM monthly_usage_counters`
      ),
      this.db.query(`SELECT status, COUNT(*)::int AS count FROM ai_jobs GROUP BY status`),
      this.db.query(`SELECT value_json FROM platform_settings WHERE key = 'active_transcription_provider'`),
      this.db.query(
        `SELECT COALESCE(sp.plan_code, 'free') AS plan_code, COUNT(*)::int AS count
         FROM profiles p
         LEFT JOIN LATERAL (
           SELECT plan_id FROM customer_subscriptions
           WHERE user_id = p.id ORDER BY created_at DESC LIMIT 1
         ) cs ON TRUE
         LEFT JOIN subscription_plans sp ON sp.id = cs.plan_id
         WHERE p.deleted_at IS NULL
         GROUP BY COALESCE(sp.plan_code, 'free')`
      )
    ]);

    const subsByStatus = {};
    for (const row of subsRes.rows) subsByStatus[row.status] = row.count;

    let inrPaise = 0;
    let usdCents = 0;
    for (const row of revRes.rows) {
      if (row.currency === 'USD') usdCents = Number(row.total);
      else inrPaise += Number(row.total);
    }

    const jobsByStatus = {};
    for (const row of jobsRes.rows) jobsByStatus[row.status] = row.count;

    const u = usageRes.rows[0] || {};
    const savedProvider = settingRes.rows[0]?.value_json;
    const planCounts = { free: 0, creator: 0, pro_creator: 0, studio: 0 };
    for (const row of planCountsRes.rows || []) {
      const rawCode = String(row.plan_code || 'free').toLowerCase();
      const code = rawCode === 'pro' ? 'pro_creator' : rawCode;
      planCounts[code] = (planCounts[code] || 0) + Number(row.count || 0);
    }

    return {
      source: 'postgres',
      ownerAdminEmail: this.ownerAdminEmail,
      activeTranscriptionProvider: typeof savedProvider === 'string' ? savedProvider : 'groq',
      runtimeRoutingProvider: 'groq',
      totals: {
        registeredUsers: usersRes.rows[0]?.total || 0,
        newRegistrations30d: newUsersRes.rows[0]?.total || 0,
        totalProjects: projectsRes.rows[0]?.total || 0,
        activeSubscriptions: (subsByStatus.active || 0) + (subsByStatus.authenticated || 0) + (subsByStatus.grace_period || 0),
        cancelledSubscriptions: subsByStatus.cancelled || 0,
        aiMinutesUsed: Number(u.ai_minutes_used || 0),
        roughCutMinutesUsed: Number(u.rough_cut_minutes_used || 0),
        exportsCount: Number(u.exports_count || 0),
        storageBytesUsed: Number(u.storage_bytes_used || 0),
        jobsCompleted: jobsByStatus.completed || 0,
        jobsFailed: jobsByStatus.failed || 0
      },
      planCounts,
      revenue: { inrPaise, usdCents },
      moduleStatus: {
        coupons: 'excluded',
        userProblemReports: 'on_hold'
      },
      generatedAt: new Date().toISOString()
    };
  }

  async listUsers({ limit = 100, offset = 0 } = {}) {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 100, 500));
    const safeOffset = Math.max(0, Number(offset) || 0);
    const res = await this.db.query(
      `SELECT
         p.id,
         p.email,
         p.display_name,
         p.role,
         p.created_at,
         COALESCE(sp.plan_code, 'free') AS plan_code,
         COALESCE(cs.status, 'active') AS subscription_status,
         COALESCE(muc.ai_minutes_used, 0) AS ai_minutes_used,
         COALESCE(muc.rough_cut_minutes_used, 0) AS rough_cut_minutes_used,
         COALESCE(muc.exports_count, 0) AS exports_count,
         (SELECT COUNT(*)::int FROM projects pr WHERE pr.user_id = p.id AND pr.archived_at IS NULL) AS project_count
       FROM profiles p
       LEFT JOIN LATERAL (
         SELECT plan_id, status FROM customer_subscriptions
         WHERE user_id = p.id ORDER BY created_at DESC LIMIT 1
       ) cs ON TRUE
       LEFT JOIN subscription_plans sp ON sp.id = cs.plan_id
       LEFT JOIN monthly_usage_counters muc
         ON muc.user_id = p.id AND muc.period_start = date_trunc('month', NOW())::date
       WHERE p.deleted_at IS NULL
       ORDER BY p.created_at DESC
       LIMIT $1 OFFSET $2`,
      [safeLimit, safeOffset]
    );
    return res.rows.map((r) => ({
      userId: r.id,
      email: r.email,
      displayName: r.display_name,
      role: r.role,
      createdAt: r.created_at,
      planCode: r.plan_code,
      subscriptionStatus: r.subscription_status,
      projectCount: r.project_count,
      usage: {
        aiMinutesUsed: r.ai_minutes_used,
        roughCutMinutesUsed: r.rough_cut_minutes_used,
        exportsCount: r.exports_count
      }
    }));
  }

  async getUserDetail(userId) {
    const profileRes = await this.db.query(
      `SELECT id, email, display_name, role, created_at, updated_at FROM profiles WHERE id = $1`,
      [userId]
    );
    if (!profileRes.rows.length) {
      throw new NotFoundError(`User "${userId}" not found.`);
    }
    const [projectsRes, paymentsRes, usageRes] = await Promise.all([
      this.db.query(
        `SELECT id, title, language, sync_status, drive_folder_id, last_synced_at, updated_at
         FROM projects WHERE user_id = $1 AND archived_at IS NULL ORDER BY updated_at DESC LIMIT 50`,
        [userId]
      ),
      this.db.query(
        `SELECT id, razorpay_payment_id, amount_paise, currency, status, captured_at, created_at
         FROM payment_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [userId]
      ),
      this.db.query(
        `SELECT metric_type, delta_units, provider, model, job_status, billing_period_start, created_at
         FROM usage_ledger WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [userId]
      )
    ]);
    return {
      ...profileRes.rows[0],
      projects: projectsRes.rows,
      payments: paymentsRes.rows,
      usageHistory: usageRes.rows
    };
  }

  async listSubscriptions({ limit = 100 } = {}) {
    const res = await this.db.query(
      `SELECT cs.id, cs.user_id, sp.plan_code, sp.currency, cs.status,
              cs.current_start, cs.current_end, cs.cancel_at_period_end, cs.created_at
       FROM customer_subscriptions cs
       JOIN subscription_plans sp ON sp.id = cs.plan_id
       ORDER BY cs.created_at DESC
       LIMIT $1`,
      [Math.max(1, Math.min(Number(limit) || 100, 500))]
    );
    return res.rows;
  }

  async listPayments({ limit = 100 } = {}) {
    const [revRes, txRes] = await Promise.all([
      this.db.query(
        `SELECT UPPER(currency) AS currency, COALESCE(SUM(amount_paise), 0)::bigint AS total
         FROM payment_transactions WHERE status = 'captured' GROUP BY UPPER(currency)`
      ),
      this.db.query(
        `SELECT id, user_id, subscription_id, razorpay_payment_id, amount_paise, currency, method, status, captured_at, created_at
         FROM payment_transactions ORDER BY created_at DESC LIMIT $1`,
        [Math.max(1, Math.min(Number(limit) || 100, 500))]
      )
    ]);
    let inrPaise = 0;
    let usdCents = 0;
    for (const r of revRes.rows) {
      if (r.currency === 'USD') usdCents = Number(r.total);
      else inrPaise += Number(r.total);
    }
    return { revenue: { inrPaise, usdCents }, payments: txRes.rows };
  }

  async getUsageReport({ limit = 100 } = {}) {
    const [totalsRes, ledgerRes] = await Promise.all([
      this.db.query(
        `SELECT
           COALESCE(SUM(ai_minutes_used), 0)::bigint AS ai_minutes_used,
           COALESCE(SUM(rough_cut_minutes_used), 0)::bigint AS rough_cut_minutes_used,
           COALESCE(SUM(exports_count), 0)::bigint AS exports_count,
           COALESCE(SUM(storage_bytes_used), 0)::bigint AS storage_bytes_used
         FROM monthly_usage_counters`
      ),
      this.db.query(
        `SELECT id, user_id, job_id, idempotency_key, metric_type, delta_units,
                provider, model, job_status, video_duration_sec, processing_duration_sec,
                billing_period_start, created_at
         FROM usage_ledger ORDER BY created_at DESC LIMIT $1`,
        [Math.max(1, Math.min(Number(limit) || 100, 500))]
      )
    ]);
    const t = totalsRes.rows[0] || {};
    return {
      source: 'postgres',
      totals: {
        aiMinutesUsed: Number(t.ai_minutes_used || 0),
        roughCutMinutesUsed: Number(t.rough_cut_minutes_used || 0),
        exportsCount: Number(t.exports_count || 0),
        storageBytesUsed: Number(t.storage_bytes_used || 0),
        ledgerEntriesCount: ledgerRes.rows.length
      },
      recentLedger: ledgerRes.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        jobId: r.job_id,
        idempotencyKey: r.idempotency_key,
        metricType: r.metric_type,
        deltaUnits: Number(r.delta_units),
        provider: r.provider,
        model: r.model,
        jobStatus: r.job_status,
        billingPeriodStart: r.billing_period_start,
        createdAt: r.created_at
      }))
    };
  }

  async getProviderSetting() {
    const res = await this.db.query(
      `SELECT key, value_json, updated_at FROM platform_settings
       WHERE key IN ('active_transcription_provider', 'transcription_fallback_enabled')`
    );
    const map = {};
    let updatedAt = null;
    for (const r of res.rows) {
      map[r.key] = r.value_json;
      updatedAt = r.updated_at || updatedAt;
    }
    return {
      activeProvider: typeof map.active_transcription_provider === 'string' ? map.active_transcription_provider : 'groq',
      fallbackEnabled: Boolean(map.transcription_fallback_enabled),
      updatedAt
    };
  }

  async updateProviderSetting(actor, patch = {}) {
    const allowed = ['groq', 'deepgram', 'sarvam'];
    if (patch.activeProvider !== undefined) {
      if (!allowed.includes(patch.activeProvider)) {
        throw new ValidationError(`Invalid provider "${patch.activeProvider}".`);
      }
      await this.db.query(
        `INSERT INTO platform_settings (key, value_json, updated_by, updated_at)
         VALUES ('active_transcription_provider', $1::jsonb, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [JSON.stringify(patch.activeProvider), actor?.id || null]
      );
    }
    if (patch.fallbackEnabled !== undefined) {
      await this.db.query(
        `INSERT INTO platform_settings (key, value_json, updated_by, updated_at)
         VALUES ('transcription_fallback_enabled', $1::jsonb, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [JSON.stringify(Boolean(patch.fallbackEnabled)), actor?.id || null]
      );
    }
    await this.recordAudit({
      actor,
      action: 'provider_settings.updated',
      targetType: 'platform_settings',
      targetId: 'active_transcription_provider',
      metadata: { patch }
    });
    return this.getProviderSetting();
  }

  // Knowledge Base CRUD
  async listKnowledgeDocs() {
    const res = await this.db.query(
      `SELECT id, slug, title, category, content_md, tags_json, created_at, updated_at
       FROM admin_knowledge_docs ORDER BY updated_at DESC`
    );
    return res.rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      title: r.title,
      category: r.category,
      contentMd: r.content_md,
      tags: Array.isArray(r.tags_json) ? r.tags_json : [],
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));
  }

  async createKnowledgeDoc(actor, input = {}) {
    const title = String(input.title || '').trim();
    if (!title) throw new ValidationError('Knowledge doc title is required.');
    const slug = String(input.slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')) || `doc-${Date.now()}`;
    const res = await this.db.query(
      `INSERT INTO admin_knowledge_docs (slug, title, category, content_md, tags_json, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)
       RETURNING id, slug, title, category, content_md, tags_json, created_at, updated_at`,
      [
        slug,
        title,
        String(input.category || 'architecture').trim(),
        String(input.contentMd || ''),
        JSON.stringify(Array.isArray(input.tags) ? input.tags : []),
        actor?.id || null
      ]
    );
    const r = res.rows[0];
    await this.recordAudit({ actor, action: 'knowledge_doc.created', targetType: 'admin_knowledge_docs', targetId: r.id, metadata: { title } });
    return { id: r.id, slug: r.slug, title: r.title, category: r.category, contentMd: r.content_md, tags: r.tags_json || [], createdAt: r.created_at, updatedAt: r.updated_at };
  }

  async updateKnowledgeDoc(actor, id, patch = {}) {
    const res = await this.db.query(
      `UPDATE admin_knowledge_docs
       SET title = COALESCE($2, title),
           category = COALESCE($3, category),
           content_md = COALESCE($4, content_md),
           tags_json = COALESCE($5::jsonb, tags_json),
           updated_by = $6,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, slug, title, category, content_md, tags_json, created_at, updated_at`,
      [
        id,
        patch.title !== undefined ? String(patch.title).trim() : null,
        patch.category !== undefined ? String(patch.category).trim() : null,
        patch.contentMd !== undefined ? String(patch.contentMd) : null,
        Array.isArray(patch.tags) ? JSON.stringify(patch.tags) : null,
        actor?.id || null
      ]
    );
    if (!res.rows.length) throw new NotFoundError(`Knowledge doc "${id}" not found.`);
    const r = res.rows[0];
    await this.recordAudit({ actor, action: 'knowledge_doc.updated', targetType: 'admin_knowledge_docs', targetId: id, metadata: { title: r.title } });
    return { id: r.id, slug: r.slug, title: r.title, category: r.category, contentMd: r.content_md, tags: r.tags_json || [], createdAt: r.created_at, updatedAt: r.updated_at };
  }

  async deleteKnowledgeDoc(actor, id) {
    const res = await this.db.query(`DELETE FROM admin_knowledge_docs WHERE id = $1 RETURNING id`, [id]);
    if (!res.rows.length) throw new NotFoundError(`Knowledge doc "${id}" not found.`);
    await this.recordAudit({ actor, action: 'knowledge_doc.deleted', targetType: 'admin_knowledge_docs', targetId: id });
    return { deleted: true, id };
  }

  // Integrations CRUD (env var NAMES only — never secret values)
  async listIntegrations() {
    const res = await this.db.query(
      `SELECT id, service_key, display_name, category, purpose, env_var_names_json, docs_url, status, notes, created_at, updated_at
       FROM admin_integrations ORDER BY display_name ASC`
    );
    return res.rows.map((r) => ({
      id: r.id,
      serviceKey: r.service_key,
      displayName: r.display_name,
      category: r.category,
      purpose: r.purpose,
      envVarNames: Array.isArray(r.env_var_names_json) ? r.env_var_names_json : [],
      docsUrl: r.docs_url,
      status: r.status,
      notes: r.notes,
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));
  }

  async createIntegration(actor, input = {}) {
    const displayName = String(input.displayName || '').trim();
    const serviceKey = String(input.serviceKey || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
    if (!displayName || !serviceKey) throw new ValidationError('displayName and serviceKey are required.');
    const allowedStatuses = ['active', 'configured', 'planned', 'disabled'];
    const status = allowedStatuses.includes(input.status) ? input.status : 'configured';
    const res = await this.db.query(
      `INSERT INTO admin_integrations (service_key, display_name, category, purpose, env_var_names_json, docs_url, status, notes, updated_by)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)
       RETURNING id, service_key, display_name, category, purpose, env_var_names_json, docs_url, status, notes, created_at, updated_at`,
      [
        serviceKey,
        displayName,
        String(input.category || 'infrastructure').trim(),
        String(input.purpose || ''),
        JSON.stringify(Array.isArray(input.envVarNames) ? input.envVarNames : []),
        String(input.docsUrl || ''),
        status,
        String(input.notes || ''),
        actor?.id || null
      ]
    );
    const r = res.rows[0];
    await this.recordAudit({ actor, action: 'integration.created', targetType: 'admin_integrations', targetId: r.id, metadata: { serviceKey, status } });
    return {
      id: r.id, serviceKey: r.service_key, displayName: r.display_name, category: r.category,
      purpose: r.purpose, envVarNames: r.env_var_names_json || [], docsUrl: r.docs_url,
      status: r.status, notes: r.notes, createdAt: r.created_at, updatedAt: r.updated_at
    };
  }

  async updateIntegration(actor, id, patch = {}) {
    const res = await this.db.query(
      `UPDATE admin_integrations
       SET display_name = COALESCE($2, display_name),
           category = COALESCE($3, category),
           purpose = COALESCE($4, purpose),
           env_var_names_json = COALESCE($5::jsonb, env_var_names_json),
           docs_url = COALESCE($6, docs_url),
           status = COALESCE($7, status),
           notes = COALESCE($8, notes),
           updated_by = $9,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, service_key, display_name, category, purpose, env_var_names_json, docs_url, status, notes, created_at, updated_at`,
      [
        id,
        patch.displayName !== undefined ? String(patch.displayName).trim() : null,
        patch.category !== undefined ? String(patch.category).trim() : null,
        patch.purpose !== undefined ? String(patch.purpose) : null,
        Array.isArray(patch.envVarNames) ? JSON.stringify(patch.envVarNames) : null,
        patch.docsUrl !== undefined ? String(patch.docsUrl) : null,
        patch.status !== undefined ? String(patch.status) : null,
        patch.notes !== undefined ? String(patch.notes) : null,
        actor?.id || null
      ]
    );
    if (!res.rows.length) throw new NotFoundError(`Integration "${id}" not found.`);
    const r = res.rows[0];
    await this.recordAudit({ actor, action: 'integration.updated', targetType: 'admin_integrations', targetId: id, metadata: { serviceKey: r.service_key, status: r.status } });
    return {
      id: r.id, serviceKey: r.service_key, displayName: r.display_name, category: r.category,
      purpose: r.purpose, envVarNames: r.env_var_names_json || [], docsUrl: r.docs_url,
      status: r.status, notes: r.notes, createdAt: r.created_at, updatedAt: r.updated_at
    };
  }

  async deleteIntegration(actor, id) {
    const res = await this.db.query(`DELETE FROM admin_integrations WHERE id = $1 RETURNING id`, [id]);
    if (!res.rows.length) throw new NotFoundError(`Integration "${id}" not found.`);
    await this.recordAudit({ actor, action: 'integration.deleted', targetType: 'admin_integrations', targetId: id });
    return { deleted: true, id };
  }
}

module.exports = { PostgresAdminStore };
