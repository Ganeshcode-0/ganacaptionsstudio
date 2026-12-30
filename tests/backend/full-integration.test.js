const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { PostgresAdminStore } = require('../../backend/src/admin/postgres-admin-store');
const { AdminService } = require('../../backend/src/admin/admin-service');
const { PostgresEntitlementStore } = require('../../backend/src/billing/postgres-entitlement-store');
const { QuotaExceededError } = require('../../backend/src/errors/app-errors');
const {
  MANIFEST_VERSION,
  buildFullManifest,
  applyManifestToProject,
  StudioDriveSyncController
} = require('../../js/studio-drive-sync');
const GanaFiveTemplates = require('../../js/five-templates');

const REPO_ROOT = path.resolve(__dirname, '../..');

test('Migration 005 defines atomic quota RPCs and clean rollback', () => {
  const up = fs.readFileSync(path.join(REPO_ROOT, 'backend/database/migrations/005_atomic_usage_and_admin_rpcs.sql'), 'utf8');
  const down = fs.readFileSync(path.join(REPO_ROOT, 'backend/database/migrations/005_atomic_usage_and_admin_rpcs.down.sql'), 'utf8');

  assert.match(up, /CREATE OR REPLACE FUNCTION public\.consume_usage_quota/);
  assert.match(up, /CREATE OR REPLACE FUNCTION public\.refund_usage_quota/);
  assert.match(up, /FOR UPDATE/);
  assert.match(up, /rough_cut_minutes_used/);
  assert.match(down, /DROP FUNCTION IF EXISTS public\.consume_usage_quota/);
  assert.match(down, /DROP FUNCTION IF EXISTS public\.refund_usage_quota/);
});

test('PostgresAdminStore queries real SQL tables and AdminService delegates cleanly', async () => {
  const executed = [];
  const mockDb = {
    async query(sql, params) {
      executed.push({ sql, params });
      if (sql.includes('FROM profiles WHERE deleted_at IS NULL') && sql.includes('COUNT(*)')) {
        return { rows: [{ total: 42 }] };
      }
      if (sql.includes('FROM projects WHERE archived_at IS NULL')) {
        return { rows: [{ total: 19 }] };
      }
      if (sql.includes('FROM customer_subscriptions GROUP BY status')) {
        return { rows: [{ status: 'active', count: 5 }, { status: 'cancelled', count: 1 }] };
      }
      if (sql.includes('FROM payment_transactions')) {
        return { rows: [{ currency: 'INR', total: '49900' }, { currency: 'USD', total: '1200' }] };
      }
      if (sql.includes('FROM monthly_usage_counters')) {
        return { rows: [{ ai_minutes_used: '120', rough_cut_minutes_used: '45', exports_count: '12', storage_bytes_used: '2048' }] };
      }
      if (sql.includes('FROM ai_jobs GROUP BY status')) {
        return { rows: [{ status: 'completed', count: 30 }, { status: 'failed', count: 2 }] };
      }
      if (sql.includes('FROM platform_settings')) {
        return { rows: [{ value_json: 'groq' }] };
      }
      if (sql.includes('INSERT INTO admin_knowledge_docs')) {
        return { rows: [{ id: 'kb-pg-1', slug: 's', title: params[1], category: params[2], content_md: params[3], tags_json: [], created_at: '2026-12-19', updated_at: '2026-12-19' }] };
      }
      if (sql.includes('INSERT INTO audit_logs')) {
        return { rows: [{ id: 'aud-1', actor_user_id: params[0], actor_role: params[1], action: params[2], target_type: params[3], target_id: params[4], metadata: {}, created_at: '2026-12-19' }] };
      }
      return { rows: [] };
    }
  };

  const store = new PostgresAdminStore(mockDb);
  const service = new AdminService({ store });

  const overview = await service.getOverview();
  assert.equal(overview.source, 'postgres');
  assert.equal(overview.totals.registeredUsers, 42);
  assert.equal(overview.totals.totalProjects, 19);
  assert.equal(overview.totals.activeSubscriptions, 5);
  assert.equal(overview.totals.aiMinutesUsed, 120);
  assert.equal(overview.totals.roughCutMinutesUsed, 45);
  assert.equal(overview.revenue.inrPaise, 49900);
  assert.equal(overview.revenue.usdCents, 1200);
  assert.equal(overview.activeTranscriptionProvider, 'elevenlabs');
  assert.equal(overview.runtimeRoutingProvider, 'elevenlabs');
  assert.equal(overview.storedProviderSetting, 'groq'); // Legacy DB setting is visible for diagnosis, but never treated as runtime routing.

  const policyService = new AdminService({
    store: {
      async listKnowledgeDocs() {
        return [{
          id: 'kb-provider-routing',
          slug: 'transcription-provider-preservation',
          title: 'Transcription Provider Policy',
          tags: ['groq', 'providers'],
          contentMd: 'Old metadata says Groq is active.'
        }];
      }
    }
  });
  const policyDocs = await policyService.listKnowledgeDocs();
  assert.match(policyDocs[0].contentMd, /ElevenLabs Scribe v1/);
  assert.doesNotMatch(policyDocs[0].contentMd, /Active default provider is preserved as Groq/);
  assert.deepEqual(policyDocs[0].tags, ['transcription', 'elevenlabs', 'providers']);

  const doc = await service.createKnowledgeDoc({ id: 'u-owner', role: 'owner_admin' }, { title: 'PG Test', contentMd: 'Persisted' });
  assert.equal(doc.id, 'kb-pg-1');
  assert.ok(executed.some(q => q.sql.includes('INSERT INTO audit_logs')));
});

test('PostgresEntitlementStore invokes atomic consume/refund RPCs and enforces quota exceeded', async () => {
  let mode = 'ok';
  const mockDb = {
    async query(sql) {
      if (sql.includes('FROM customer_subscriptions')) {
        return { rows: [{ plan_code: 'free', status: 'active' }] };
      }
      if (sql.includes('public.consume_usage_quota')) {
        if (mode === 'exceeded') {
          return { rows: [{ result: { exceeded: true, used: 30, limit: 30, requested: 5 } }] };
        }
        return { rows: [{ result: { deduplicated: false, deducted: true, newUsed: 5 } }] };
      }
      if (sql.includes('public.refund_usage_quota')) {
        return { rows: [{ result: { refunded: true, units: 5 } }] };
      }
      return { rows: [] };
    }
  };

  const store = new PostgresEntitlementStore(mockDb);
  const ok = await store.consumeQuotaAtomic({ userId: 'u1', jobId: 'j1', metricType: 'ai_minutes', units: 5 });
  assert.equal(ok.deducted, true);

  const refund = await store.refundQuotaAtomic({ jobId: 'j1', metricType: 'ai_minutes' });
  assert.equal(refund.refunded, true);

  mode = 'exceeded';
  await assert.rejects(
    () => store.consumeQuotaAtomic({ userId: 'u1', jobId: 'j2', metricType: 'ai_minutes', units: 5 }),
    (err) => err instanceof QuotaExceededError
  );
});

test('StudioDriveSyncController: full manifest round-trip, v1 migration, autosave race guard, and lifecycle', async () => {
  // 1. Round-trip preservation
  const original = {
    id: 'p_100',
    name: 'Reel Test',
    aspect: '9:16',
    durationSec: 18.5,
    filename: 'reel.mp4',
    language: 'te',
    scriptFormat: 'tenglish',
    originalTranscript: 'నేను బాగున్నాను.',
    teluguCaptions: 'నేను బాగున్నాను.',
    tenglishCaptions: 'nenu baagunnaanu.',
    captions: [{ id: 'c1', start: 0, end: 2.1, text: 'nenu baagunnaanu', words: [{ text: 'nenu', start: 0, end: 0.7 }] }],
    templateId: 'kinetic_dual',
    typography: { fontFamily: 'Montserrat', size: 42 },
    colors: { primary: '#FFFFFF', accent: '#00E5B8' },
    animation: { id: 'pop_word' },
    tracks: [{ id: 'V1' }, { id: 'C1' }],
    textLayers: [{ id: 't1', text: 'Title' }],
    maskingSettings: { enabled: true },
    exportRecords: [{ format: 'mp4', at: '2026-12-19' }]
  };
  const manifest = buildFullManifest(original, { sourceVideoDriveId: 'vid_99' });
  assert.equal(manifest.manifestVersion, MANIFEST_VERSION);
  const restored = applyManifestToProject(manifest, { driveFolderId: 'fld_99', manifestFileId: 'man_99' });
  assert.equal(restored.sourceVideoDriveId, 'vid_99');
  assert.equal(restored.captions[0].words[0].text, 'nenu');
  assert.equal(restored.typography.fontFamily, 'Montserrat');
  assert.equal(restored.maskingSettings.enabled, true);
  assert.equal(restored.restoredFromDrive, true);

  // 2. Legacy v1 manifest compatibility
  const legacy = applyManifestToProject({ id: 'old_1', title: 'Old Draft', duration: 12, captions: [] });
  assert.equal(legacy.name, 'Old Draft');
  assert.equal(legacy.durationSec, 12);

  // 3. Monotonic race guard on concurrent saves
  let resolveFirst;
  let callNum = 0;
  const mockDrive = {
    isAuthorized: () => true,
    ensureProjectFolders: async () => ({ projectFolderId: 'fld_1' }),
    resumableUpload: async () => ({ id: 'vid_1' }),
    uploadFile: async () => {
      callNum += 1;
      if (callNum === 1) {
        return await new Promise((resolve) => { resolveFirst = () => resolve({ id: 'man_old' }); });
      }
      return { id: 'man_new' };
    },
    replaceFile: async () => ({ id: 'man_new' }),
    deleteFile: async () => ({ trashed: true }),
    listProjects: async () => [{ id: 'fld_1', name: 'p_100' }],
    openProjectFromDrive: async () => ({ manifestFileId: 'man_new', manifest, videoObjectUrl: 'blob:recreated' })
  };

  const ctrl = new StudioDriveSyncController({ drive: mockDrive });
  const proj = { id: 'p_100', name: 'v1', captions: [] };

  const slowSave = ctrl.saveNow(proj);
  proj.name = 'v2';
  const fastSave = await ctrl.saveNow(proj);
  assert.equal(fastSave.stale, false);
  assert.equal(proj.manifestDriveId, 'man_new');

  resolveFirst();
  const slowRes = await slowSave;
  assert.equal(slowRes.stale, true);
  assert.equal(proj.manifestDriveId, 'man_new'); // Older save did NOT overwrite newer manifest ID!

  // 4. Lifecycle: rename, archive, reopen, delete
  await ctrl.renameProject(proj, 'Renamed Reel');
  assert.equal(proj.name, 'Renamed Reel');
  await ctrl.archiveProject(proj);
  assert.equal(proj.archived, true);
  const reopened = await ctrl.reopenProject('fld_1');
  assert.equal(reopened.videoObjectUrl, 'blob:recreated');
  const del = await ctrl.deleteProject(proj);
  assert.equal(del.trashed, true);
});

test('Studio V2 and the standalone library use one canonical 16-template catalogue', () => {
  const catalogue = GanaFiveTemplates.getAll();
  assert.equal(catalogue.length, 16);
  assert.equal(catalogue[0].id, 'sapphire_script_glow');
  assert.equal(catalogue[15].id, 'clip9_emerald_serif_editorial');
  const studioHtml = fs.readFileSync(path.join(REPO_ROOT, 'studio-v2.html'), 'utf8');
  const libraryHtml = fs.readFileSync(path.join(REPO_ROOT, 'template-library.html'), 'utf8');
  assert.ok(studioHtml.includes('js/canonical-template-engine.js'));
  assert.ok(studioHtml.includes('js/five-templates.js'));
  assert.ok(studioHtml.includes('id="btnApplyTemplateAll"'));
  assert.ok(!studioHtml.includes('js/pro-templates.js'));
  assert.ok(!studioHtml.includes('EXACT_MATCH_CARDS'));
  assert.ok(libraryHtml.includes('js/canonical-template-engine.js'));
  assert.ok(libraryHtml.includes('js/five-templates.js'));
});
