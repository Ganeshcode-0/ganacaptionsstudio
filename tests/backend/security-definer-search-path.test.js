'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('Migration 010 hardens SECURITY DEFINER search paths and keeps service-role-only execution', () => {
  const migration = fs.readFileSync(
    path.join(__dirname, '../../backend/database/migrations/010_harden_security_definer_search_paths.sql'),
    'utf8'
  );
  const rollback = fs.readFileSync(
    path.join(__dirname, '../../backend/database/migrations/010_harden_security_definer_search_paths.down.sql'),
    'utf8'
  );

  for (const signature of [
    'public.handle_new_auth_user()',
    'public.reserve_transcription_trial_minutes(UUID, UUID, INTEGER, INTEGER)',
    'public.commit_transcription_trial_minutes(UUID)',
    'public.release_transcription_trial_minutes(UUID)',
    'public.consume_usage_quota(UUID, UUID, TEXT, BIGINT, DATE, BIGINT, BOOLEAN, TEXT, TEXT, NUMERIC, NUMERIC)',
    'public.refund_usage_quota(UUID, TEXT)'
  ]) {
    assert.ok(migration.includes(signature), `missing hardened function ${signature}`);
  }

  assert.equal((migration.match(/SET search_path = ''/g) || []).length, 6);
  assert.equal((migration.match(/REVOKE ALL ON FUNCTION/g) || []).length, 6);
  assert.equal((migration.match(/GRANT EXECUTE ON FUNCTION/g) || []).length, 6);
  assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION[^;]+TO PUBLIC/i);
  assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION[^;]+TO anon/i);
  assert.doesNotMatch(migration, /GRANT EXECUTE ON FUNCTION[^;]+TO authenticated/i);
  assert.match(migration, /FROM public\.usage_ledger/);
  assert.match(migration, /UPDATE public\.monthly_usage_counters/);
  assert.match(rollback, /storage_bytes_used = GREATEST\(0, storage_bytes_used - v_entry\.delta_units\)/);
});
