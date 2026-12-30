/**
 * Razorpay raw-body HMAC-SHA256 webhook verifier with secret-rotation support,
 * atomic event deduplication, monotonic subscription lifecycle transitions, and
 * internal/admin-only reconciliation helpers.
 */

const crypto = require('crypto');
const { ForbiddenError, WebhookSignatureError } = require('../errors/app-errors');
const { timingSafeHexCompare } = require('./razorpay');

const SUBSCRIPTION_STATE_RANK = Object.freeze({
  created: 1,
  authenticated: 2,
  active: 3,
  past_due: 4,
  grace_period: 4,
  halted: 5,
  cancelled: 6,
  completed: 6,
  expired: 6
});

function verifyWebhookRawSignature({
  rawBodyBuffer,
  signatureHeader,
  webhookSecret,
  previousWebhookSecret = '',
  rotationUntilIso = '',
  nowMs = Date.now()
}) {
  if (!Buffer.isBuffer(rawBodyBuffer) || !signatureHeader || !webhookSecret) {
    throw new WebhookSignatureError('Missing raw payload, signature header, or webhook secret.');
  }

  const primaryHex = crypto.createHmac('sha256', webhookSecret).update(rawBodyBuffer).digest('hex');
  if (timingSafeHexCompare(signatureHeader, primaryHex)) {
    return { valid: true, secretSlot: 'primary' };
  }

  if (previousWebhookSecret && rotationUntilIso) {
    const untilMs = Date.parse(rotationUntilIso);
    if (Number.isFinite(untilMs) && nowMs <= untilMs) {
      const prevHex = crypto.createHmac('sha256', previousWebhookSecret).update(rawBodyBuffer).digest('hex');
      if (timingSafeHexCompare(signatureHeader, prevHex)) {
        return { valid: true, secretSlot: 'previous' };
      }
    }
  }

  throw new WebhookSignatureError('Razorpay webhook HMAC verification failed.');
}

class InMemoryBillingStore {
  constructor() {
    this.subscriptions = new Map();
    this.orders = new Map();
    this.inbox = new Map();
    this.transactions = new Map();
    this.refunds = new Map();
  }

  savePendingSubscription({ userId, planCode, razorpaySubscriptionId, status = 'created' }) {
    const rec = { userId, planCode, razorpaySubscriptionId, status, lastEventAt: 0 };
    this.subscriptions.set(razorpaySubscriptionId, rec);
    return { ...rec };
  }

  savePendingOrder({ userId, planCode, razorpayOrderId, amountPaise, currency, receipt }) {
    const rec = { userId, planCode, razorpayOrderId, amountPaise, currency, receipt, status: 'created' };
    this.orders.set(razorpayOrderId, rec);
    return { ...rec };
  }

  findOwnedSubscription(userId, razorpaySubscriptionId) {
    const rec = this.subscriptions.get(razorpaySubscriptionId);
    if (!rec || rec.userId !== userId) return null;
    return rec;
  }

  findOwnedOrder(userId, razorpayOrderId) {
    const rec = this.orders.get(razorpayOrderId);
    if (!rec || rec.userId !== userId) return null;
    return rec;
  }

  markCheckoutVerified({ razorpaySubscriptionId, razorpayPaymentId, status }) {
    const rec = this.subscriptions.get(razorpaySubscriptionId);
    rec.status = status;
    this.transactions.set(razorpayPaymentId, { userId: rec.userId, status: 'captured', razorpayPaymentId });
    return { ...rec };
  }

  markOrderPaid({ razorpayOrderId, razorpayPaymentId }) {
    const rec = this.orders.get(razorpayOrderId);
    rec.status = 'paid';
    this.transactions.set(razorpayPaymentId, { userId: rec.userId, status: 'captured', razorpayPaymentId });
    return { ...rec };
  }
}

async function handleRazorpayWebhook({
  rawBodyBuffer,
  signatureHeader,
  eventIdHeader,
  webhookSecret,
  previousWebhookSecret,
  rotationUntilIso,
  store,
  entitlementStore,
  nowMs = Date.now()
}) {
  const { secretSlot } = verifyWebhookRawSignature({
    rawBodyBuffer,
    signatureHeader,
    webhookSecret,
    previousWebhookSecret,
    rotationUntilIso,
    nowMs
  });

  const payload = JSON.parse(rawBodyBuffer.toString('utf8'));
  const eventId = eventIdHeader || payload.event_id || crypto.createHash('sha256').update(rawBodyBuffer).digest('hex');

  // PostgreSQL store uses a unique event inbox row to claim events across
  // multiple Render instances and to permit controlled retry of failed events.
  if (typeof store?.claimWebhookEvent === 'function') {
    const payloadSha256 = crypto.createHash('sha256').update(rawBodyBuffer).digest('hex');
    const eventTimestamp = Number(payload.created_at || 0);
    const claimed = await store.claimWebhookEvent({
      eventId,
      eventType: String(payload.event || 'unknown'),
      payloadSha256,
      secretSlot,
      occurredAt: eventTimestamp
    });
    if (!claimed) return { status: 'ignored_duplicate', eventId, secretSlot };

    try {
      const subEntity = payload?.payload?.subscription?.entity;
      const payEntity = payload?.payload?.payment?.entity;
      const eventMap = {
        'subscription.authenticated': 'authenticated',
        'subscription.activated': 'active',
        'subscription.charged': 'active',
        'subscription.pending': 'grace_period',
        'subscription.halted': 'halted',
        'subscription.cancelled': 'cancelled',
        'subscription.completed': 'completed'
      };

      if (subEntity?.id && eventMap[payload.event]) {
        const rec = await store.findSubscriptionByRazorpayId(subEntity.id);
        if (rec) {
          const nextState = eventMap[payload.event];
          const currentRank = SUBSCRIPTION_STATE_RANK[rec.status] || 0;
          const nextRank = SUBSCRIPTION_STATE_RANK[nextState] || 0;
          const allowsUpdate = eventTimestamp >= Number(rec.lastEventAt || 0) &&
            (nextRank >= currentRank || nextState === 'active');
          if (allowsUpdate) {
            const updated = await store.advanceSubscriptionFromWebhook({
              razorpaySubscriptionId: subEntity.id,
              nextState,
              eventTimestamp
            });
            if (updated && typeof entitlementStore?.setUserPlan === 'function') {
              await entitlementStore.setUserPlan(updated.userId, updated.planCode, updated.status);
            }
          }
        }
      }

      if (payEntity?.id) {
        const status = payload.event === 'payment.failed'
          ? 'failed'
          : (payload.event === 'payment.authorized' ? 'authorized' : 'captured');
        await store.recordWebhookPayment({
          payment: payEntity,
          razorpaySubscriptionId: subEntity?.id || null,
          status
        });
      }

      const refundEntity = payload?.payload?.refund?.entity;
      if (payload.event === 'refund.processed' && refundEntity?.id) {
        await store.recordWebhookRefund(refundEntity);
      }

      await store.markWebhookEvent(eventId, 'processed');
      return { status: 'processed', eventId, eventType: payload.event, secretSlot };
    } catch (err) {
      await store.markWebhookEvent(eventId, 'failed');
      throw err;
    }
  }

  if (store.inbox.has(eventId)) {
    return { status: 'ignored_duplicate', eventId, secretSlot };
  }

  const payloadSha = crypto.createHash('sha256').update(rawBodyBuffer).digest('hex');
  store.inbox.set(eventId, { eventId, eventType: payload.event, payloadSha, secretSlot, receivedAt: nowMs });

  const subEntity = payload?.payload?.subscription?.entity;
  const payEntity = payload?.payload?.payment?.entity;
  const eventTs = Number(payload.created_at || 0);

  if (subEntity?.id && store.subscriptions.has(subEntity.id)) {
    const rec = store.subscriptions.get(subEntity.id);
    const eventMap = {
      'subscription.authenticated': 'authenticated',
      'subscription.activated': 'active',
      'subscription.charged': 'active',
      'subscription.pending': 'grace_period',
      'subscription.halted': 'halted',
      'subscription.cancelled': 'cancelled',
      'subscription.completed': 'completed'
    };
    const nextState = eventMap[payload.event];
    if (nextState) {
      const currentRank = SUBSCRIPTION_STATE_RANK[rec.status] || 0;
      const nextRank = SUBSCRIPTION_STATE_RANK[nextState] || 0;
      const allowsUpdate = eventTs >= rec.lastEventAt && (nextRank >= currentRank || nextState === 'active');
      if (allowsUpdate) {
        rec.status = nextState;
        rec.lastEventAt = eventTs;
        if (typeof entitlementStore?.setUserPlan === 'function') {
          await entitlementStore.setUserPlan(rec.userId, rec.planCode, nextState);
        }
      }
    }
  }

  if (payload.event === 'payment.failed' && payEntity?.id) {
    store.transactions.set(payEntity.id, { status: 'failed', razorpayPaymentId: payEntity.id });
  } else if (payload.event === 'refund.processed' && payload?.payload?.refund?.entity?.id) {
    const ref = payload.payload.refund.entity;
    store.refunds.set(ref.id, { refundId: ref.id, paymentId: ref.payment_id, amountPaise: ref.amount, status: 'processed' });
  }

  return { status: 'processed', eventId, eventType: payload.event, secretSlot };
}

/**
 * Restricted internal/admin reconciliation runner. Ordinary users receive 403 Forbidden.
 */
async function runPaymentReconciliation({ actor, billingStore, gateway }) {
  if (!actor || (actor.role !== 'admin' && actor.role !== 'internal_worker')) {
    throw new ForbiddenError('Payment reconciliation is restricted to authorized administrators and internal workers.');
  }
  const reconciled = [];

  if (typeof billingStore?.listPendingOrders === 'function') {
    const pendingOrders = await billingStore.listPendingOrders({ limit: 100 });
    for (const order of pendingOrders) {
      if (!gateway?.fetchOrder || !gateway?.fetchOrderPayments) continue;
      const latestOrder = await gateway.fetchOrder(order.razorpayOrderId);
      if (latestOrder?.status !== 'paid') continue;
      const paymentList = await gateway.fetchOrderPayments(order.razorpayOrderId);
      const payment = (paymentList?.items || []).find(item =>
        item.status === 'captured' &&
        Number(item.amount) === Number(order.amountPaise) &&
        String(item.currency || '').toUpperCase() === String(order.currency || '').toUpperCase()
      );
      if (!payment) continue;
      await billingStore.markOrderPaid({
        userId: order.userId,
        razorpayOrderId: order.razorpayOrderId,
        razorpayPaymentId: payment.id,
        amountPaise: Number(payment.amount),
        currency: payment.currency,
        method: payment.method || null
      });
      reconciled.push({ kind: 'order', id: order.razorpayOrderId, paymentId: payment.id, status: 'paid' });
    }
    return { reconciledCount: reconciled.length, reconciled };
  }

  for (const order of billingStore.orders.values()) {
    if (order.status === 'created') {
      const latest = gateway.fetchOrder ? await gateway.fetchOrder(order.razorpayOrderId) : null;
      if (latest && latest.status === 'paid') {
        order.status = 'paid';
        reconciled.push({ kind: 'order', id: order.razorpayOrderId, status: 'paid' });
      }
    }
  }
  return { reconciledCount: reconciled.length, reconciled };
}

module.exports = {
  SUBSCRIPTION_STATE_RANK,
  verifyWebhookRawSignature,
  InMemoryBillingStore,
  handleRazorpayWebhook,
  runPaymentReconciliation
};
