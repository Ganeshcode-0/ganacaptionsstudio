/**
 * Server-authoritative subscription plan catalog for Gana Captions Studio.
 * Approved INR pricing:
 *   - Free:        ₹0/mo   (₹0/yr)      — no recurring transcription minutes; first 2 minutes are a one-time account trial
 *   - Creator:     ₹199/mo (₹1,990/yr)  — preserved grandfathered ₹199 tier (no silent migration)
 *   - Starter:     ₹249/mo              — 30 min transcription, limited templates, 10 GB storage
 *   - Pro Creator: ₹499/mo (₹4,990/yr)  — 60 min transcription, Rough Cut, word masking, 15 GB storage, 2 GB per-file upload
 *   - Pro Plus:    ₹549/mo              — ₹499 features + Premiere Pro, Claude MCP & ChatGPT MCP entitlements
 *   - Studio/Team: ₹1,499/mo (₹14,990/yr) — 240 min shared per workspace, 4 workspace members
 *                                           (Team storage/upload limits blocked pending owner confirmation)
 *
 * USD pricing is explicitly NOT invented or auto-converted from INR.
 * USD checkout stays disabled (usdCheckoutEnabled: false) until approved USD
 * prices are configured via environment/DB overrides.
 */

const PLAN_CATALOG = Object.freeze({
  free: Object.freeze({
    planCode: 'free',
    displayName: 'Free',
    commercialPricingStatus: 'APPROVED_INR',
    isActive: true,
    amountPaise: 0,
    annualAmountPaise: 0,
    currency: 'INR',
    amountUsdCents: null,
    annualAmountUsdCents: null,
    usdCheckoutEnabled: false,
    razorpayPlanId: null,
    aiMinutesLimit: 0,
    freeTrialMinutes: 2,
    firstTwoMinutesFree: true,
    maxProjects: 3,
    retentionDays: 7,
    maxBrandKits: 1,
    maxStorageBytes: 200 * 1024 * 1024,
    maxFileUploadBytes: null,
    maxExportsPerMonth: 5,
    templatesTier: 'limited',
    roughCutEnabled: false,
    wordMaskingEnabled: false,
    behindPersonMasking: false,
    premiereProIntegration: false,
    claudeMcpEnabled: false,
    chatgptMcpEnabled: false,
    workspaceMembersLimit: 1,
    sharedMinutesPerWorkspace: null,
    exportTier: 'limited',
    processingPriority: 10
  }),
  creator: Object.freeze({
    planCode: 'creator',
    displayName: 'Creator',
    commercialPricingStatus: 'APPROVED_INR',
    isActive: false, // grandfathered plan; existing subscriptions remain valid; new purchases use ₹249 Creator
    legacyGrandfathered: true,
    amountPaise: 19900,
    annualAmountPaise: 199000,
    currency: 'INR',
    amountUsdCents: null,
    annualAmountUsdCents: null,
    usdCheckoutEnabled: false,
    razorpayPlanId: null,
    aiMinutesLimit: 300, // Configurable via planOverrides / DB; preserved for existing ₹199 customers
    freeTrialMinutes: 2,
    firstTwoMinutesFree: true,
    maxProjects: 25,
    retentionDays: 98,
    maxBrandKits: 5,
    maxStorageBytes: 10 * 1024 * 1024 * 1024,
    maxFileUploadBytes: null,
    maxExportsPerMonth: 150,
    templatesTier: 'limited',
    roughCutEnabled: false,
    wordMaskingEnabled: false,
    behindPersonMasking: false,
    premiereProIntegration: false,
    claudeMcpEnabled: false,
    chatgptMcpEnabled: false,
    workspaceMembersLimit: 1,
    sharedMinutesPerWorkspace: null,
    exportTier: 'full_hd',
    processingPriority: 20
  }),
  starter: Object.freeze({
    planCode: 'starter',
    displayName: 'Creator',
    commercialPricingStatus: 'APPROVED_INR',
    isActive: true,
    amountPaise: 24900,
    annualAmountPaise: null,
    currency: 'INR',
    amountUsdCents: null,
    annualAmountUsdCents: null,
    usdCheckoutEnabled: false,
    razorpayPlanId: null,
    aiMinutesLimit: 30,
    freeTrialMinutes: 2,
    firstTwoMinutesFree: true,
    maxProjects: 25,
    retentionDays: 98,
    maxBrandKits: 5,
    maxStorageBytes: 10 * 1024 * 1024 * 1024,
    maxFileUploadBytes: null,
    maxExportsPerMonth: 150,
    templatesTier: 'limited',
    roughCutEnabled: false,
    wordMaskingEnabled: false,
    behindPersonMasking: false,
    premiereProIntegration: false,
    claudeMcpEnabled: false,
    chatgptMcpEnabled: false,
    workspaceMembersLimit: 1,
    sharedMinutesPerWorkspace: null,
    exportTier: 'full_hd',
    processingPriority: 20
  }),
  pro_creator: Object.freeze({
    planCode: 'pro_creator',
    displayName: 'Agency',
    commercialPricingStatus: 'APPROVED_INR',
    isActive: true,
    amountPaise: 49900,
    annualAmountPaise: 499000,
    currency: 'INR',
    amountUsdCents: null,
    annualAmountUsdCents: null,
    usdCheckoutEnabled: false,
    razorpayPlanId: null,
    aiMinutesLimit: 60,
    freeTrialMinutes: 2,
    firstTwoMinutesFree: true,
    maxProjects: 100,
    retentionDays: 98,
    maxBrandKits: 20,
    maxStorageBytes: 15 * 1024 * 1024 * 1024,
    maxFileUploadBytes: 2 * 1024 * 1024 * 1024,
    maxExportsPerMonth: 500,
    templatesTier: 'full',
    roughCutEnabled: true,
    wordMaskingEnabled: true,
    behindPersonMasking: true,
    premiereProIntegration: false,
    claudeMcpEnabled: false,
    chatgptMcpEnabled: false,
    workspaceMembersLimit: 1,
    sharedMinutesPerWorkspace: null,
    exportTier: 'premium',
    processingPriority: 30
  }),
  pro_plus: Object.freeze({
    planCode: 'pro_plus',
    displayName: 'Agency Plus',
    commercialPricingStatus: 'APPROVED_INR',
    isActive: true,
    amountPaise: 54900,
    annualAmountPaise: null,
    currency: 'INR',
    amountUsdCents: null,
    annualAmountUsdCents: null,
    usdCheckoutEnabled: false,
    razorpayPlanId: null,
    aiMinutesLimit: 60,
    freeTrialMinutes: 2,
    firstTwoMinutesFree: true,
    maxProjects: 100,
    retentionDays: 98,
    maxBrandKits: 20,
    maxStorageBytes: 15 * 1024 * 1024 * 1024,
    maxFileUploadBytes: 2 * 1024 * 1024 * 1024,
    maxExportsPerMonth: 500,
    templatesTier: 'full',
    roughCutEnabled: true,
    wordMaskingEnabled: true,
    behindPersonMasking: true,
    premiereProIntegration: true,
    claudeMcpEnabled: true,
    chatgptMcpEnabled: true,
    workspaceMembersLimit: 1,
    sharedMinutesPerWorkspace: null,
    exportTier: 'premium',
    processingPriority: 35
  }),
  studio: Object.freeze({
    planCode: 'studio',
    displayName: 'Team',
    commercialPricingStatus: 'APPROVED_INR',
    isActive: true,
    amountPaise: 149900,
    annualAmountPaise: 1499000,
    currency: 'INR',
    amountUsdCents: null,
    annualAmountUsdCents: null,
    usdCheckoutEnabled: false,
    razorpayPlanId: null,
    aiMinutesLimit: 240,
    freeTrialMinutes: 2,
    firstTwoMinutesFree: true,
    maxProjects: 250,
    retentionDays: 98,
    maxBrandKits: 50,
    maxStorageBytes: null, // BLOCKED: Team storage quota needs owner confirmation
    maxFileUploadBytes: null, // BLOCKED: Team per-file upload limit needs owner confirmation
    teamStorageUploadStatus: 'BLOCKED_NEEDS_OWNER_CONFIRMATION',
    maxExportsPerMonth: 1500,
    templatesTier: 'full',
    roughCutEnabled: true,
    wordMaskingEnabled: true,
    behindPersonMasking: true,
    premiereProIntegration: true,
    claudeMcpEnabled: true,
    chatgptMcpEnabled: true,
    workspaceMembersLimit: 4,
    sharedMinutesPerWorkspace: 240,
    additionalUsagePurchaseEnabled: true,
    exportTier: 'premium',
    processingPriority: 40
  })
});

// Backward-compatible aliases
const PLAN_ALIASES = Object.freeze({
  creator_249: 'starter',
  pro: 'pro_creator',
  agency: 'pro_creator',
  agency_plus: 'pro_plus',
  team: 'studio'
});

function createPlanCatalog(overrides = {}) {
  const plans = new Map();
  for (const [code, base] of Object.entries(PLAN_CATALOG)) {
    const merged = { ...base, ...(overrides[code] || {}) };
    if (code === 'pro_creator' && overrides.pro) {
      Object.assign(merged, overrides.pro);
    }
    plans.set(code, Object.freeze(merged));
  }

  return {
    getPlan(code) {
      const normalized = String(code || 'free').toLowerCase();
      const canonical = PLAN_ALIASES[normalized] || normalized;
      return plans.get(canonical) || null;
    },
    listPlans() {
      return [...plans.values()];
    },
    isUsdCheckoutEnabled(code) {
      const plan = this.getPlan(code);
      return Boolean(plan && plan.usdCheckoutEnabled === true && Number.isInteger(plan.amountUsdCents) && plan.amountUsdCents > 0);
    }
  };
}

module.exports = {
  PLAN_CATALOG,
  PROVISIONAL_PLANS: PLAN_CATALOG,
  PLAN_ALIASES,
  createPlanCatalog
};
