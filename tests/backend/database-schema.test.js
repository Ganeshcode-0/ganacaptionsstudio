const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { InMemoryProjectRepository, PostgresProjectRepository } = require('../../backend/src/repositories/project-repository');
const { AuthenticationError, ForbiddenError, NotFoundError } = require('../../backend/src/errors/app-errors');

const EXPECTED_TABLES = [
  'profiles',
  'templates',
  'brand_kits',
  'projects',
  'media_assets',
  'captions',
  'project_versions',
  'ai_jobs',
  'export_jobs',
  'notifications',
  'subscription_plans',
  'customer_subscriptions',
  'payment_orders',
  'payment_transactions',
  'refund_records',
  'webhook_event_inbox',
  'usage_ledger',
  'monthly_usage_counters',
  'audit_logs'
];

test('SQL schema and RLS migrations define all 19 tables, RLS policies, service_role warning, and rollback', () => {
  const root = path.resolve(__dirname, '../..');
  const upSchema = fs.readFileSync(path.join(root, 'backend/database/migrations/001_initial_schema.sql'), 'utf8');
  const downSchema = fs.readFileSync(path.join(root, 'backend/database/migrations/001_initial_schema.down.sql'), 'utf8');
  const upRls = fs.readFileSync(path.join(root, 'backend/database/migrations/002_rls_policies.sql'), 'utf8');
  const downRls = fs.readFileSync(path.join(root, 'backend/database/migrations/002_rls_policies.down.sql'), 'utf8');
  const up003 = fs.readFileSync(path.join(root, 'backend/database/migrations/003_supabase_auth_and_storage.sql'), 'utf8');
  const down003 = fs.readFileSync(path.join(root, 'backend/database/migrations/003_supabase_auth_and_storage.down.sql'), 'utf8');
  const seedSql = fs.readFileSync(path.join(root, 'backend/database/seeds/001_default_plans_and_templates.sql'), 'utf8');

  for (const tbl of EXPECTED_TABLES) {
    assert.ok(upSchema.includes(`CREATE TABLE ${tbl} `), `Missing CREATE TABLE ${tbl}`);
    assert.ok(downSchema.includes(`DROP TABLE IF EXISTS ${tbl}`), `Missing DROP TABLE ${tbl}`);
    assert.ok(upRls.includes(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY;`), `Missing RLS enable for ${tbl}`);
    assert.ok(downRls.includes(`ALTER TABLE ${tbl} DISABLE ROW LEVEL SECURITY;`), `Missing RLS disable for ${tbl}`);
  }
  assert.ok(upRls.includes('service_role'));
  assert.ok(upRls.includes('profiles_insert_own'));
  assert.ok(upRls.includes('webhook_inbox_deny_client'));
  assert.ok(up003.includes('handle_new_auth_user'));
  assert.ok(down003.includes('DROP FUNCTION IF EXISTS public.handle_new_auth_user'));
  assert.ok(upSchema.includes('WHERE status IN (\'queued\', \'retry_wait\')'));
  const quotaRpc = fs.readFileSync(path.join(root, 'backend/database/migrations/005_atomic_usage_and_admin_rpcs.sql'), 'utf8');
  const advisoryLockIndex = quotaRpc.indexOf('pg_advisory_xact_lock(hashtextextended(v_idem_key, 0))');
  const idempotencyLookupIndex = quotaRpc.indexOf('SELECT * INTO v_existing FROM usage_ledger WHERE idempotency_key = v_idem_key');
  assert.ok(advisoryLockIndex >= 0, 'Quota RPC must serialize duplicate job/metric requests');
  assert.ok(idempotencyLookupIndex > advisoryLockIndex, 'Quota RPC must take the idempotency lock before checking the ledger');

  assert.ok(seedSql.includes('\'free\'') && seedSql.includes('\'creator\'') && seedSql.includes('\'pro\'') && seedSql.includes('FALSE'));
});

test('Render deployment health check gates release on full readiness rather than process liveness', () => {
  const root = path.resolve(__dirname, '../..');
  const renderConfig = fs.readFileSync(path.join(root, 'render.yaml'), 'utf8');
  assert.match(renderConfig, /healthCheckPath:\s*\/ready/);
  assert.match(renderConfig, /autoDeploy:\s*true/);
});

test('PostgreSQL transcript persistence uses the real captions table columns and scopes replacement by user', async () => {
  const calls = [];
  const userId = '11111111-1111-4111-8111-111111111111';
  const projectId = '22222222-2222-4222-8222-222222222222';
  const repo = new PostgresProjectRepository({
    async query(sql, params) {
      calls.push({ sql, params });
      if (/SELECT id, user_id, title, language/.test(sql)) {
        return { rows: [{
          id: projectId,
          user_id: userId,
          title: 'Test Project',
          language: 'te',
          editor_state_json: {}
        }] };
      }
      if (/INSERT INTO captions/.test(sql)) return { rows: [{ id: 'caption-1' }] };
      throw new Error('Unexpected SQL: ' + sql);
    }
  });

  const segments = [{
    start: 0.1,
    end: 1.2,
    text: 'నమస్కారం',
    textTenglish: 'namaskaram',
    textEnglish: 'hello',
    words: [{ text: 'నమస్కారం', start: 0.1, end: 1.2 }],
    timing_source: 'asr_word'
  }];
  await repo.saveTranscript(userId, projectId, segments);

  const insert = calls.find(x => /INSERT INTO captions/.test(x.sql));
  assert.ok(insert);
  for (const column of [
    'sort_order', 'start_sec', 'end_sec', 'text_original', 'text_telugu',
    'text_tenglish', 'text_english', 'words_json', 'timing_source', 'style_json'
  ]) assert.ok(insert.sql.includes(column), `Expected captions column ${column}`);
  assert.equal(insert.sql.includes('version_num'), false);
  assert.equal(insert.sql.includes('segments_json'), false);
  assert.deepEqual(insert.params, [projectId, userId, JSON.stringify(segments)]);
});

test('Repositories enforce user_id ownership across users even outside PostgreSQL RLS (preventing service_role IDOR)', async () => {
  const repo = new InMemoryProjectRepository();
  const userA = '11111111-1111-4111-8111-111111111111';
  const userB = '22222222-2222-4222-8222-222222222222';

  await assert.rejects(repo.listByUser(null), AuthenticationError);

  const projA = await repo.createProject(userA, { title: 'Telugu Reel A', language: 'te' });
  const assetA = await repo.registerMediaAsset(userA, {
    projectId: projA.id,
    r2ObjectKey: `users/${userA}/projects/${projA.id}/source_video/a.mp4`,
    mimeType: 'video/mp4',
    sizeBytes: 1024
  });

  // User B cannot list, read, update, register media under, or delete User A resources
  assert.equal((await repo.listByUser(userB)).length, 0);
  await assert.rejects(repo.getOwnedProject(userB, projA.id), ForbiddenError);
  await assert.rejects(repo.updateOwnedProject(userB, projA.id, { title: 'Hijack' }), ForbiddenError);
  await assert.rejects(repo.deleteOwnedProject(userB, projA.id), ForbiddenError);
  await assert.rejects(repo.getOwnedMediaAsset(userB, assetA.id), ForbiddenError);
  await assert.rejects(repo.getOwnedProject(userA, 'missing-id'), NotFoundError);

  // Verify SQL repository always binds actorUserId alongside projectId
  const executed = [];
  const pgRepo = new PostgresProjectRepository({
    async query(sql, params) {
      executed.push({ sql, params });
      return { rows: [{ id: projA.id, user_id: userA }] };
    }
  });
  await pgRepo.getOwnedProject(userA, projA.id);
  assert.ok(executed[0].sql.includes('WHERE id = $1 AND user_id = $2'));
  assert.deepEqual(executed[0].params, [projA.id, userA]);
});
