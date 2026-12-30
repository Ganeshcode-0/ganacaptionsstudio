const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { PostgresBillingStore } = require('../../backend/src/billing/postgres-billing-store');
const { handleRazorpayWebhook, runPaymentReconciliation } = require('../../backend/src/billing/webhook-handler');

test('PostgresBillingStore persists checkout records and captured transactions using database transactions', async () => {
  const calls = [];
  const db = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.includes('INSERT INTO payment_orders')) {
        return { rows: [{
          id: 'order-row-1', user_id: 'user-1', razorpay_order_id: 'order_1',
          amount_paise: 24900, currency: 'INR', receipt: 'receipt_1', status: 'created'
        }] };
      }
      if (sql.includes('WHERE po.user_id = $1 AND po.razorpay_order_id = $2')) {
        return { rows: [{
          id: 'order-row-1', user_id: 'user-1', razorpay_order_id: 'order_1',
          amount_paise: 24900, currency: 'INR', receipt: 'receipt_1', status: 'created', plan_code: 'starter'
        }] };
      }
      return { rows: [] };
    },
    async withTransaction(fn) {
      const client = {
        async query(sql, params) {
          calls.push({ sql, params });
          if (sql.includes('SELECT po.id')) return { rows: [{
            id: 'order-row-1', user_id: 'user-1', razorpay_order_id: 'order_1',
            amount_paise: 24900, currency: 'INR', plan_code: 'starter'
          }] };
          return { rows: [] };
        }
      };
      return fn(client);
    }
  };

  const store = new PostgresBillingStore(db);
  const pending = await store.savePendingOrder({
    userId: 'user-1', planCode: 'starter', razorpayOrderId: 'order_1',
    amountPaise: 24900, currency: 'INR', receipt: 'receipt_1'
  });
  assert.equal(pending.status, 'created');
  assert.equal(pending.amountPaise, 24900);

  const owned = await store.findOwnedOrder('user-1', 'order_1');
  assert.equal(owned.planCode, 'starter');

  const paid = await store.markOrderPaid({
    userId: 'user-1', razorpayOrderId: 'order_1', razorpayPaymentId: 'pay_1',
    amountPaise: 24900, currency: 'INR', method: 'card'
  });
  assert.equal(paid.status, 'paid');
  assert.ok(calls.some(c => c.sql.includes('INSERT INTO payment_transactions')));
  assert.ok(calls.some(c => c.sql.includes('UPDATE payment_orders SET status')));
});

test('PostgreSQL webhook inbox atomically deduplicates and can retry a failed event', async () => {
  const queries = [];
  let inboxState = null;
  const db = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('INSERT INTO webhook_event_inbox')) {
        if (!inboxState || inboxState === 'failed') {
          inboxState = 'received';
          return { rows: [{ id: 'event-row-1' }] };
        }
        return { rows: [] };
      }
      if (sql.includes('UPDATE webhook_event_inbox')) inboxState = params[1];
      return { rows: [] };
    },
    async withTransaction(fn) { return fn(this); }
  };
  const store = new PostgresBillingStore(db);
  const claim = { eventId: 'evt_1', eventType: 'payment.captured', payloadSha256: 'a'.repeat(64), secretSlot: 'primary', occurredAt: 1700000000 };
  assert.equal(await store.claimWebhookEvent(claim), true);
  await store.markWebhookEvent('evt_1', 'processed');
  assert.equal(await store.claimWebhookEvent(claim), false);
  await store.markWebhookEvent('evt_1', 'failed');
  assert.equal(await store.claimWebhookEvent(claim), true);
  assert.ok(queries.some(q => q.sql.includes('ON CONFLICT (provider, event_id)')));
});

test('Persistent webhook handler advances state, records payment, acknowledges event, and rejects duplicate delivery', async () => {
  const body = Buffer.from(JSON.stringify({
    event: 'subscription.activated',
    created_at: 1700000100,
    payload: {
      subscription: { entity: { id: 'sub_1' } },
      payment: { entity: { id: 'pay_1', amount: 49900, currency: 'INR', method: 'card' } }
    }
  }));
  const signature = crypto.createHmac('sha256', 'webhook_secret').update(body).digest('hex');
  const state = { claimed: false, status: 'created', lastEventAt: 0, calls: [] };
  const store = {
    async claimWebhookEvent(input) {
      state.calls.push(['claim', input.eventId]);
      if (state.claimed) return false;
      state.claimed = true;
      return true;
    },
    async markWebhookEvent(id, status) { state.calls.push(['mark', id, status]); },
    async findSubscriptionByRazorpayId(id) {
      return { userId: 'user-1', planCode: 'agency', status: state.status, lastEventAt: state.lastEventAt };
    },
    async advanceSubscriptionFromWebhook({ nextState, eventTimestamp }) {
      state.status = nextState;
      state.lastEventAt = eventTimestamp;
      state.calls.push(['advance', nextState]);
      return { userId: 'user-1', planCode: 'agency', status: nextState };
    },
    async recordWebhookPayment(input) { state.calls.push(['payment', input.payment.id, input.status]); },
    async recordWebhookRefund() {}
  };
  const entitlementStore = { async setUserPlan(...args) { state.calls.push(['entitlement', ...args]); } };
  const input = {
    rawBodyBuffer: body, signatureHeader: signature, eventIdHeader: 'evt_1',
    webhookSecret: 'webhook_secret', store, entitlementStore
  };

  const first = await handleRazorpayWebhook(input);
  assert.equal(first.status, 'processed');
  assert.equal(state.status, 'active');
  assert.ok(state.calls.some(c => c[0] === 'payment' && c[1] === 'pay_1'));
  assert.ok(state.calls.some(c => c[0] === 'entitlement' && c[2] === 'agency'));
  assert.ok(state.calls.some(c => c[0] === 'mark' && c[2] === 'processed'));

  const duplicate = await handleRazorpayWebhook(input);
  assert.equal(duplicate.status, 'ignored_duplicate');
});


test('Admin reconciliation works with PostgreSQL billing repository and only marks a verified captured payment', async () => {
  const calls = [];
  const billingStore = {
    async listPendingOrders() {
      return [{ userId: 'user-1', razorpayOrderId: 'order_2', amountPaise: 24900, currency: 'INR', status: 'created' }];
    },
    async markOrderPaid(input) { calls.push(input); }
  };
  const gateway = {
    async fetchOrder(id) { assert.equal(id, 'order_2'); return { status: 'paid' }; },
    async fetchOrderPayments(id) {
      assert.equal(id, 'order_2');
      return { items: [
        { id: 'pay_wrong', status: 'captured', amount: 100, currency: 'INR' },
        { id: 'pay_right', status: 'captured', amount: 24900, currency: 'INR', method: 'card' }
      ] };
    }
  };
  const result = await runPaymentReconciliation({ actor: { role: 'admin' }, billingStore, gateway });
  assert.equal(result.reconciledCount, 1);
  assert.deepEqual(calls, [{
    userId: 'user-1', razorpayOrderId: 'order_2', razorpayPaymentId: 'pay_right',
    amountPaise: 24900, currency: 'INR', method: 'card'
  }]);
});


test('PostgreSQL refund webhook preserves partial-refund state and marks fully refunded only at the original payment total', async () => {
  let dbState = {
    payment: { id: 'tx-1', user_id: 'user-1', amount_paise: 1000, status: 'captured' },
    refunds: new Map()
  };

  const db = {
    async query() { throw new Error('All refund writes must use the transaction client.'); },
    async withTransaction(fn) {
      const draft = {
        payment: { ...dbState.payment },
        refunds: new Map(Array.from(dbState.refunds, ([id, value]) => [id, { ...value }]))
      };
      const client = {
        async query(sql, params) {
          if (sql.includes('SELECT id, user_id, amount_paise, status FROM payment_transactions')) {
            return { rows: draft.payment.razorpay_payment_id === params[0] || params[0] === 'pay-1'
              ? [{ ...draft.payment }]
              : [] };
          }
          if (sql.includes('INSERT INTO refund_records')) {
            const [transactionId, userId, refundId, amountPaise, reason] = params;
            const existing = draft.refunds.get(refundId);
            if (existing && (existing.transaction_id !== transactionId || existing.amount_paise !== amountPaise)) {
              return { rows: [] };
            }
            const record = existing || {
              id: `refund-row-${refundId}`,
              transaction_id: transactionId,
              user_id: userId,
              razorpay_refund_id: refundId,
              amount_paise: amountPaise,
              status: 'processed',
              reason
            };
            record.status = 'processed';
            draft.refunds.set(refundId, record);
            return { rows: [{
              id: record.id,
              user_id: record.user_id,
              razorpay_refund_id: record.razorpay_refund_id,
              amount_paise: record.amount_paise,
              status: record.status
            }] };
          }
          if (sql.includes('SELECT COALESCE(SUM(amount_paise), 0)::text')) {
            const total = Array.from(draft.refunds.values())
              .filter(item => item.transaction_id === params[0] && item.status === 'processed')
              .reduce((sum, item) => sum + BigInt(item.amount_paise), 0n);
            return { rows: [{ refunded_amount_paise: total.toString() }] };
          }
          if (sql.includes("UPDATE payment_transactions SET status = 'refunded'")) {
            draft.payment.status = 'refunded';
            return { rows: [] };
          }
          throw new Error('Unexpected SQL in refund test: ' + sql);
        }
      };
      const result = await fn(client);
      dbState = draft;
      return result;
    }
  };

  const store = new PostgresBillingStore(db);
  const first = await store.recordWebhookRefund({
    id: 'rfnd-1', payment_id: 'pay-1', amount: 300, notes: { reason: 'partial one' }
  });
  assert.equal(first.fullyRefunded, false);
  assert.equal(first.refundedAmountPaise, 300);
  assert.equal(dbState.payment.status, 'captured', 'a partial refund must not mark the whole payment refunded');
  assert.equal(dbState.refunds.size, 1);

  const duplicate = await store.recordWebhookRefund({
    id: 'rfnd-1', payment_id: 'pay-1', amount: 300, notes: { reason: 'retry' }
  });
  assert.equal(duplicate.fullyRefunded, false);
  assert.equal(duplicate.refundedAmountPaise, 300);
  assert.equal(dbState.refunds.size, 1, 'duplicate delivery must not double-count a refund');

  const final = await store.recordWebhookRefund({
    id: 'rfnd-2', payment_id: 'pay-1', amount: 700
  });
  assert.equal(final.fullyRefunded, true);
  assert.equal(final.refundedAmountPaise, 1000);
  assert.equal(dbState.payment.status, 'refunded');
  assert.equal(dbState.refunds.size, 2);
});

test('PostgreSQL refund webhook rejects refund ID reuse and cumulative over-refunding', async () => {
  let dbState = {
    payment: { id: 'tx-1', user_id: 'user-1', amount_paise: 1000, status: 'captured' },
    refunds: new Map([['rfnd-existing', {
      id: 'refund-row-existing',
      transaction_id: 'tx-1',
      user_id: 'user-1',
      razorpay_refund_id: 'rfnd-existing',
      amount_paise: 400,
      status: 'processed',
      reason: ''
    }]])
  };

  const db = {
    async query() { throw new Error('All refund writes must use the transaction client.'); },
    async withTransaction(fn) {
      const draft = {
        payment: { ...dbState.payment },
        refunds: new Map(Array.from(dbState.refunds, ([id, value]) => [id, { ...value }]))
      };
      const client = {
        async query(sql, params) {
          if (sql.includes('SELECT id, user_id, amount_paise, status FROM payment_transactions')) {
            return { rows: params[0] === 'pay-1' ? [{ ...draft.payment }] : [] };
          }
          if (sql.includes('INSERT INTO refund_records')) {
            const [transactionId, userId, refundId, amountPaise, reason] = params;
            const existing = draft.refunds.get(refundId);
            if (existing && (existing.transaction_id !== transactionId || existing.amount_paise !== amountPaise)) {
              return { rows: [] };
            }
            const record = existing || {
              id: `refund-row-${refundId}`,
              transaction_id: transactionId,
              user_id: userId,
              razorpay_refund_id: refundId,
              amount_paise: amountPaise,
              status: 'processed',
              reason
            };
            record.status = 'processed';
            draft.refunds.set(refundId, record);
            return { rows: [{
              id: record.id,
              user_id: record.user_id,
              razorpay_refund_id: record.razorpay_refund_id,
              amount_paise: record.amount_paise,
              status: record.status
            }] };
          }
          if (sql.includes('SELECT COALESCE(SUM(amount_paise), 0)::text')) {
            const total = Array.from(draft.refunds.values())
              .filter(item => item.transaction_id === params[0] && item.status === 'processed')
              .reduce((sum, item) => sum + BigInt(item.amount_paise), 0n);
            return { rows: [{ refunded_amount_paise: total.toString() }] };
          }
          if (sql.includes("UPDATE payment_transactions SET status = 'refunded'")) {
            draft.payment.status = 'refunded';
            return { rows: [] };
          }
          throw new Error('Unexpected SQL in refund test: ' + sql);
        }
      };
      const result = await fn(client);
      dbState = draft;
      return result;
    }
  };

  const store = new PostgresBillingStore(db);
  await assert.rejects(
    () => store.recordWebhookRefund({ id: 'rfnd-existing', payment_id: 'pay-1', amount: 500 }),
    /already linked to a different payment or amount/
  );
  assert.equal(dbState.refunds.get('rfnd-existing').amount_paise, 400);
  assert.equal(dbState.payment.status, 'captured');

  await assert.rejects(
    () => store.recordWebhookRefund({ id: 'rfnd-over', payment_id: 'pay-1', amount: 700 }),
    /exceed the original payment amount/
  );
  assert.equal(dbState.refunds.size, 1, 'over-refund transaction must roll back its refund row');
  assert.equal(dbState.payment.status, 'captured');
});
