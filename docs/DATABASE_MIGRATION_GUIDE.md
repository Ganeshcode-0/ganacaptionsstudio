# Gana Captions Studio — Database Migration & Schema Guide

## Current live project

- **Supabase project ref:** `dkehutmpxhriswpfxnvv`
- **Project URL:** `https://dkehutmpxhriswpfxnvv.supabase.co`
- **Region:** `ap-south-1` (Mumbai)
- **Status checked 2026-12-31:** `ACTIVE_HEALTHY`
- **Database:** PostgreSQL 17.12.0.002

Do not use retired project ref `bjclzgplwieezifzvhkl`.

## Live database verification (read-only, 2026-12-31)

The live migration history returned these records:

| Migration version | Name |
|---|---|
| 20261212072751 | 001_initial_schema |
| 20261212072805 | 002_rls_policies |
| 20261212072806 | 003_auth_profile_trigger |
| 20261212072808 | 004_default_seeds |
| 20261223102306 | 004_drive_storage_and_admin_center |
| 20261223102319 | 005_atomic_usage_and_admin_rpcs |
| 20261223122357 | 006_lock_profile_role_and_promote_verified_owner |
| 20261223122508 | 007_restrict_public_schema_grants |
| 20261223122839 | 008_restore_scoped_profile_read_and_lock_future_grants |
| 20261223123018 | 009_optimize_admin_rls_initplans |
| 20261230135443 | 008_plan_catalog_and_trial_minutes |
| 20261230140524 | 010_harden_security_definer_search_paths |
| 20261230191410 | 011_persistent_billing_webhook_ordering |

Application tables including `profiles`, `projects`, `media_assets`, `captions`, `ai_jobs`, `monthly_usage_counters`, `platform_settings`, `admin_knowledge_docs` and `admin_integrations` were present. The listing reported RLS enabled for all listed public application tables. `platform_settings` matches the columns used by the encrypted owner Drive token vault: `key`, `value_json`, `description`, `updated_by`, `updated_at`.

The live `subscription_plans` query returned these configured plan rows (INR amounts are stored in paise):

| Plan | Amount | Storage | Per-file limit | Retention | Notes |
|---|---:|---:|---:|---:|---|
| Free | ₹0 | 200 MB | Not set | 7 days | Active |
| Creator | ₹249 | 10 GB | Not set | 98 days | Active |
| Agency | ₹499 | 15 GB | 2 GB | 98 days | Active |
| Agency Plus | ₹549 | 15 GB | 2 GB | 98 days | Active |
| Team | ₹1,499 | Not set | Not set | 98 days | Four members and 240 shared minutes; storage status is `BLOCKED_NEEDS_OWNER_CONFIRMATION` |

The ₹199 Creator and zero-priced legacy Agency rows remain inactive. All paid-plan `razorpay_plan_id` values are NULL; checkout must remain gated. The Team storage and per-file values must not be guessed or filled without owner approval. The upload reservation service now blocks Team uploads while the status is `BLOCKED_NEEDS_OWNER_CONFIRMATION` or either limit is null; it permits uploads only after approved values and a non-blocked status are configured.

Repository file `007_confirmed_plan_tiers.sql` is not an independently applied migration in the remote history. The later `008_plan_catalog_and_trial_minutes` migration is recorded and the live schema/plan rows already contain the expanded catalogue. Do not replay migration 007 simply to make its filename appear in the remote history.

This verification was read-only; no database migration was applied during this audit.

## Source migration drift warning

The repository's `backend/database/migrations/` directory contains SQL files numbered 001–007, including `006_plan_catalog_and_currencies.sql` and `007_confirmed_plan_tiers.sql`. The remote history contains different names for later 006–009 versions. Reconcile the exact local SQL and remote history before applying anything. Do not assume filenames alone prove a migration was applied; do not blindly run `supabase db push`, replay DDL, reset the database or downgrade remote history.

## Database role in the product

Supabase is used for customer authentication and PostgreSQL application metadata, entitlements, usage ledgers, audit logs and encrypted platform settings. It is **not** the primary storage location for source videos, audio, proxies, fonts or exports. Those media bytes belong in the separately owner-authorized central Google Drive; IndexedDB remains the browser offline cache/outbox. Never silently fall back to Supabase Storage or R2.

## Safe verification workflow

1. Link the local Supabase CLI to ref `dkehutmpxhriswpfxnvv` only in a trusted local environment with credentials stored outside Git.
2. Compare remote migration history with the local SQL files and explain any version/name drift.
3. Review each unapplied migration, rollback, dependency, RLS policy, grants, trigger and data impact.
4. Test candidate migrations against a disposable database first.
5. Use an approved deployment window and owner authorization for any live schema change.
6. After a migration, verify exact table/column state and run Supabase security/performance/health issue checks.

Connection strings and secret keys must come from the current Supabase Dashboard and remain in Render's encrypted environment variables. Never put database passwords or `service_role` keys in this document, Git, frontend code or chat.
