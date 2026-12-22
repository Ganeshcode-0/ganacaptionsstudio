/**
 * Admin Control Center service layer (server-side only, zero secret values).
 * Backs /api/admin/* endpoints for platform overview, user/subscription/payment views,
 * usage ledger, transcription provider config (preserving 'groq' active),
 * editable architecture knowledge base, editable integrations directory, and audit logs.
 */

const crypto = require('crypto');
const { NotFoundError, ValidationError } = require('../errors/app-errors');

const DEFAULT_INTEGRATIONS = Object.freeze([
  {
    id: 'int-groq',
    serviceKey: 'groq',
    displayName: 'Groq Whisper Large-v3',
    category: 'transcription',
    purpose: 'Primary active speech-to-text provider with 24 MB WAV overlap chunking',
    envVarNames: ['GROQ_API_KEY'],
    docsUrl: 'https://console.groq.com/docs',
    status: 'active',
    notes: 'Preserved as active default provider'
  },
  {
    id: 'int-deepgram',
    serviceKey: 'deepgram',
    displayName: 'Deepgram Nova-3',
    category: 'transcription',
    purpose: 'Configured alternative multilingual speech-to-text provider',
    envVarNames: ['DEEPGRAM_API_KEY'],
    docsUrl: 'https://developers.deepgram.com/docs',
    status: 'configured',
    notes: 'Adapter present; routing preserved'
  },
  {
    id: 'int-sarvam',
    serviceKey: 'sarvam',
    displayName: 'Sarvam Saaras v4',
    category: 'transcription',
    purpose: 'Configured Indic speech-to-text & transliteration provider',
    envVarNames: ['SARVAM_API_KEY'],
    docsUrl: 'https://docs.sarvam.ai/api/getting-started/welcome',
    status: 'configured',
    notes: 'Adapter present; routing preserved'
  },
  {
    id: 'int-supabase',
    serviceKey: 'supabase',
    displayName: 'Supabase Auth & PostgreSQL',
    category: 'database',
    purpose: 'Google OAuth identity, relational indexes, RLS, usage ledger, and admin data',
    envVarNames: ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SECRET_KEY', 'SUPABASE_JWKS_URL'],
    docsUrl: 'https://supabase.com/docs',
    status: 'active',
    notes: 'Primary auth and metadata database'
  },
  {
    id: 'int-gdrive',
    serviceKey: 'google_drive',
    displayName: 'Google Drive BYOS (drive.file)',
    category: 'storage',
    purpose: 'User-owned primary storage for videos, manifests, captions, templates, and exports',
    envVarNames: ['GOOGLE_CLIENT_ID'],
    docsUrl: 'https://developers.google.com/drive/api/guides/about-sdk',
    status: 'active',
    notes: 'Resumable uploads and structured project folders'
  },
  {
    id: 'int-cf-pages',
    serviceKey: 'cloudflare_pages',
    displayName: 'Cloudflare Pages',
    category: 'hosting',
    purpose: 'Frontend static hosting for ganacaptionsstudio.pages.dev',
    envVarNames: [],
    docsUrl: 'https://developers.cloudflare.com/pages/',
    status: 'active',
    notes: 'Serves frontend separately from Render API'
  },
  {
    id: 'int-render',
    serviceKey: 'render',
    displayName: 'Render Backend API',
    category: 'hosting',
    purpose: 'Node.js API server for ganacaptionsstudio.onrender.com',
    envVarNames: ['ALLOWED_FRONTEND_ORIGINS', 'OWNER_ADMIN_EMAIL'],
    docsUrl: 'https://docs.render.com/',
    status: 'active',
    notes: 'Backend API & transcription pipeline'
  },
  {
    id: 'int-razorpay',
    serviceKey: 'razorpay',
    displayName: 'Razorpay Billing',
    category: 'payments',
    purpose: 'Subscription orders, webhooks, and refund reconciliation (INR)',
    envVarNames: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'],
    docsUrl: 'https://razorpay.com/docs/api/',
    status: 'planned',
    notes: 'Schema ready; live payment keys pending'
  }
]);

const DEFAULT_KNOWLEDGE_DOCS = Object.freeze([
  {
    id: 'kb-storage-arch',
    slug: 'three-layer-storage-architecture',
    title: 'Three-Layer Storage Architecture',
    category: 'architecture',
    tags: ['storage', 'google-drive', 'supabase'],
    contentMd:
      '1. User Google Drive (drive.file): Primary storage for source videos, project.json manifests, captions, audio, templates, and exports.\n' +
      '2. Supabase PostgreSQL: Identity, Drive file ID references, subscriptions, usage ledger, audit logs, and Admin Control Center tables.\n' +
      '3. Browser Memory: Temporary recreated Object URLs only — never relied on for persistence.'
  },
  {
    id: 'kb-provider-routing',
    slug: 'transcription-provider-preservation',
    title: 'Transcription Provider Policy',
    category: 'ai',
    tags: ['transcription', 'groq', 'providers'],
    contentMd:
      'Active default provider is preserved as Groq Whisper Large-v3 (groq). ' +
      'Deepgram Nova-3 and Sarvam Saaras v4 adapters are configured in code without altering live routing. ' +
      'Do not run paid benchmarks or swap routing without explicit owner approval.'
  },
  {
    id: 'kb-holds',
    slug: 'deferred-and-excluded-modules',
    title: 'Excluded & On-Hold Modules',
    category: 'roadmap',
    tags: ['scope', 'admin'],
    contentMd:
      '- Coupon Management: Explicitly excluded from Admin Control Center.\n' +
      '- User Problem Reports: On hold (no delivery/persistence built yet).\n' +
      '- Native NLE Plugins: Out of scope for this milestone.'
  }
]);

class AdminService {
  constructor(deps = {}) {
    this.store = deps.store || null;
    this.entitlementService = deps.entitlementService || null;
    this.billingStore = deps.billingStore || null;
    this.projectRepo = deps.projectRepo || null;
    this.providerRegistry = deps.providerRegistry || null;
    this.ownerAdminEmail = String(deps.ownerAdminEmail || process.env.OWNER_ADMIN_EMAIL || 'ganacaptionsstudio@gmail.com')
      .trim()
      .toLowerCase();

    this.settings = {
      activeTranscriptionProvider: 'groq',
      transcriptionFallbackEnabled: false,
      gdrivePrimaryStorageEnabled: true,
      updatedAt: new Date().toISOString()
    };

    this.knowledgeDocs = new Map();
    for (const doc of DEFAULT_KNOWLEDGE_DOCS) {
      const now = new Date().toISOString();
      this.knowledgeDocs.set(doc.id, { ...doc, tags: [...doc.tags], createdAt: now, updatedAt: now });
    }

    this.integrations = new Map();
    for (const item of DEFAULT_INTEGRATIONS) {
      const now = new Date().toISOString();
      this.integrations.set(item.id, { ...item, envVarNames: [...item.envVarNames], createdAt: now, updatedAt: now });
    }

    this.auditLogs = [];
  }

  recordAudit({ actor, action, targetType, targetId, metadata = {} }) {
    if (this.store?.recordAudit) {
      return this.store.recordAudit({ actor, action, targetType, targetId, metadata });
    }
    const entry = {
      id: `audit_${crypto.randomUUID()}`,
      actorUserId: actor?.id || null,
      actorEmail: actor?.email || null,
      action,
      targetType,
      targetId: String(targetId || ''),
      metadata,
      createdAt: new Date().toISOString()
    };
    this.auditLogs.unshift(entry);
    if (this.auditLogs.length > 500) {
      this.auditLogs.length = 500;
    }
    return entry;
  }

  listAuditLogs({ limit = 100 } = {}) {
    if (this.store?.listAuditLogs) {
      return this.store.listAuditLogs({ limit });
    }
    const safeLimit = Math.max(1, Math.min(Number(limit) || 100, 500));
    return this.auditLogs.slice(0, safeLimit);
  }

  _collectUsageStats() {
    const counters = this.entitlementService?.store?.counters;
    const ledger = this.entitlementService?.store?.ledgerByKey;
    const userPlans = this.entitlementService?.store?.userPlans;

    let totalAiMinutes = 0;
    let totalRoughCutMinutes = 0;
    let totalExports = 0;
    let totalStorageBytes = 0;
    const byUser = [];

    if (counters instanceof Map) {
      for (const c of counters.values()) {
        totalAiMinutes += c.aiMinutesUsed || 0;
        totalRoughCutMinutes += c.roughCutMinutesUsed || 0;
        totalExports += c.exportsCount || 0;
        totalStorageBytes += c.storageBytesUsed || 0;
        byUser.push({ ...c });
      }
    }

    const planCounts = { free: 0, creator: 0, pro: 0, studio: 0 };
    if (userPlans instanceof Map) {
      for (const sub of userPlans.values()) {
        const code = sub.planCode || 'free';
        planCounts[code] = (planCounts[code] || 0) + 1;
      }
    }

    const ledgerEntries = ledger instanceof Map ? Array.from(ledger.values()) : [];
    return {
      totals: {
        aiMinutesUsed: totalAiMinutes,
        roughCutMinutesUsed: totalRoughCutMinutes,
        exportsCount: totalExports,
        storageBytesUsed: totalStorageBytes,
        ledgerEntriesCount: ledgerEntries.length
      },
      planCounts,
      byUser,
      recentLedger: ledgerEntries.slice(-100).reverse()
    };
  }

  _collectBillingStats() {
    const subs = Array.isArray(this.billingStore?.subscriptions)
      ? this.billingStore.subscriptions
      : this.billingStore?.subscriptions instanceof Map
        ? Array.from(this.billingStore.subscriptions.values())
        : [];
    const payments = Array.isArray(this.billingStore?.transactions)
      ? this.billingStore.transactions
      : this.billingStore?.transactions instanceof Map
        ? Array.from(this.billingStore.transactions.values())
        : [];

    let revenueInrPaise = 0;
    let revenueUsdCents = 0;
    for (const p of payments) {
      if (p?.status === 'captured') {
        if ((p.currency || 'INR').toUpperCase() === 'USD') {
          revenueUsdCents += Number(p.amountCents || p.amount_paise || 0);
        } else {
          revenueInrPaise += Number(p.amountPaise || p.amount_paise || 0);
        }
      }
    }

    return {
      subscriptions: subs,
      payments,
      revenue: {
        inrPaise: revenueInrPaise,
        usdCents: revenueUsdCents
      },
      activeSubscriptions: subs.filter(s => ['active', 'authenticated', 'grace_period'].includes(s?.status)).length,
      cancelledSubscriptions: subs.filter(s => s?.status === 'cancelled').length
    };
  }

  getOverview() {
    if (this.store?.getOverview) {
      return this.store.getOverview();
    }
    const usage = this._collectUsageStats();
    const billing = this._collectBillingStats();
    const projects = this.projectRepo?.projects instanceof Map
      ? Array.from(this.projectRepo.projects.values())
      : [];

    return {
      ownerAdminEmail: this.ownerAdminEmail,
      activeTranscriptionProvider: this.settings.activeTranscriptionProvider,
      gdrivePrimaryStorageEnabled: this.settings.gdrivePrimaryStorageEnabled,
      totals: {
        trackedUsers: usage.byUser.length,
        totalProjects: projects.length,
        activeSubscriptions: billing.activeSubscriptions,
        cancelledSubscriptions: billing.cancelledSubscriptions,
        aiMinutesUsed: usage.totals.aiMinutesUsed,
        roughCutMinutesUsed: usage.totals.roughCutMinutesUsed,
        exportsCount: usage.totals.exportsCount
      },
      planCounts: usage.planCounts,
      revenue: billing.revenue,
      moduleStatus: {
        coupons: 'excluded',
        userProblemReports: 'on_hold'
      },
      generatedAt: new Date().toISOString()
    };
  }

  listUsers() {
    if (this.store?.listUsers) {
      return this.store.listUsers();
    }
    const usage = this._collectUsageStats();
    const userPlans = this.entitlementService?.store?.userPlans;
    const userIds = new Set(usage.byUser.map(u => u.userId));
    if (userPlans instanceof Map) {
      for (const uid of userPlans.keys()) userIds.add(uid);
    }

    return Array.from(userIds).map((userId) => {
      const sub = userPlans instanceof Map ? userPlans.get(userId) : null;
      const counter = usage.byUser.find(u => u.userId === userId) || {
        aiMinutesUsed: 0,
        roughCutMinutesUsed: 0,
        exportsCount: 0,
        storageBytesUsed: 0
      };
      return {
        userId,
        planCode: sub?.planCode || 'free',
        subscriptionStatus: sub?.status || 'active',
        usage: counter
      };
    });
  }

  getUserDetail(userId) {
    if (this.store?.getUserDetail) {
      return this.store.getUserDetail(userId);
    }
    const users = this.listUsers();
    const match = users.find(u => u.userId === userId);
    if (!match) {
      return {
        userId,
        planCode: 'free',
        subscriptionStatus: 'unknown',
        usage: { aiMinutesUsed: 0, roughCutMinutesUsed: 0, exportsCount: 0, storageBytesUsed: 0 },
        projects: [],
        payments: []
      };
    }
    const projects = this.projectRepo?.projects instanceof Map
      ? Array.from(this.projectRepo.projects.values()).filter(p => (p.userId || p.user_id) === userId)
      : [];
    const billing = this._collectBillingStats();
    const payments = billing.payments.filter(p => (p.userId || p.user_id) === userId);
    return { ...match, projects, payments };
  }

  listSubscriptions() {
    if (this.store?.listSubscriptions) {
      return this.store.listSubscriptions();
    }
    return this._collectBillingStats().subscriptions;
  }

  listPayments() {
    if (this.store?.listPayments) {
      return this.store.listPayments();
    }
    const billing = this._collectBillingStats();
    return {
      revenue: billing.revenue,
      payments: billing.payments
    };
  }

  getUsageReport() {
    if (this.store?.getUsageReport) {
      return this.store.getUsageReport();
    }
    return this._collectUsageStats();
  }

  async getProviderSettings() {
    const persisted = this.store?.getProviderSetting
      ? await this.store.getProviderSetting()
      : null;
    return {
      activeProvider: persisted?.activeProvider || this.settings.activeTranscriptionProvider || 'groq',
      fallbackEnabled: persisted
        ? Boolean(persisted.fallbackEnabled)
        : Boolean(this.settings.transcriptionFallbackEnabled),
      updatedAt: persisted?.updatedAt || this.settings.updatedAt
    };
  }

  async getProvidersStatus() {
    const settings = await this.getProviderSettings();
    const liveStatus = this.providerRegistry?.listStatus?.() || {};
    const envFlags = {
      groq: liveStatus.groq?.configured ?? Boolean(process.env.GROQ_API_KEY),
      deepgram: liveStatus.deepgram?.configured ?? Boolean(process.env.DEEPGRAM_API_KEY),
      sarvam: liveStatus.sarvam?.configured ?? Boolean(process.env.SARVAM_API_KEY)
    };
    const registryIds = typeof this.providerRegistry?.names === 'function'
      ? this.providerRegistry.names()
      : ['groq', 'deepgram', 'sarvam'];

    return {
      activeProvider: settings.activeProvider,
      fallbackEnabled: settings.fallbackEnabled,
      routingPreserved: settings.activeProvider === 'groq',
      updatedAt: settings.updatedAt,
      providers: [
        { id: 'groq', name: 'Groq Whisper Large-v3', configured: envFlags.groq, registered: registryIds.includes('groq'), role: settings.activeProvider === 'groq' ? 'active_default' : 'standby' },
        { id: 'deepgram', name: 'Deepgram Nova-3', configured: envFlags.deepgram, registered: registryIds.includes('deepgram'), role: settings.activeProvider === 'deepgram' ? 'active_default' : 'standby' },
        { id: 'sarvam', name: 'Sarvam Saaras v4', configured: envFlags.sarvam, registered: registryIds.includes('sarvam'), role: 'pro_plan' }
      ]
    };
  }

  async updateProviderSettings(actor, patch = {}) {
    const allowed = ['groq', 'deepgram', 'sarvam'];
    const before = await this.getProviderSettings();
    if (patch.activeProvider !== undefined && !allowed.includes(patch.activeProvider)) {
      throw new ValidationError(`Invalid provider "${patch.activeProvider}". Allowed: ${allowed.join(', ')}.`);
    }

    let after;
    if (this.store?.updateProviderSetting) {
      after = await this.store.updateProviderSetting(actor, patch);
    } else {
      if (patch.activeProvider !== undefined) {
        this.settings.activeTranscriptionProvider = patch.activeProvider;
      }
      if (patch.fallbackEnabled !== undefined) {
        this.settings.transcriptionFallbackEnabled = Boolean(patch.fallbackEnabled);
      }
      this.settings.updatedAt = new Date().toISOString();
      after = await this.getProviderSettings();
      await this.recordAudit({
        actor,
        action: 'provider_settings.updated',
        targetType: 'platform_settings',
        targetId: 'active_transcription_provider',
        metadata: { before, after }
      });
    }

    this.settings.activeTranscriptionProvider = after.activeProvider;
    this.settings.transcriptionFallbackEnabled = Boolean(after.fallbackEnabled);
    this.settings.updatedAt = after.updatedAt || new Date().toISOString();
    return this.getProvidersStatus();
  }

  // Knowledge Base CRUD
  listKnowledgeDocs() {
    if (this.store?.listKnowledgeDocs) return this.store.listKnowledgeDocs();
    return Array.from(this.knowledgeDocs.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  createKnowledgeDoc(actor, input = {}) {
    if (this.store?.createKnowledgeDoc) return this.store.createKnowledgeDoc(actor, input);
    const title = String(input.title || '').trim();
    if (!title) throw new ValidationError('Knowledge doc title is required.');
    const id = `kb_${crypto.randomUUID()}`;
    const slug = String(input.slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')) || id;
    const now = new Date().toISOString();
    const doc = {
      id,
      slug,
      title,
      category: String(input.category || 'architecture').trim(),
      contentMd: String(input.contentMd || ''),
      tags: Array.isArray(input.tags) ? input.tags.map(t => String(t).trim()).filter(Boolean) : [],
      createdAt: now,
      updatedAt: now
    };
    this.knowledgeDocs.set(id, doc);
    this.recordAudit({ actor, action: 'knowledge_doc.created', targetType: 'admin_knowledge_docs', targetId: id, metadata: { title } });
    return doc;
  }

  updateKnowledgeDoc(actor, id, patch = {}) {
    if (this.store?.updateKnowledgeDoc) return this.store.updateKnowledgeDoc(actor, id, patch);
    const existing = this.knowledgeDocs.get(id);
    if (!existing) throw new NotFoundError(`Knowledge doc "${id}" not found.`);
    const updated = {
      ...existing,
      title: patch.title !== undefined ? String(patch.title).trim() : existing.title,
      category: patch.category !== undefined ? String(patch.category).trim() : existing.category,
      contentMd: patch.contentMd !== undefined ? String(patch.contentMd) : existing.contentMd,
      tags: Array.isArray(patch.tags) ? patch.tags.map(t => String(t).trim()).filter(Boolean) : existing.tags,
      updatedAt: new Date().toISOString()
    };
    if (!updated.title) throw new ValidationError('Knowledge doc title cannot be empty.');
    this.knowledgeDocs.set(id, updated);
    this.recordAudit({ actor, action: 'knowledge_doc.updated', targetType: 'admin_knowledge_docs', targetId: id, metadata: { title: updated.title } });
    return updated;
  }

  deleteKnowledgeDoc(actor, id) {
    if (this.store?.deleteKnowledgeDoc) return this.store.deleteKnowledgeDoc(actor, id);
    if (!this.knowledgeDocs.has(id)) throw new NotFoundError(`Knowledge doc "${id}" not found.`);
    this.knowledgeDocs.delete(id);
    this.recordAudit({ actor, action: 'knowledge_doc.deleted', targetType: 'admin_knowledge_docs', targetId: id });
    return { deleted: true, id };
  }

  // Integrations CRUD (env var NAMES only — never secret values)
  listIntegrations() {
    if (this.store?.listIntegrations) return this.store.listIntegrations();
    return Array.from(this.integrations.values());
  }

  createIntegration(actor, input = {}) {
    if (this.store?.createIntegration) return this.store.createIntegration(actor, input);
    const displayName = String(input.displayName || '').trim();
    const serviceKey = String(input.serviceKey || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
    if (!displayName || !serviceKey) {
      throw new ValidationError('displayName and serviceKey are required.');
    }
    const allowedStatuses = ['active', 'configured', 'planned', 'disabled'];
    const status = allowedStatuses.includes(input.status) ? input.status : 'configured';
    const id = `int_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const item = {
      id,
      serviceKey,
      displayName,
      category: String(input.category || 'infrastructure').trim(),
      purpose: String(input.purpose || ''),
      envVarNames: Array.isArray(input.envVarNames) ? input.envVarNames.map(n => String(n).trim()).filter(Boolean) : [],
      docsUrl: String(input.docsUrl || ''),
      status,
      notes: String(input.notes || ''),
      createdAt: now,
      updatedAt: now
    };
    this.integrations.set(id, item);
    this.recordAudit({ actor, action: 'integration.created', targetType: 'admin_integrations', targetId: id, metadata: { serviceKey, status } });
    return item;
  }

  updateIntegration(actor, id, patch = {}) {
    if (this.store?.updateIntegration) return this.store.updateIntegration(actor, id, patch);
    const existing = this.integrations.get(id);
    if (!existing) throw new NotFoundError(`Integration "${id}" not found.`);
    const allowedStatuses = ['active', 'configured', 'planned', 'disabled'];
    if (patch.status !== undefined && !allowedStatuses.includes(patch.status)) {
      throw new ValidationError(`Invalid status "${patch.status}".`);
    }
    const updated = {
      ...existing,
      displayName: patch.displayName !== undefined ? String(patch.displayName).trim() : existing.displayName,
      category: patch.category !== undefined ? String(patch.category).trim() : existing.category,
      purpose: patch.purpose !== undefined ? String(patch.purpose) : existing.purpose,
      envVarNames: Array.isArray(patch.envVarNames) ? patch.envVarNames.map(n => String(n).trim()).filter(Boolean) : existing.envVarNames,
      docsUrl: patch.docsUrl !== undefined ? String(patch.docsUrl) : existing.docsUrl,
      status: patch.status !== undefined ? patch.status : existing.status,
      notes: patch.notes !== undefined ? String(patch.notes) : existing.notes,
      updatedAt: new Date().toISOString()
    };
    this.integrations.set(id, updated);
    this.recordAudit({ actor, action: 'integration.updated', targetType: 'admin_integrations', targetId: id, metadata: { serviceKey: updated.serviceKey, status: updated.status } });
    return updated;
  }

  deleteIntegration(actor, id) {
    if (this.store?.deleteIntegration) return this.store.deleteIntegration(actor, id);
    if (!this.integrations.has(id)) throw new NotFoundError(`Integration "${id}" not found.`);
    this.integrations.delete(id);
    this.recordAudit({ actor, action: 'integration.deleted', targetType: 'admin_integrations', targetId: id });
    return { deleted: true, id };
  }
}

module.exports = {
  AdminService,
  DEFAULT_INTEGRATIONS,
  DEFAULT_KNOWLEDGE_DOCS
};
