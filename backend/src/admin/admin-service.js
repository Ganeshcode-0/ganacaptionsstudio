/**
 * Admin Control Center service layer (server-side only, zero secret values).
 * Backs /api/admin/* endpoints for platform overview, user/subscription/payment views,
 * usage ledger, authoritative ElevenLabs-only transcription policy,
 * editable architecture knowledge base, editable integrations directory, and audit logs.
 */

const crypto = require('crypto');
const { NotFoundError, ValidationError } = require('../errors/app-errors');

const DEFAULT_INTEGRATIONS = Object.freeze([
  {
    id: 'int-elevenlabs',
    serviceKey: 'elevenlabs',
    displayName: 'ElevenLabs Scribe v1',
    category: 'transcription',
    purpose: 'Only transcription provider currently enabled across all plans; word-level timestamps.',
    envVarNames: ['ELEVENLABS_API_KEY'],
    docsUrl: 'https://elevenlabs.io/docs',
    status: 'active',
    notes: 'Authoritative runtime provider; automatic fallback is disabled'
  },
  {
    id: 'int-groq',
    serviceKey: 'groq',
    displayName: 'Groq Whisper Large-v3',
    category: 'transcription',
    purpose: 'Primary active speech-to-text provider with 24 MB WAV overlap chunking',
    envVarNames: ['GROQ_API_KEY'],
    docsUrl: 'https://console.groq.com/docs',
    status: 'disabled',
    notes: 'Adapter/key may exist, but this provider is not enabled by the current ElevenLabs-only runtime policy'
  },
  {
    id: 'int-deepgram',
    serviceKey: 'deepgram',
    displayName: 'Deepgram Nova-3',
    category: 'transcription',
    purpose: 'Configured alternative multilingual speech-to-text provider',
    envVarNames: ['DEEPGRAM_API_KEY'],
    docsUrl: 'https://developers.deepgram.com/docs',
    status: 'disabled',
    notes: 'Adapter may exist, but this provider is not enabled by the current ElevenLabs-only runtime policy'
  },
  {
    id: 'int-sarvam',
    serviceKey: 'sarvam',
    displayName: 'Sarvam Saaras v4',
    category: 'transcription',
    purpose: 'Configured Indic speech-to-text & transliteration provider',
    envVarNames: ['SARVAM_API_KEY'],
    docsUrl: 'https://docs.sarvam.ai/api/getting-started/welcome',
    status: 'disabled',
    notes: 'Adapter may exist, but this provider is not enabled by the current ElevenLabs-only runtime policy'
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
    displayName: 'Central Owner Google Drive',
    category: 'storage',
    purpose: 'Primary cloud media storage for customer projects, with customer-scoped access through the Gana API',
    envVarNames: [
      'GOOGLE_DRIVE_CLIENT_ID',
      'GOOGLE_DRIVE_CLIENT_SECRET',
      'GOOGLE_DRIVE_OWNER_EMAIL',
      'GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY',
      'GOOGLE_DRIVE_REDIRECT_URI',
      'GOOGLE_DRIVE_WEBHOOK_TOKEN'
    ],
    docsUrl: 'https://developers.google.com/drive/api/guides/about-sdk',
    status: 'active',
    notes: 'Central storage-owner identity is separate from OWNER_ADMIN_EMAIL; customer media access is isolated by authenticated user and project'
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
      '1. Central Owner Google Drive: Primary cloud media storage for customer source videos, project manifests, captions, audio, templates, and exports. Customer requests are scoped to the authenticated user and owned project; central owner credentials are never exposed to customers.\n' +
      '2. Supabase Auth + PostgreSQL: Account identity, access control, subscriptions, usage ledger, Drive file references, billing state, audit logs, and Admin Control Center metadata. Supabase does not store video or other media bytes.\n' +
      '3. Browser IndexedDB: Local editing cache and offline outbox for responsive editing and recovery. It synchronizes with central Drive when connected and is not the primary cloud media store.\n' +
      '4. Separate identities: OWNER_ADMIN_EMAIL identifies the verified application administrator; GOOGLE_DRIVE_OWNER_EMAIL identifies the distinct central storage-owner account.'
  },
  {
    id: 'kb-provider-routing',
    slug: 'transcription-provider-preservation',
    title: 'Transcription Provider Policy',
    category: 'ai',
    tags: ['transcription', 'elevenlabs', 'providers'],
    contentMd:
      'The only transcription provider enabled by the production runtime is ElevenLabs Scribe v1 (scribe_v1) for every plan. ' +
      'Automatic provider fallback is disabled. Groq, Deepgram, Sarvam, Cartesia, Gnani, Chariot, and Gemini adapters or keys must not be described as active or selectable unless the runtime routing policy is deliberately changed and verified. ' +
      'Do not run paid benchmarks or change provider routing without explicit owner approval.'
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
      activeTranscriptionProvider: 'elevenlabs',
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
    const dailyMap = new Map();
    for (const entry of ledgerEntries) {
      const ts = entry?.createdAt || entry?.timestamp || entry?.recordedAt || '';
      const day = String(ts).slice(0, 10) || new Date().toISOString().slice(0, 10);
      const row = dailyMap.get(day) || { date: day, aiMinutesUsed: 0, roughCutMinutesUsed: 0, exportsCount: 0, requestsCount: 0 };
      const mins = Number(entry?.minutesUsed || entry?.minutes || 0);
      if (entry?.feature === 'rough_cut') row.roughCutMinutesUsed += mins;
      else row.aiMinutesUsed += mins;
      if (entry?.feature === 'export') row.exportsCount += 1;
      row.requestsCount += 1;
      dailyMap.set(day, row);
    }
    const dailyUsage = Array.from(dailyMap.values()).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);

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
      dailyUsage,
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
      const result = this.store.getOverview();
      const enforceRuntimeProvider = overview => overview && ({
        ...overview,
        activeTranscriptionProvider: 'elevenlabs',
        runtimeRoutingProvider: 'elevenlabs'
      });
      return result && typeof result.then === 'function'
        ? result.then(enforceRuntimeProvider)
        : enforceRuntimeProvider(result);
    }
    const usage = this._collectUsageStats();
    const billing = this._collectBillingStats();
    const projects = this.projectRepo?.projects instanceof Map
      ? Array.from(this.projectRepo.projects.values())
      : [];

    return {
      ownerAdminEmail: this.ownerAdminEmail,
      activeTranscriptionProvider: 'elevenlabs',
      runtimeRoutingProvider: 'elevenlabs',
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

  getProvidersStatus() {
    const runtimeOptions = typeof this.providerRegistry?.listTranscriptionOptions === 'function'
      ? this.providerRegistry.listTranscriptionOptions()
      : [];
    const elevenLabsOption = runtimeOptions.find(option => option.id === 'elevenlabs');
    const registryNames = typeof this.providerRegistry?.names === 'function'
      ? this.providerRegistry.names()
      : [];

    return {
      activeProvider: 'elevenlabs',
      activeModel: 'scribe_v1',
      fallbackEnabled: false,
      routingPreserved: true,
      routingLocked: true,
      routingPolicy: 'elevenlabs_only',
      updatedAt: this.settings.updatedAt,
      providers: [{
        id: 'elevenlabs',
        name: 'ElevenLabs Scribe',
        configured: elevenLabsOption
          ? Boolean(elevenLabsOption.configured)
          : Boolean(process.env.ELEVENLABS_API_KEY),
        registered: registryNames.includes('elevenlabs'),
        planAllowed: true,
        wordTimestamps: true,
        defaultModel: 'scribe_v1',
        models: elevenLabsOption?.models || [{ id: 'scribe_v1', label: 'Scribe v1', isDefault: true }],
        role: 'active_default'
      }]
    };
  }

  updateProviderSettings(actor, patch = {}) {
    if (patch.activeProvider !== undefined && patch.activeProvider !== 'elevenlabs') {
      throw new ValidationError('Only ElevenLabs Scribe (scribe_v1) is enabled for transcription on every plan.');
    }
    if (patch.fallbackEnabled === true) {
      throw new ValidationError('Automatic transcription-provider fallback is disabled by the current runtime policy.');
    }

    const before = { ...this.settings };
    this.settings.activeTranscriptionProvider = 'elevenlabs';
    this.settings.transcriptionFallbackEnabled = false;
    this.settings.updatedAt = new Date().toISOString();
    this.recordAudit({
      actor,
      action: 'provider_settings.policy_verified',
      targetType: 'platform_settings',
      targetId: 'active_transcription_provider',
      metadata: { before, after: { activeProvider: 'elevenlabs', fallbackEnabled: false } }
    });
    return this.getProvidersStatus();
  }

  // Knowledge Base CRUD
  listKnowledgeDocs() {
    const normalize = docs => (Array.isArray(docs) ? docs : []).map(doc => {
      if (doc?.id === 'kb-provider-routing' || doc?.slug === 'transcription-provider-preservation') {
        const policy = DEFAULT_KNOWLEDGE_DOCS.find(item => item.id === 'kb-provider-routing');
        return {
          ...doc,
          tags: [...policy.tags],
          contentMd: policy.contentMd
        };
      }
      if (doc?.id === 'kb-storage-arch' || doc?.slug === 'three-layer-storage-architecture') {
        const policy = DEFAULT_KNOWLEDGE_DOCS.find(item => item.id === 'kb-storage-arch');
        return {
          ...doc,
          tags: [...policy.tags],
          contentMd: policy.contentMd
        };
      }
      return doc;
    });
    const stored = this.store?.listKnowledgeDocs
      ? this.store.listKnowledgeDocs()
      : Array.from(this.knowledgeDocs.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return stored && typeof stored.then === 'function'
      ? stored.then(normalize)
      : normalize(stored);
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
    const normalize = items => {
      const integrations = Array.isArray(items) ? items.map(item => ({ ...item })) : [];
      const centralDrivePolicy = DEFAULT_INTEGRATIONS.find(item => item.serviceKey === 'google_drive');
      const centralDrive = integrations.find(item => item.serviceKey === 'google_drive');
      if (centralDrive) {
        Object.assign(centralDrive, {
          displayName: centralDrivePolicy.displayName,
          category: centralDrivePolicy.category,
          purpose: centralDrivePolicy.purpose,
          envVarNames: [...centralDrivePolicy.envVarNames],
          docsUrl: centralDrivePolicy.docsUrl,
          notes: centralDrivePolicy.notes
        });
      } else {
        integrations.push({
          ...centralDrivePolicy,
          envVarNames: [...centralDrivePolicy.envVarNames]
        });
      }

      const runtimeProvider = integrations.find(item => item.serviceKey === 'elevenlabs');
      if (!runtimeProvider) {
        integrations.push({
          id: 'runtime-elevenlabs',
          serviceKey: 'elevenlabs',
          displayName: 'ElevenLabs Scribe v1',
          category: 'transcription',
          purpose: 'Only transcription provider currently enabled across all plans; word-level timestamps.',
          envVarNames: ['ELEVENLABS_API_KEY'],
          docsUrl: 'https://elevenlabs.io/docs',
          status: 'active',
          notes: 'Authoritative runtime provider; automatic fallback is disabled'
        });
      }
      for (const item of integrations) {
        if (['groq', 'deepgram', 'sarvam', 'cartesia', 'gnani', 'chariot', 'gemini'].includes(item.serviceKey)
          && item.category === 'transcription') {
          item.status = 'disabled';
          item.notes = 'Not enabled for transcription by the current ElevenLabs-only runtime policy';
        }
      }
      return integrations.sort((a, b) => {
        if (a.serviceKey === 'elevenlabs') return -1;
        if (b.serviceKey === 'elevenlabs') return 1;
        return String(a.displayName || '').localeCompare(String(b.displayName || ''));
      });
    };

    const stored = this.store?.listIntegrations
      ? this.store.listIntegrations()
      : Array.from(this.integrations.values());
    return stored && typeof stored.then === 'function'
      ? stored.then(normalize)
      : normalize(stored);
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
