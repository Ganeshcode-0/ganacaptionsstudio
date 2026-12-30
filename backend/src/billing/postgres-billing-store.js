
'use strict';

/**
 * Durable PostgreSQL persistence for Razorpay checkout and webhook records.
 * Uses the billing tables already created by backend/database/migrations/001_initial_schema.sql.
 */
const { ValidationError } = require('../errors/app-errors');

class PostgresBillingStore {
  constructor(db) {
    if (!db || typeof db.query !== 'function' || typeof db.withTransaction !== 'function') {
      throw new Error('PostgresBillingStore requires query() and withTransaction().');
    }
    this.db = db;
  }

  async savePendingSubscription({ userId, planCode, razorpaySubscriptionId, status = 'created' }) {
    const r = await this.db.query(
      'INSERT INTO customer_subscriptions (user_id, plan_id, razorpay_subscription_id, status) ' +
      'SELECT $1, id, $3, $4 FROM subscription_plans WHERE plan_code = $2 ' +
      'RETURNING id, user_id, razorpay_subscription_id, status, created_at',
      [userId, planCode, razorpaySubscriptionId, status]
    );
    if (!r.rows.length) throw new ValidationError('Unknown subscription plan "' + planCode + '".');
    const row = r.rows[0];
    return { id: row.id, userId: row.user_id, planCode, razorpaySubscriptionId: row.razorpay_subscription_id, status: row.status, createdAt: row.created_at };
  }

  async savePendingOrder({ userId, planCode, razorpayOrderId, amountPaise, currency = 'INR', receipt }) {
    const r = await this.db.query(
      'INSERT INTO payment_orders (user_id, plan_id, razorpay_order_id, amount_paise, currency, receipt, status) ' +
      'SELECT $1, id, $3, $4, $5, $6, \'created\' FROM subscription_plans WHERE plan_code = $2 ' +
      'RETURNING id, user_id, razorpay_order_id, amount_paise, currency, receipt, status, created_at',
      [userId, planCode, razorpayOrderId, amountPaise, currency, receipt]
    );
    if (!r.rows.length) throw new ValidationError('Unknown payment plan "' + planCode + '".');
    const row = r.rows[0];
    return { id: row.id, userId: row.user_id, planCode, razorpayOrderId: row.razorpay_order_id, amountPaise: Number(row.amount_paise), currency: row.currency, receipt: row.receipt, status: row.status, createdAt: row.created_at };
  }

  mapSubscription(row) {
    if (!row) return null;
    return { id: row.id, userId: row.user_id, planCode: row.plan_code, razorpaySubscriptionId: row.razorpay_subscription_id, status: row.status, lastEventAt: Number(row.last_event_at || 0), amountPaise: Number(row.amount_paise || 0), currency: row.currency || 'INR' };
  }

  async findOwnedSubscription(userId, razorpaySubscriptionId) {
    const r = await this.db.query(
      'SELECT cs.id, cs.user_id, cs.razorpay_subscription_id, cs.status, cs.last_event_at, sp.plan_code, sp.amount_paise, sp.currency ' +
      'FROM customer_subscriptions cs JOIN subscription_plans sp ON sp.id = cs.plan_id ' +
      'WHERE cs.user_id = $1 AND cs.razorpay_subscription_id = $2 LIMIT 1',
      [userId, razorpaySubscriptionId]
    );
    return this.mapSubscription(r.rows[0]);
  }

  async findSubscriptionByRazorpayId(razorpaySubscriptionId) {
    const r = await this.db.query(
      'SELECT cs.id, cs.user_id, cs.razorpay_subscription_id, cs.status, cs.last_event_at, sp.plan_code, sp.amount_paise, sp.currency ' +
      'FROM customer_subscriptions cs JOIN subscription_plans sp ON sp.id = cs.plan_id ' +
      'WHERE cs.razorpay_subscription_id = $1 LIMIT 1',
      [razorpaySubscriptionId]
    );
    return this.mapSubscription(r.rows[0]);
  }

  async findOwnedOrder(userId, razorpayOrderId) {
    const r = await this.db.query(
      'SELECT po.id, po.user_id, po.razorpay_order_id, po.amount_paise, po.currency, po.receipt, po.status, sp.plan_code ' +
      'FROM payment_orders po JOIN subscription_plans sp ON sp.id = po.plan_id ' +
      'WHERE po.user_id = $1 AND po.razorpay_order_id = $2 LIMIT 1',
      [userId, razorpayOrderId]
    );
    const row = r.rows[0];
    if (!row) return null;
    return { id: row.id, userId: row.user_id, planCode: row.plan_code, razorpayOrderId: row.razorpay_order_id, amountPaise: Number(row.amount_paise), currency: row.currency, receipt: row.receipt, status: row.status };
  }

  async markCheckoutVerified({ userId, razorpaySubscriptionId, razorpayPaymentId, status, amountPaise, currency = 'INR', method = null }) {
    return this.db.withTransaction(async client => {
      const r = await client.query(
        'SELECT cs.id, cs.user_id, sp.plan_code, sp.amount_paise, sp.currency ' +
        'FROM customer_subscriptions cs JOIN subscription_plans sp ON sp.id = cs.plan_id ' +
        'WHERE cs.user_id = $1 AND cs.razorpay_subscription_id = $2 FOR UPDATE',
        [userId, razorpaySubscriptionId]
      );
      const sub = r.rows[0];
      if (!sub) return null;
      await client.query('UPDATE customer_subscriptions SET status = $3, updated_at = NOW() WHERE id = $1 AND user_id = $2', [sub.id, userId, status]);
      const amount = Number(amountPaise || sub.amount_paise);
      if (razorpayPaymentId && Number.isInteger(amount) && amount > 0) {
        await client.query(
          'INSERT INTO payment_transactions (user_id, subscription_id, razorpay_payment_id, amount_paise, currency, method, status, captured_at) ' +
          'VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $7 = \'captured\' THEN NOW() ELSE NULL END) ' +
          'ON CONFLICT (razorpay_payment_id) DO UPDATE SET status = EXCLUDED.status, method = COALESCE(EXCLUDED.method, payment_transactions.method), captured_at = COALESCE(EXCLUDED.captured_at, payment_transactions.captured_at)',
          [userId, sub.id, razorpayPaymentId, amount, currency || sub.currency || 'INR', method, status === 'active' ? 'captured' : 'authorized']
        );
      }
      return { id: sub.id, userId, planCode: sub.plan_code, razorpaySubscriptionId, status };
    });
  }

  async markOrderPaid({ userId, razorpayOrderId, razorpayPaymentId, amountPaise, currency, method = null }) {
    return this.db.withTransaction(async client => {
      const r = await client.query(
        'SELECT po.id, po.user_id, po.razorpay_order_id, po.amount_paise, po.currency, sp.plan_code ' +
        'FROM payment_orders po JOIN subscription_plans sp ON sp.id = po.plan_id ' +
        'WHERE po.user_id = $1 AND po.razorpay_order_id = $2 FOR UPDATE',
        [userId, razorpayOrderId]
      );
      const order = r.rows[0];
      if (!order) return null;
      const amount = Number(amountPaise === undefined ? order.amount_paise : amountPaise);
      const paymentCurrency = currency || order.currency || 'INR';
      if (amount !== Number(order.amount_paise) || paymentCurrency !== order.currency) throw new ValidationError('Payment amount or currency does not match the stored order.');
      await client.query('UPDATE payment_orders SET status = \'paid\', updated_at = NOW() WHERE id = $1 AND user_id = $2', [order.id, userId]);
      if (razorpayPaymentId) {
        await client.query(
          'INSERT INTO payment_transactions (user_id, order_id, razorpay_payment_id, amount_paise, currency, method, status, captured_at) ' +
          'VALUES ($1, $2, $3, $4, $5, $6, \'captured\', NOW()) ' +
          'ON CONFLICT (razorpay_payment_id) DO UPDATE SET status = \'captured\', method = COALESCE(EXCLUDED.method, payment_transactions.method), captured_at = COALESCE(payment_transactions.captured_at, NOW())',
          [userId, order.id, razorpayPaymentId, amount, paymentCurrency, method]
        );
      }
      return { id: order.id, userId, planCode: order.plan_code, razorpayOrderId, amountPaise: amount, currency: paymentCurrency, status: 'paid' };
    });
  }

  async claimWebhookEvent({ eventId, eventType, payloadSha256, secretSlot, occurredAt }) {
    const r = await this.db.query(
      'INSERT INTO webhook_event_inbox (provider, event_id, event_type, payload_sha256, secret_slot, occurred_at, processing_status) ' +
      'VALUES (\'razorpay\', $1, $2, $3, $4, to_timestamp($5), \'received\') ' +
      'ON CONFLICT (provider, event_id) DO UPDATE SET event_type = EXCLUDED.event_type, payload_sha256 = EXCLUDED.payload_sha256, secret_slot = EXCLUDED.secret_slot, occurred_at = EXCLUDED.occurred_at, processing_status = \'received\', received_at = NOW(), processed_at = NULL ' +
      'WHERE webhook_event_inbox.processing_status = \'failed\' ' +
      'OR (webhook_event_inbox.processing_status = \'received\' AND webhook_event_inbox.received_at < NOW() - INTERVAL \'5 minutes\') RETURNING id',
      [eventId, eventType, payloadSha256, secretSlot, occurredAt]
    );
    return r.rows.length > 0;
  }

  async markWebhookEvent(eventId, status) {
    if (!['processed', 'failed'].includes(status)) throw new ValidationError('Invalid webhook event status.');
    await this.db.query(
      'UPDATE webhook_event_inbox SET processing_status = $2, processed_at = CASE WHEN $2 = \'processed\' THEN NOW() ELSE NULL END WHERE provider = \'razorpay\' AND event_id = $1',
      [eventId, status]
    );
  }

  async advanceSubscriptionFromWebhook({ razorpaySubscriptionId, nextState, eventTimestamp }) {
    const r = await this.db.query(
      'UPDATE customer_subscriptions SET status = $2, last_event_at = $3, updated_at = NOW() ' +
      'WHERE razorpay_subscription_id = $1 AND last_event_at <= $3 RETURNING user_id, plan_id, status',
      [razorpaySubscriptionId, nextState, eventTimestamp]
    );
    if (!r.rows.length) return null;
    const row = r.rows[0];
    const plan = await this.db.query('SELECT plan_code FROM subscription_plans WHERE id = $1', [row.plan_id]);
    return { userId: row.user_id, planCode: plan.rows[0]?.plan_code || 'free', status: row.status };
  }

  async recordWebhookPayment({ payment, razorpaySubscriptionId = null, status = 'captured' }) {
    const amount = Number(payment?.amount);
    if (!payment?.id || !Number.isInteger(amount) || amount <= 0) return null;
    return this.db.withTransaction(async client => {
      const parent = await client.query(
        'SELECT cs.user_id, cs.id AS subscription_id, NULL::uuid AS order_id, sp.plan_code, sp.amount_paise, sp.currency ' +
        'FROM customer_subscriptions cs JOIN subscription_plans sp ON sp.id = cs.plan_id WHERE cs.razorpay_subscription_id = $1 ' +
        'UNION ALL SELECT po.user_id, NULL::uuid AS subscription_id, po.id AS order_id, sp.plan_code, po.amount_paise, po.currency ' +
        'FROM payment_orders po JOIN subscription_plans sp ON sp.id = po.plan_id WHERE po.razorpay_order_id = $2 LIMIT 1',
        [razorpaySubscriptionId, payment.order_id || null]
      );
      const linked = parent.rows[0];
      if (!linked) return null;
      if (linked.order_id && (amount !== Number(linked.amount_paise) || String(payment.currency || '').toUpperCase() !== String(linked.currency || '').toUpperCase())) {
        throw new ValidationError('Webhook payment amount or currency does not match the stored order.');
      }
      const saved = await client.query(
        'INSERT INTO payment_transactions (user_id, subscription_id, order_id, razorpay_payment_id, amount_paise, currency, method, status, captured_at) ' +
        'VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $8 = \'captured\' THEN NOW() ELSE NULL END) ' +
        'ON CONFLICT (razorpay_payment_id) DO UPDATE SET status = EXCLUDED.status, method = COALESCE(EXCLUDED.method, payment_transactions.method), captured_at = COALESCE(EXCLUDED.captured_at, payment_transactions.captured_at) ' +
        'RETURNING id, user_id, order_id, subscription_id, razorpay_payment_id, status',
        [linked.user_id, linked.subscription_id, linked.order_id, payment.id, amount, String(payment.currency || linked.currency || 'INR').toUpperCase(), payment.method || null, status]
      );
      if (linked.order_id && status === 'captured') {
        await client.query('UPDATE payment_orders SET status = \'paid\', updated_at = NOW() WHERE id = $1', [linked.order_id]);
      } else if (linked.order_id && status === 'failed') {
        await client.query('UPDATE payment_orders SET status = \'failed\', updated_at = NOW() WHERE id = $1 AND status IN (\'created\', \'attempted\')', [linked.order_id]);
      }
      return { ...saved.rows[0], planCode: linked.plan_code };
    });
  }

  async recordWebhookRefund(refund) {
    const amount = Number(refund?.amount);
    if (!refund?.id || !refund.payment_id || !Number.isSafeInteger(amount) || amount <= 0) return null;
    return this.db.withTransaction(async client => {
      // Lock the payment so concurrent refund events cannot both calculate their
      // cumulative total from the same stale snapshot.
      const p = await client.query(
        'SELECT id, user_id, amount_paise, status FROM payment_transactions WHERE razorpay_payment_id = $1 FOR UPDATE',
        [refund.payment_id]
      );
      if (!p.rows.length) return null;
      const tx = p.rows[0];
      const paymentAmountPaise = BigInt(String(tx.amount_paise));
      const r = await client.query(
        'INSERT INTO refund_records (transaction_id, user_id, razorpay_refund_id, amount_paise, status, reason) ' +
        'VALUES ($1, $2, $3, $4, \'processed\', $5) ' +
        'ON CONFLICT (razorpay_refund_id) DO UPDATE SET status = \'processed\' ' +
        'WHERE refund_records.transaction_id = EXCLUDED.transaction_id ' +
        'AND refund_records.amount_paise = EXCLUDED.amount_paise ' +
        'RETURNING id, user_id, razorpay_refund_id, amount_paise, status',
        [tx.id, tx.user_id, refund.id, amount, String(refund.notes?.reason || '')]
      );
      if (!r.rows.length) {
        throw new ValidationError('Razorpay refund ID is already linked to a different payment or amount.');
      }

      // Razorpay can issue multiple partial refunds for one payment. Only mark
      // the payment fully refunded once the sum of processed refunds reaches
      // the original captured amount. SUM is returned as text to preserve
      // integer precision across PostgreSQL numeric aggregation.
      const totals = await client.query(
        'SELECT COALESCE(SUM(amount_paise), 0)::text AS refunded_amount_paise ' +
        'FROM refund_records WHERE transaction_id = $1 AND status = \'processed\'',
        [tx.id]
      );
      const refundedAmountPaise = BigInt(String(totals.rows[0]?.refunded_amount_paise || '0'));
      if (refundedAmountPaise > paymentAmountPaise) {
        throw new ValidationError('Processed refunds exceed the original payment amount.');
      }

      const fullyRefunded = refundedAmountPaise === paymentAmountPaise;
      if (fullyRefunded) {
        await client.query(
          'UPDATE payment_transactions SET status = \'refunded\' WHERE id = $1',
          [tx.id]
        );
      }

      return {
        ...r.rows[0],
        refundedAmountPaise: Number(refundedAmountPaise),
        fullyRefunded
      };
    });
  }

  async listPendingOrders({ limit = 100 } = {}) {
    const r = await this.db.query(
      'SELECT po.user_id, po.razorpay_order_id, po.amount_paise, po.currency, po.status FROM payment_orders po ' +
      'WHERE po.status IN (\'created\', \'attempted\') ORDER BY po.created_at ASC LIMIT $1',
      [Math.max(1, Math.min(Number(limit) || 100, 500))]
    );
    return r.rows.map(row => ({ userId: row.user_id, razorpayOrderId: row.razorpay_order_id, amountPaise: Number(row.amount_paise), currency: row.currency, status: row.status }));
  }

  async markReconciledOrderPaid({ razorpayOrderId }) {
    await this.db.query('UPDATE payment_orders SET status = \'paid\', updated_at = NOW() WHERE razorpay_order_id = $1 AND status IN (\'created\', \'attempted\')', [razorpayOrderId]);
  }
}

module.exports = { PostgresBillingStore };
