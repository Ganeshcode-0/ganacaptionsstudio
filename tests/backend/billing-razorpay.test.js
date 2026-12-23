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

test('EntitlementService enforces approved 5 min Free limit and deduplicates retries via idempotency key', async () => {
  const store = new InMemoryEntitlementStore();
  const svc = new EntitlementService(store);

  assert.equal(svc.getUserEntitlements('u1').remaining.aiMinutes, 5);
  await svc.assertAndConsumeQuota({ userId: 'u1', jobId: 'job-1', metricType: 'ai_minutes', units: 3 });
  // Replay/retry for same job-1 must NOT charge twice
  const retry = await svc.assertAndConsumeQuota({ userId: 'u1', jobId: 'job-1', metricType: 'ai_minutes', units: 3 });
  assert.equal(retry.deduplicated, true);
  assert.equal(svc.getUserEntitlements('u1').usage.aiMinutesUsed, 3);

  await assert.rejects(
    svc.assertAndConsumeQuota({ userId: 'u1', jobId: 'job-2', metricType: 'ai_minutes', units: 3 }),
    QuotaExceededError
  );
});

test('In-memory and PostgreSQL entitlement stores return the effective persisted plan code', async () => {
  const memory = new InMemoryEntitlementStore();
  memory.setUserPlan('user-pro', 'pro_creator', 'active');
  memory.setUserPlan('user-expired', 'studio', 'cancelled');
  assert.equal(memory.getUserPlan('user-pro'), 'pro_creator');
  assert.equal(memory.getUserPlan('user-expired'), 'free');

  const db = {
    async query(sql, params) {
      assert.match(sql, /FROM customer_subscriptions/);
      assert.match(sql, /JOIN subscription_plans/);
      assert.deepEqual(params, ['user-pro']);
      return { rows: [{ plan_code: 'pro_creator', status: 'active' }] };
    }
  };
  const postgres = new PostgresEntitlementStore(db);
  assert.equal(await postgres.getUserPlan('user-pro'), 'pro_creator');
});

test('Approved INR plan catalog exposes exact pricing, behind-person masking, and keeps USD disabled', () => {
  const catalog = createPlanCatalog();
  const free = catalog.getPlan('free');
  const creator = catalog.getPlan('creator');
  const pro = catalog.getPlan('pro_creator');
  const studio = catalog.getPlan('studio');

  assert.equal(free.amountPaise, 0);
  assert.equal(free.aiMinutesLimit, 5);
  assert.equal(free.maxStorageBytes, 200 * 1024 * 1024);
  assert.equal(creator.maxStorageBytes, 10 * 1024 * 1024 * 1024);
  assert.equal(pro.maxStorageBytes, 50 * 1024 * 1024 * 1024);
  assert.equal(studio.maxStorageBytes, 100 * 1024 * 1024 * 1024);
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

test('EntitlementService awaits PostgreSQL plan and usage reads and delegates quota checks to atomic RPC', async () => {
  const sqlCalls = [];
  const db = {
    async query(sql, params) {
      sqlCalls.push({ sql, params });
      if (/FROM customer_subscriptions/.test(sql)) {
        return { rows: [{ plan_code: 'pro_creator', status: 'active' }] };
      }
      if (/FROM monthly_usage_counters/.test(sql)) {
        return { rows: [{
          user_id: 'user-pro',
          period_start: '2026-12-01',
          ai_minutes_used: 120,
          rough_cut_minutes_used: 3,
          exports_count: 4,
          storage_bytes_used: 1024
        }] };
      }
      if (/consume_usage_quota/.test(sql)) {
        return { rows: [{ result: { exceeded: false, deducted: true, used: 121, limit: 1000 } }] };
      }
      throw new Error('Unexpected SQL in entitlement test: ' + sql);
    }
  };
  const store = new PostgresEntitlementStore(db);
  const service = new EntitlementService(store);

  const report = await service.getUserEntitlementsAsync('user-pro', '2026-12-01');
  assert.equal(report.planCode, 'pro_creator');
  assert.equal(report.limits.aiMinutesLimit, 1000);
  assert.equal(report.usage.aiMinutesUsed, 120);
  assert.equal(report.remaining.aiMinutes, 880);

  await service.assertCanCreateProjectAsync('user-pro', 20);
  const usage = await service.assertAndConsumeQuota({
    userId: 'user-pro',
    jobId: 'job-pro-1',
    metricType: 'ai_minutes',
    units: 1
  });
  assert.equal(usage.deducted, true);
  assert.equal(sqlCalls.filter(x => /consume_usage_quota/.test(x.sql)).length, 1);
  assert.ok(sqlCalls.some(x => /FROM monthly_usage_counters/.test(x.sql)));
});

test('In-memory entitlement quota refund is idempotent and restores the correct monthly counter', async () => {
  const store = new InMemoryEntitlementStore();
  const service = new EntitlementService(store);
  const debit = await service.assertAndConsumeQuota({
    userId: 'u-refund',
    jobId: 'job-refund-1',
    metricType: 'ai_minutes',
    units: 2,
    period: '2026-12-01'
  });
  assert.equal(debit.deducted, true);
  assert.equal(service.getUserEntitlements('u-refund', '2026-12-01').usage.aiMinutesUsed, 2);

  const refund = await service.refundQuota({ jobId: 'job-refund-1', metricType: 'ai_minutes' });
  assert.equal(refund.refunded, true);
  assert.equal(refund.units, 2);
  assert.equal(service.getUserEntitlements('u-refund', '2026-12-01').usage.aiMinutesUsed, 0);

  const duplicateRefund = await service.refundQuota({ jobId: 'job-refund-1', metricType: 'ai_minutes' });
  assert.equal(duplicateRefund.refunded, false);
  assert.equal(duplicateRefund.reason, 'already_refunded');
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
