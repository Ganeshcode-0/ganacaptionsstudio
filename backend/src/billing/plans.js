/**
 * Server-authoritative subscription plan catalog for Gana Captions Studio.
 * Approved INR pricing:
 *   - Free:        ₹0/mo   (₹0/yr)      — 5 transcription minutes/month
 *   - Creator:     ₹199/mo (₹1,990/yr)
 *   - Pro Creator: ₹499/mo (₹4,990/yr)  — includes behind-the-person masking
 *   - Studio:      ₹1,499/mo (₹14,990/yr) — includes behind-the-person masking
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
    amountPaise: 0,
    annualAmountPaise: 0,
    currency: 'INR',
    amountUsdCents: null,
    annualAmountUsdCents: null,
    usdCheckoutEnabled: false,
    razorpayPlanId: null,
    aiMinutesLimit: 5,
    maxProjects: 3,
    retentionDays: 7,
    maxBrandKits: 1,
    maxStorageBytes: 200 * 1024 * 1024,
    maxExportsPerMonth: 5,
    behindPersonMasking: false,
    exportTier: 'limited',
    processingPriority: 10
  }),
  creator: Object.freeze({
    planCode: 'creator',
    displayName: 'Creator',
    commercialPricingStatus: 'APPROVED_INR',
    amountPaise: 19900,
    annualAmountPaise: 199000,
    currency: 'INR',
    amountUsdCents: null,
    annualAmountUsdCents: null,
    usdCheckoutEnabled: false,
    razorpayPlanId: null,
    aiMinutesLimit: 300, // Configurable via planOverrides / DB
    maxProjects: 25,
    retentionDays: 30,
    maxBrandKits: 5,
    maxStorageBytes: 10 * 1024 * 1024 * 1024,
    maxExportsPerMonth: 150,
    behindPersonMasking: false,
    exportTier: 'full_hd',
    processingPriority: 20
  }),
  pro_creator: Object.freeze({
    planCode: 'pro_creator',
    displayName: 'Pro Creator',
    commercialPricingStatus: 'APPROVED_INR',
    amountPaise: 49900,
    annualAmountPaise: 499000,
    currency: 'INR',
    amountUsdCents: null,
    annualAmountUsdCents: null,
    usdCheckoutEnabled: false,
    razorpayPlanId: null,
    aiMinutesLimit: 1000, // Configurable via planOverrides / DB
    maxProjects: 100,
    retentionDays: 30,
    maxBrandKits: 20,
    maxStorageBytes: 50 * 1024 * 1024 * 1024,
    maxExportsPerMonth: 500,
    behindPersonMasking: true,
    exportTier: 'premium',
    processingPriority: 30
  }),
  studio: Object.freeze({
    planCode: 'studio',
    displayName: 'Studio',
    commercialPricingStatus: 'APPROVED_INR',
    amountPaise: 149900,
    annualAmountPaise: 1499000,
    currency: 'INR',
    amountUsdCents: null,
    annualAmountUsdCents: null,
    usdCheckoutEnabled: false,
    razorpayPlanId: null,
    aiMinutesLimit: null, // Owner-configurable; do not invent unapproved quota
    maxProjects: 250,
    retentionDays: 90,
    maxBrandKits: 50,
    maxStorageBytes: 100 * 1024 * 1024 * 1024,
    maxExportsPerMonth: 1500,
    behindPersonMasking: true,
    exportTier: 'premium',
    processingPriority: 40
  })
});

// Backward-compatible alias for legacy 'pro' plan code
const PLAN_ALIASES = Object.freeze({
  pro: 'pro_creator'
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
