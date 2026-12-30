/**
 * Razorpay test-mode client & official HMAC-SHA256 checkout signature verifiers.
 * NEVER trusts client-supplied amounts, currencies, plan IDs, or subscription ownership.
 */

const crypto = require('crypto');
const { ForbiddenError, NotFoundError, ProviderError, ValidationError } = require('../errors/app-errors');

function timingSafeHexCompare(actualHex, expectedHex) {
  if (typeof actualHex !== 'string' || typeof expectedHex !== 'string') return false;
  if (!/^[0-9a-f]+$/i.test(actualHex) || !/^[0-9a-f]+$/i.test(expectedHex)) return false;
  const a = Buffer.from(actualHex.toLowerCase(), 'utf8');
  const b = Buffer.from(expectedHex.toLowerCase(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Subscription signature formula: HMAC-SHA256(razorpay_payment_id + "|" + db_subscription_id)
 */
function verifySubscriptionCheckoutSignature({ paymentId, dbSubscriptionId, signature, keySecret }) {
  if (!paymentId || !dbSubscriptionId || !signature || !keySecret) return false;
  const expected = crypto.createHmac('sha256', keySecret)
    .update(`${paymentId}|${dbSubscriptionId}`)
    .digest('hex');
  return timingSafeHexCompare(signature, expected);
}

/**
 * Order signature formula: HMAC-SHA256(db_order_id + "|" + razorpay_payment_id)
 */
function verifyOrderCheckoutSignature({ dbOrderId, paymentId, signature, keySecret }) {
  if (!dbOrderId || !paymentId || !signature || !keySecret) return false;
  const expected = crypto.createHmac('sha256', keySecret)
    .update(`${dbOrderId}|${paymentId}`)
    .digest('hex');
  return timingSafeHexCompare(signature, expected);
}

class RazorpayGatewayClient {
  constructor(options = {}) {
    this.mode = options.mode || 'test';
    this.allowLive = Boolean(options.allowLive);
    this.keyId = options.keyId || '';
    this.keySecret = options.keySecret || '';
    this.baseUrl = options.baseUrl || 'https://api.razorpay.com/v1';
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
  }

  assertModeAndKeys() {
    if (this.mode === 'live' && !this.allowLive) {
      throw new ForbiddenError('Live Razorpay payments are blocked pending explicit owner authorization.');
    }
    if (!this.keyId || !this.keySecret) {
      throw new ValidationError('Razorpay API credentials are not configured.');
    }
    if (this.mode === 'test' && this.keyId.startsWith('rzp_live_')) {
      throw new ForbiddenError('Refusing to load rzp_live_ key while RAZORPAY_MODE=test.');
    }
  }

  async request(path, { method = 'GET', body } = {}) {
    this.assertModeAndKeys();
    const auth = Buffer.from(`${this.keyId}:${this.keySecret}`, 'utf8').toString('base64');
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json'
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) {
      throw new ProviderError(data?.error?.description || `Razorpay error HTTP ${res.status}`, {
        statusCode: res.status >= 500 ? 502 : 400,
        provider: 'razorpay',
        upstreamStatus: res.status
      });
    }
    return data;
  }

  async createOrder({ amountPaise, currency = 'INR', receipt, notes = {} }) {
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new ValidationError('amountPaise must be a positive integer.');
    }
    return this.request('/orders', {
      method: 'POST',
      body: { amount: amountPaise, currency, receipt, notes }
    });
  }

  async createSubscription({ razorpayPlanId, totalCount = 12, notes = {} }) {
    if (!razorpayPlanId) throw new ValidationError('razorpayPlanId is required.');
    return this.request('/subscriptions', {
      method: 'POST',
      body: { plan_id: razorpayPlanId, total_count: totalCount, customer_notify: 1, notes }
    });
  }

  async fetchPayment(paymentId) {
    return this.request(`/payments/${encodeURIComponent(paymentId)}`, { method: 'GET' });
  }

  async fetchOrder(orderId) {
    return this.request(`/orders/${encodeURIComponent(orderId)}`, { method: 'GET' });
  }

  async fetchOrderPayments(orderId) {
    return this.request(`/orders/${encodeURIComponent(orderId)}/payments`, { method: 'GET' });
  }

  async fetchSubscription(subscriptionId) {
    return this.request(`/subscriptions/${encodeURIComponent(subscriptionId)}`, { method: 'GET' });
  }

  async cancelSubscription(subscriptionId, { cancelAtCycleEnd = true } = {}) {
    return this.request(`/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, {
      method: 'POST',
      body: { cancel_at_cycle_end: cancelAtCycleEnd ? 1 : 0 }
    });
  }

  async createRefund({ paymentId, amountPaise, notes = {} }) {
    return this.request(`/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: 'POST',
      body: { ...(amountPaise ? { amount: amountPaise } : {}), notes }
    });
  }
}

class BillingService {
  constructor({ gateway, billingRepo, store, entitlementService, planCatalog } = {}) {
    this.gateway = gateway;
    this.billingRepo = billingRepo || store;
    this.entitlementService = entitlementService || null;
    this.planCatalog = planCatalog;
  }

  assertGatewayReady() {
    if (!this.gateway || typeof this.gateway.assertModeAndKeys !== 'function') {
      throw new ValidationError('Payment gateway is not configured.');
    }
    this.gateway.assertModeAndKeys();
  }

  async createCheckout(actorUserId, { planCode, mode }) {
    this.assertGatewayReady();
    if (!this.billingRepo) {
      throw new ValidationError('Billing repository is not configured.');
    }
    const plan = this.planCatalog?.getPlan?.(planCode);
    if (!plan || plan.isActive !== true || !Number.isInteger(plan.amountPaise) || plan.amountPaise <= 0) {
      throw new ValidationError(`Plan "${planCode}" is not currently purchasable.`);
    }
    if (mode === 'subscription') {
      if (!plan.razorpayPlanId) {
        throw new ValidationError(`Subscription checkout for plan "${plan.planCode}" is not configured (missing Razorpay plan ID).`);
      }
      const sub = await this.gateway.createSubscription({
        razorpayPlanId: plan.razorpayPlanId,
        notes: { userId: actorUserId, planCode: plan.planCode }
      });
      return this.billingRepo.savePendingSubscription({
        userId: actorUserId,
        planCode: plan.planCode,
        razorpaySubscriptionId: sub.id,
        status: 'created'
      });
    }
    const receipt = `gana_${actorUserId.slice(0, 8)}_${Date.now()}`;
    const order = await this.gateway.createOrder({
      amountPaise: plan.amountPaise,
      currency: plan.currency,
      receipt,
      notes: { userId: actorUserId, planCode: plan.planCode }
    });
    return this.billingRepo.savePendingOrder({
      userId: actorUserId,
      planCode: plan.planCode,
      razorpayOrderId: order.id,
      amountPaise: plan.amountPaise,
      currency: plan.currency,
      receipt
    });
  }

  async verifyCheckoutPayment(actorUserId, payload) {
    this.assertGatewayReady();
    if (!this.billingRepo) {
      throw new ValidationError('Billing repository is not configured.');
    }
    if (payload.razorpaySubscriptionId) {
      const dbSub = await this.billingRepo.findOwnedSubscription(actorUserId, payload.razorpaySubscriptionId);
      if (!dbSub) throw new NotFoundError('Subscription checkout record not found.');
      const valid = verifySubscriptionCheckoutSignature({
        paymentId: payload.razorpayPaymentId,
        dbSubscriptionId: dbSub.razorpaySubscriptionId,
        signature: payload.razorpaySignature,
        keySecret: this.gateway.keySecret
      });
      if (!valid) throw new ForbiddenError('Invalid subscription payment signature.');

      const gatewayPayment = await this.gateway.fetchPayment(payload.razorpayPaymentId);
      if (gatewayPayment.status !== 'captured' && gatewayPayment.status !== 'authorized') {
        throw new ForbiddenError(`Payment status "${gatewayPayment.status}" is not authorized.`);
      }
      // Checkout auth moves subscription only to authenticated/active according to actual payment capture
      const nextState = gatewayPayment.status === 'captured' ? 'active' : 'authenticated';
      const verified = await this.billingRepo.markCheckoutVerified({
        userId: actorUserId,
        razorpaySubscriptionId: dbSub.razorpaySubscriptionId,
        razorpayPaymentId: payload.razorpayPaymentId,
        status: nextState,
        amountPaise: gatewayPayment.amount,
        currency: gatewayPayment.currency,
        method: gatewayPayment.method || null
      });
      if (typeof this.entitlementService?.store?.setUserPlan === 'function') {
        await this.entitlementService.store.setUserPlan(actorUserId, dbSub.planCode, nextState);
      }
      return verified;
    }

    const dbOrder = await this.billingRepo.findOwnedOrder(actorUserId, payload.razorpayOrderId);
    if (!dbOrder) throw new NotFoundError('Order record not found.');
    const valid = verifyOrderCheckoutSignature({
      dbOrderId: dbOrder.razorpayOrderId,
      paymentId: payload.razorpayPaymentId,
      signature: payload.razorpaySignature,
      keySecret: this.gateway.keySecret
    });
    if (!valid) throw new ForbiddenError('Invalid order payment signature.');

    const gatewayPayment = await this.gateway.fetchPayment(payload.razorpayPaymentId);
    if (gatewayPayment.amount !== dbOrder.amountPaise || gatewayPayment.currency !== dbOrder.currency) {
      throw new ForbiddenError('Payment amount or currency mismatch against server order record.');
    }
    if (gatewayPayment.status !== 'captured') {
      throw new ForbiddenError(`Order payment status "${gatewayPayment.status}" is not captured.`);
    }
    const paid = await this.billingRepo.markOrderPaid({
      userId: actorUserId,
      razorpayOrderId: dbOrder.razorpayOrderId,
      razorpayPaymentId: payload.razorpayPaymentId,
      amountPaise: gatewayPayment.amount,
      currency: gatewayPayment.currency,
      method: gatewayPayment.method || null
    });
    if (typeof this.entitlementService?.store?.setUserPlan === 'function') {
      await this.entitlementService.store.setUserPlan(actorUserId, dbOrder.planCode, 'active');
    }
    return paid;
  }
}

module.exports = {
  timingSafeHexCompare,
  verifySubscriptionCheckoutSignature,
  verifyOrderCheckoutSignature,
  RazorpayGatewayClient,
  BillingService
};
