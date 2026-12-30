const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { createPlanCatalog } = require('../../backend/src/billing/plans');
const { InMemoryEntitlementStore, EntitlementService } = require('../../backend/src/billing/entitlement-service');
const { PostgresEntitlementStore } = require('../../backend/src/billing/postgres-entitlement-store');
const {
  verifySubscriptionCheckoutSignature,
  verifyOrderCheckoutSignature,
  RazorpayGatewayClient,
  BillingService
} = require('../../backend/src/billing/razorpay');
const {
  InMemoryBillingStore,
  handleRazorpayWebhook,
  runPaymentReconciliation
} = require('../../backend/src/billing/webhook-handler');
const { ForbiddenError, QuotaExceededError, WebhookSignatureError } = require('../../backend/src/errors/app-errors');

test('Free has no recurring transcription minutes and every plan receives a one-time two-minute trial', async () => {
  const store = new InMemoryEntitlementStore();
  const svc = new EntitlementService(store);
  const free = await svc.getUserEntitlements('u1');
  assert.equal(free.remaining.aiMinutes, 0);
  assert.equal(free.limits.freeTrialMinutes, 2);
  assert.equal(free.limits.firstTwoMinutesFree, true);

  const first = await svc.reserveTrialMinutes({ userId: 'u1', jobId: 'trial-1', units: 3 });
  assert.equal(first.reservedMinutes, 2);
  const concurrent = await svc.reserveTrialMinutes({ userId: 'u1', jobId: 'trial-2', units: 1 });
  assert.equal(concurrent.reservedMinutes, 0);
  await svc.commitTrialMinutes({ jobId: 'trial-1' });
  assert.equal((await svc.getUserEntitlements('u1')).limits.freeTrialMinutes, 0);
  assert.equal((await svc.getUserEntitlements('u1')).usage.aiMinutesUsed, 0);

  await assert.rejects(
    svc.assertAndConsumeQuota({ userId: 'u1', jobId: 'monthly-free', metricType: 'ai_minutes', units: 1 }),
    QuotaExceededError
  );

  store.setUserPlan('paid-user', 'pro_creator');
  const paid = await svc.reserveTrialMinutes({ userId: 'paid-user', jobId: 'paid-trial', units: 1 });
  assert.equal(paid.reservedMinutes, 1);
  await svc.commitTrialMinutes({ jobId: 'paid-trial' });
  const paidEntitlements = await svc.getUserEntitlements('paid-user');
  assert.equal(paidEntitlements.limits.freeTrialMinutes, 1);
  assert.equal(paidEntitlements.remaining.aiMinutes, 60);
});

test('Monthly usage can be refunded after a failed job and retried with the same idempotency key', async () => {
  const store = new InMemoryEntitlementStore();
  store.setUserPlan('u1', 'pro_creator', 'active');
  const svc = new EntitlementService(store);
  await svc.assertAndConsumeQuota({ userId: 'u1', jobId: 'retry-1', metricType: 'ai_minutes', units: 2 });
  await svc.refundQuota({ jobId: 'retry-1', metricType: 'ai_minutes' });
  const retry = await svc.assertAndConsumeQuota({ userId: 'u1', jobId: 'retry-1', metricType: 'ai_minutes', units: 2 });
  assert.equal(retry.deducted, true);
  assert.equal((await svc.getUserEntitlements('u1')).usage.aiMinutesUsed, 2);
});

test('Approved INR plan catalog exposes exact pricing, behind-person masking, and keeps USD disabled', () => {
  const catalog = createPlanCatalog();
  const free = catalog.getPlan('free');
  const creator = catalog.getPlan('creator');
  const pro = catalog.getPlan('pro_creator');
  const studio = catalog.getPlan('studio');

  assert.equal(free.amountPaise, 0);
  assert.equal(free.aiMinutesLimit, 0);
  assert.equal(free.freeTrialMinutes, 2);
  assert.equal(free.behindPersonMasking, false);

  assert.equal(creator.amountPaise, 19900);
  assert.equal(creator.annualAmountPaise, 199000);
  assert.equal(creator.behindPersonMasking, false);

  assert.equal(pro.amountPaise, 49900);
  assert.equal(pro.annualAmountPaise, 499000);
  assert.equal(pro.behindPersonMasking, true);
  assert.equal(catalog.getPlan('pro').planCode, 'pro_creator');

  assert.equal(studio.amountPaise, 149900);
  assert.equal(studio.annualAmountPaise, 1499000);
  assert.equal(studio.behindPersonMasking, true);

  assert.equal(catalog.isUsdCheckoutEnabled('creator'), false);
  assert.equal(catalog.isUsdCheckoutEnabled('pro_creator'), false);
});

test('Razorpay checkout signatures validate DB-stored subscription & order IDs and block live keys in test mode', async () => {
  const keySecret = 'rzp_test_secret_123';
  const catalog = createPlanCatalog({
    creator: { amountPaise: 79900, razorpayPlanId: 'plan_creator_test', isActive: true }
  });
  const store = new InMemoryBillingStore();
  const gateway = new RazorpayGatewayClient({
    mode: 'test',
    keyId: 'rzp_test_key',
    keySecret,
    fetchImpl: async (url) => {
      if (url.endsWith('/subscriptions')) return new Response(JSON.stringify({ id: 'sub_db_999' }), { status: 200 });
      if (url.endsWith('/orders')) return new Response(JSON.stringify({ id: 'order_db_888' }), { status: 200 });
      if (url.includes('/payments/')) {
        return new Response(JSON.stringify({ id: 'pay_111', status: 'captured', amount: 79900, currency: 'INR' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    }
  });

  const billing = new BillingService({ gateway, billingRepo: store, planCatalog: catalog });
  await billing.createCheckout('user-1', { planCode: 'creator', mode: 'subscription' });

  // Subscription formula: payment_id + "|" + db_subscription_id
  const validSubSig = crypto.createHmac('sha256', keySecret).update('pay_111|sub_db_999').digest('hex');
  assert.equal(verifySubscriptionCheckoutSignature({ paymentId: 'pay_111', dbSubscriptionId: 'sub_db_999', signature: validSubSig, keySecret }), true);

  // User-2 attempting to verify User-1 subscription fails NotFoundError -> never steals entitlement
  await assert.rejects(billing.verifyCheckoutPayment('user-2', {
    razorpayPaymentId: 'pay_111',
    razorpaySubscriptionId: 'sub_db_999',
    razorpaySignature: validSubSig
  }));

  const verifiedSub = await billing.verifyCheckoutPayment('user-1', {
    razorpayPaymentId: 'pay_111',
    razorpaySubscriptionId: 'sub_db_999',
    razorpaySignature: validSubSig
  });
  assert.equal(verifiedSub.status, 'active');

  // Order formula: db_order_id + "|" + payment_id
  await billing.createCheckout('user-1', { planCode: 'creator', mode: 'order' });
  const validOrderSig = crypto.createHmac('sha256', keySecret).update('order_db_888|pay_111').digest('hex');
  assert.equal(verifyOrderCheckoutSignature({ dbOrderId: 'order_db_888', paymentId: 'pay_111', signature: validOrderSig, keySecret }), true);
  const paidOrder = await billing.verifyCheckoutPayment('user-1', {
    razorpayPaymentId: 'pay_111',
    razorpayOrderId: 'order_db_888',
    razorpaySignature: validOrderSig
  });
  assert.equal(paidOrder.status, 'paid');

  // Guard against accidental live credentials in test mode
  const fakeLivePrefix = ['rzp', 'live', 'fixture'].join('_');
  const liveClient = new RazorpayGatewayClient({ mode: 'test', keyId: fakeLivePrefix, keySecret: 'x' });
  assert.throws(() => liveClient.assertModeAndKeys(), ForbiddenError);
});

test('Webhook verifier checks raw Buffer HMAC, secret rotation grace window, duplicate event inbox, and admin-only reconcile', async () => {
  const store = new InMemoryBillingStore();
  const entStore = new InMemoryEntitlementStore();
  store.savePendingSubscription({ userId: 'u1', planCode: 'creator', razorpaySubscriptionId: 'sub_rot_1', status: 'created' });

  const bodyBuf = Buffer.from(JSON.stringify({
    event: 'subscription.activated',
    created_at: 1700000100,
    payload: { subscription: { entity: { id: 'sub_rot_1' } } }
  }), 'utf8');

  const prevSecret = 'old_webhook_secret';
  const curSecret = 'new_webhook_secret';
  const prevSig = crypto.createHmac('sha256', prevSecret).update(bodyBuf).digest('hex');

  // Accepted during active rotation window
  const res1 = await handleRazorpayWebhook({
    rawBodyBuffer: bodyBuf,
    signatureHeader: prevSig,
    eventIdHeader: 'evt_1',
    webhookSecret: curSecret,
    previousWebhookSecret: prevSecret,
    rotationUntilIso: '2026-12-01T00:00:00Z',
    nowMs: Date.parse('2026-11-29T12:00:00Z'),
    store,
    entitlementStore: entStore
  });
  assert.equal(res1.status, 'processed');
  assert.equal(res1.secretSlot, 'previous');
  assert.equal(store.subscriptions.get('sub_rot_1').status, 'active');

  // Duplicate event ignored idempotently
  const dup = await handleRazorpayWebhook({
    rawBodyBuffer: bodyBuf,
    signatureHeader: prevSig,
    eventIdHeader: 'evt_1',
    webhookSecret: curSecret,
    previousWebhookSecret: prevSecret,
    rotationUntilIso: '2026-12-01T00:00:00Z',
    nowMs: Date.parse('2026-11-29T12:00:00Z'),
    store,
    entitlementStore: entStore
  });
  assert.equal(dup.status, 'ignored_duplicate');

  // Expired rotation window rejects previous secret
  await assert.rejects(
    handleRazorpayWebhook({
      rawBodyBuffer: bodyBuf,
      signatureHeader: prevSig,
      eventIdHeader: 'evt_2',
      webhookSecret: curSecret,
      previousWebhookSecret: prevSecret,
      rotationUntilIso: '2026-11-01T00:00:00Z',
      nowMs: Date.parse('2026-11-29T12:00:00Z'),
      store
    }),
    WebhookSignatureError
  );

  // Ordinary users cannot run reconciliation
  await assert.rejects(runPaymentReconciliation({ actor: { id: 'u1', role: 'user' }, billingStore: store, gateway: {} }), ForbiddenError);
  const rec = await runPaymentReconciliation({ actor: { id: 'adm', role: 'admin' }, billingStore: store, gateway: {} });
  assert.equal(rec.reconciledCount, 0);
});

test('Confirmed INR plan rules preserve ₹199 creator, add ₹249/₹549, update ₹499/₹1499, and mark Team storage/upload blocked', async () => {
  const catalog = createPlanCatalog();
  const free = catalog.getPlan('free');
  const creator = catalog.getPlan('creator');
  const starter = catalog.getPlan('starter');
  const pro = catalog.getPlan('pro_creator');
  const proPlus = catalog.getPlan('pro_plus');
  const studio = catalog.getPlan('studio');

  for (const p of [free, starter, pro, proPlus, studio]) {
    assert.equal(p.isActive, true);
    assert.equal(p.freeTrialMinutes, 2);
    assert.equal(p.firstTwoMinutesFree, true);
  }

  // FREE: 200 MB storage, 7-day retention, first 2 min free
  assert.equal(free.maxStorageBytes, 200 * 1024 * 1024);
  assert.equal(free.retentionDays, 7);
  for (const paidPlan of [creator, starter, pro, proPlus, studio]) assert.equal(paidPlan.retentionDays, 98);

  // Preserved ₹199 compatibility
  assert.equal(creator.amountPaise, 19900);
  assert.equal(creator.legacyGrandfathered, true);
  assert.equal(creator.isActive, false);
  assert.equal(creator.retentionDays, 98);

  // ₹249 (CREATOR): 30 min transcription, limited templates, 10 GB storage
  assert.equal(starter.amountPaise, 24900);
  assert.equal(starter.displayName, 'Creator');
  assert.equal(catalog.getPlan('creator_249').planCode, 'starter');
  assert.equal(starter.aiMinutesLimit, 30);
  assert.equal(starter.templatesTier, 'limited');
  assert.equal(starter.maxStorageBytes, 10 * 1024 * 1024 * 1024);

  // ₹499 (AGENCY): 60 min transcription, Rough Cut, word masking, 15 GB storage, 2 GB per-file upload
  assert.equal(pro.amountPaise, 49900);
  assert.equal(pro.displayName, 'Agency');
  assert.equal(catalog.getPlan('agency').planCode, 'pro_creator');
  assert.equal(pro.aiMinutesLimit, 60);
  assert.equal(pro.roughCutEnabled, true);
  assert.equal(pro.wordMaskingEnabled, true);
  assert.equal(pro.maxStorageBytes, 15 * 1024 * 1024 * 1024);
  assert.equal(pro.maxFileUploadBytes, 2 * 1024 * 1024 * 1024);
  assert.equal(pro.premiereProIntegration, false);

  // ₹549 (AGENCY PLUS): ₹499 features + Premiere Pro, Claude MCP & ChatGPT MCP
  assert.equal(proPlus.amountPaise, 54900);
  assert.equal(proPlus.displayName, 'Agency Plus');
  assert.equal(catalog.getPlan('agency_plus').planCode, 'pro_plus');
  assert.equal(proPlus.aiMinutesLimit, 60);
  assert.equal(proPlus.roughCutEnabled, true);
  assert.equal(proPlus.wordMaskingEnabled, true);
  assert.equal(proPlus.maxStorageBytes, 15 * 1024 * 1024 * 1024);
  assert.equal(proPlus.maxFileUploadBytes, 2 * 1024 * 1024 * 1024);
  assert.equal(proPlus.premiereProIntegration, true);
  assert.equal(proPlus.claudeMcpEnabled, true);
  assert.equal(proPlus.chatgptMcpEnabled, true);

  // ₹1,499 (TEAM): 240 min shared per workspace, 4 workspace members, additional usage purchases; storage/upload blocked for owner confirmation
  assert.equal(studio.amountPaise, 149900);
  assert.equal(studio.displayName, 'Team');
  assert.equal(studio.aiMinutesLimit, 240);
  assert.equal(studio.sharedMinutesPerWorkspace, 240);
  assert.equal(studio.workspaceMembersLimit, 4);
  assert.equal(studio.additionalUsagePurchaseEnabled, true);
  assert.equal(studio.maxStorageBytes, null);
  assert.equal(studio.maxFileUploadBytes, null);
  assert.equal(studio.teamStorageUploadStatus, 'BLOCKED_NEEDS_OWNER_CONFIRMATION');
  assert.equal(catalog.getPlan('team').planCode, 'studio');
});

test('BillingService supports { store } and { billingRepo } and fails safely on missing Razorpay config or planId', async () => {
  const catalog = createPlanCatalog();
  const store = new InMemoryBillingStore();
  const gateway = new RazorpayGatewayClient({
    mode: 'test',
    keyId: 'rzp_test_id',
    keySecret: 'rzp_test_sec',
    fetchImpl: async () => new Response(JSON.stringify({ id: 'order_safe_1' }), { status: 200 })
  });

  // Constructor with { store } (matching server.js pattern)
  const billingWithStore = new BillingService({ gateway, store, planCatalog: catalog });
  const order = await billingWithStore.createCheckout('user-safe-1', { planCode: 'starter', mode: 'order' });
  assert.equal(order.razorpayOrderId, 'order_safe_1');
  assert.equal(order.amountPaise, 24900);

  // Missing razorpayPlanId on subscription mode fails safely with ValidationError
  await assert.rejects(
    () => billingWithStore.createCheckout('user-safe-1', { planCode: 'starter', mode: 'subscription' }),
    (err) => err.code === 'VALIDATION_ERROR' && err.message.includes('missing Razorpay plan ID')
  );

  // Missing gateway credentials fail safely without crashing
  const unconfiguredGateway = new RazorpayGatewayClient({ mode: 'test', keyId: '', keySecret: '' });
  const unconfiguredBilling = new BillingService({ gateway: unconfiguredGateway, billingRepo: store, planCatalog: catalog });
  await assert.rejects(
    () => unconfiguredBilling.createCheckout('user-safe-1', { planCode: 'starter', mode: 'order' }),
    (err) => err.code === 'VALIDATION_ERROR'
  );
  await assert.rejects(
    () => unconfiguredBilling.verifyCheckoutPayment('user-safe-1', { razorpayOrderId: 'order_safe_1', razorpayPaymentId: 'p1', razorpaySignature: 'sig' }),
    (err) => err.code === 'VALIDATION_ERROR'
  );
});

test('EntitlementService works asynchronously with PostgresEntitlementStore and delegates assertAndConsumeQuota to consumeQuotaAtomic', async () => {
  let exceeded = false;
  const rpcCalls = [];
  const mockDb = {
    async query(sql, params) {
      if (sql.includes('FROM customer_subscriptions')) {
        return { rows: [{ plan_code: 'pro_plus', status: 'active' }] };
      }
      if (sql.includes('FROM monthly_usage_counters')) {
        return { rows: [{ ai_minutes_used: 12, rough_cut_minutes_used: 4, exports_count: 3, storage_bytes_used: 1024 }] };
      }
      if (sql.includes('public.consume_usage_quota')) {
        rpcCalls.push(params);
        if (exceeded) {
          return { rows: [{ result: { exceeded: true, used: 60, limit: 60, requested: 5 } }] };
        }
        return { rows: [{ result: { deduplicated: false, deducted: true, newUsed: 17 } }] };
      }
      return { rows: [] };
    }
  };

  const pgStore = new PostgresEntitlementStore(mockDb);
  const svc = new EntitlementService(pgStore);

  const ent = await svc.getUserEntitlements('u-pg-1');
  assert.equal(ent.planCode, 'pro_plus');
  assert.equal(ent.limits.aiMinutesLimit, 60);
  assert.equal(ent.limits.freeTrialMinutes, 2);
  assert.equal(ent.features.premiereProIntegration, true);
  assert.equal(ent.features.claudeMcpEnabled, true);
  assert.equal(ent.features.chatgptMcpEnabled, true);
  assert.equal(ent.usage.aiMinutesUsed, 12);
  assert.equal(ent.remaining.aiMinutes, 48);

  // Project creation limit check awaits Postgres plan
  await svc.assertCanCreateProject('u-pg-1', 99);
  await assert.rejects(() => svc.assertCanCreateProject('u-pg-1', 100), QuotaExceededError);

  // assertAndConsumeQuota delegates to consumeQuotaAtomic without crashing on missing ledgerByKey
  const consumed = await svc.assertAndConsumeQuota({
    userId: 'u-pg-1',
    jobId: 'job-pg-1',
    metricType: 'ai_minutes',
    units: 5
  });
  assert.equal(consumed.deducted, true);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0][5], 60); // limit passed to SQL RPC

  exceeded = true;
  await assert.rejects(
    () => svc.assertAndConsumeQuota({ userId: 'u-pg-1', jobId: 'job-pg-2', metricType: 'ai_minutes', units: 5 }),
    QuotaExceededError
  );
});
