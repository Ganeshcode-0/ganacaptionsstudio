'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { AdminService } = require('../../backend/src/admin/admin-service');
const { PostgresAdminStore } = require('../../backend/src/admin/postgres-admin-store');

test('in-memory admin overview normalizes the legacy pro alias to Pro Creator', () => {
  const admin = new AdminService({
    entitlementService: {
      store: {
        userPlans: new Map([
          ['u-free', { planCode: 'free' }],
          ['u-creator', { planCode: 'creator' }],
          ['u-pro-legacy', { planCode: 'pro' }],
          ['u-pro-creator', { planCode: 'pro_creator' }],
          ['u-studio', { planCode: 'studio' }]
        ])
      }
    }
  });

  const overview = admin.getOverview();
  assert.deepEqual(overview.planCounts, {
    free: 1,
    creator: 1,
    pro_creator: 2,
    studio: 1
  });
});

test('Postgres admin overview returns complete plan distribution including free users and legacy pro alias', async () => {
  const queries = [];
  const db = {
    async query(sql) {
      queries.push(sql);
      if (sql.includes('FROM profiles WHERE deleted_at IS NULL AND created_at')) return { rows: [{ total: 2 }] };
      if (sql.includes('FROM profiles WHERE deleted_at IS NULL')) return { rows: [{ total: 5 }] };
      if (sql.includes('FROM projects WHERE archived_at IS NULL')) return { rows: [{ total: 7 }] };
      if (sql.includes('FROM customer_subscriptions GROUP BY status')) return { rows: [{ status: 'active', count: 2 }, { status: 'cancelled', count: 1 }] };
      if (sql.includes('FROM payment_transactions WHERE status')) return { rows: [{ currency: 'INR', total: 12345 }] };
      if (sql.includes('FROM monthly_usage_counters')) return { rows: [{ ai_minutes_used: 10, rough_cut_minutes_used: 2, exports_count: 3, storage_bytes_used: 500 }] };
      if (sql.includes('FROM ai_jobs GROUP BY status')) return { rows: [{ status: 'completed', count: 4 }] };
      if (sql.includes("FROM platform_settings WHERE key = 'active_transcription_provider'")) return { rows: [{ value_json: 'groq' }] };
      if (sql.includes('COALESCE(sp.plan_code, \'free\') AS plan_code')) {
        return { rows: [
          { plan_code: 'free', count: 2 },
          { plan_code: 'creator', count: 1 },
          { plan_code: 'pro_creator', count: 1 },
          { plan_code: 'pro', count: 1 }
        ] };
      }
      throw new Error('Unexpected SQL in PostgresAdminStore.getOverview: ' + sql);
    }
  };

  const store = new PostgresAdminStore(db);
  const overview = await store.getOverview();

  assert.deepEqual(overview.planCounts, {
    free: 2,
    creator: 1,
    pro_creator: 2,
    studio: 0
  });
  assert.equal(overview.totals.registeredUsers, 5);
  assert.equal(overview.totals.totalProjects, 7);
  assert.equal(overview.activeTranscriptionProvider, 'groq');
  assert.ok(queries.some(sql => sql.includes('LEFT JOIN LATERAL') && sql.includes('subscription_plans')));
});

test('Admin Center shows the actual owner Drive readiness and never hard-codes Active', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const app = fs.readFileSync(path.resolve(__dirname, '../../backend/src/app.js'), 'utf8');
  const html = fs.readFileSync(path.resolve(__dirname, '../../admin.html'), 'utf8');
  assert.ok(app.includes('overview.centralGoogleDrive'));
  assert.ok(app.includes('driveStatus.durability?.durablePersistenceAvailable'));
  assert.ok(app.includes('await centralDriveService.getStorageQuota()'));
  assert.ok(app.includes('apiReachable: driveApiReachable'));
  assert.ok(app.includes('driveStatus.connected && driveApiReachable && driveDurable'));
  assert.ok(html.includes('id="overviewDriveBadge"'));
  assert.ok(html.includes("drive.ready ? 'Drive API verified · Durable'"));
  assert.equal(html.includes('Google Drive Primary Storage</span><span class="badge bg-emerald-500/15 text-emerald-300">Active'), false);
});
