/**
 * Configurable Free, Creator, and Pro plan quota catalog.
 * NOTE: Commercial INR prices & paid activation require explicit owner approval;
 * default placeholder amounts stay 0 until configured from server DB/env.
 */

const PROVISIONAL_PLANS = Object.freeze({
  free: Object.freeze({
    planCode: 'free',
    displayName: 'Free',
    commercialPricingStatus: 'PROVISIONAL_UNPRICED',
    amountPaise: 0,
    currency: 'INR',
    razorpayPlanId: null,
    aiMinutesLimit: 30,
    maxProjects: 3,
    retentionDays: 7,
    maxBrandKits: 1,
    maxStorageBytes: 512 * 1024 * 1024,
    maxExportsPerMonth: 5,
    exportTier: 'limited',
    processingPriority: 10
  }),
  creator: Object.freeze({
    planCode: 'creator',
    displayName: 'Creator',
    commercialPricingStatus: 'PROVISIONAL_UNPRICED',
    amountPaise: 0,
    currency: 'INR',
    razorpayPlanId: null,
    aiMinutesLimit: 300,
    maxProjects: 25,
    retentionDays: 30,
    maxBrandKits: 5,
    maxStorageBytes: 10 * 1024 * 1024 * 1024,
    maxExportsPerMonth: 150,
    exportTier: 'full_hd',
    processingPriority: 20
  }),
  pro: Object.freeze({
    planCode: 'pro',
    displayName: 'Pro',
    commercialPricingStatus: 'PROVISIONAL_UNPRICED',
    amountPaise: 0,
    currency: 'INR',
    razorpayPlanId: null,
    aiMinutesLimit: 1000,
    maxProjects: 100,
    retentionDays: 30,
    maxBrandKits: 20,
    maxStorageBytes: 50 * 1024 * 1024 * 1024,
    maxExportsPerMonth: 500,
    exportTier: 'premium',
    processingPriority: 30
  })
});

function createPlanCatalog(overrides = {}) {
  const plans = new Map();
  for (const [code, base] of Object.entries(PROVISIONAL_PLANS)) {
    plans.set(code, Object.freeze({ ...base, ...(overrides[code] || {}) }));
  }

  return {
    getPlan(code) {
      return plans.get(String(code || 'free').toLowerCase()) || null;
    },
    listPlans() {
      return [...plans.values()];
    }
  };
}

module.exports = {
  PROVISIONAL_PLANS,
  createPlanCatalog
};
