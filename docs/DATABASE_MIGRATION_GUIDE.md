# Gana Captions Studio — Database Migration & Schema Guide

This guide applies to the active Supabase project only:

- **Project ref:** `dkehutmpxhriswpfxnvv`
- **Project URL:** `https://dkehutmpxhriswpfxnvv.supabase.co`
- **Dashboard:** https://supabase.com/dashboard/project/dkehutmpxhriswpfxnvv

Do not use the retired project ref `bjclzgplwieezifzvhkl`. Do not infer migration state from this repository or from an HTTP health response; verify the target database before applying SQL.

## Migration order

The canonical SQL files are in `backend/database/migrations/`. Apply each up migration once, in numeric order:

| Order | Up migration | Rollback file | Purpose |
|---|---|---|---|
| 1 | `001_initial_schema.sql` | `001_initial_schema.down.sql` | Core relational schema, indexes, constraints and relationships |
| 2 | `002_rls_policies.sql` | `002_rls_policies.down.sql` | Row-level security and database access policies |
| 3 | `003_supabase_auth_and_storage.sql` | `003_supabase_auth_and_storage.down.sql` | Auth profile integration and storage metadata/policies |
| 4 | `004_drive_storage_and_admin_center.sql` | `004_drive_storage_and_admin_center.down.sql` | Google Drive project/media references, platform settings and admin control tables |
| 5 | `005_atomic_usage_and_admin_rpcs.sql` | `005_atomic_usage_and_admin_rpcs.down.sql` | Idempotent usage-quota RPCs and admin indexes |
| 6 | `006_plan_catalog_and_currencies.sql` | `006_plan_catalog_and_currencies.down.sql` | Current INR plan catalog, usage limits and multi-currency fields |

Then apply the seed file:

`backend/database/seeds/001_default_plans_and_templates.sql`

The migrations are additive where designed, but that is not a guarantee that blindly rerunning every script is safe. Check the current schema and migration history first.

## Safe application procedure

1. Open the active project dashboard linked above and confirm the project ref is `dkehutmpxhriswpfxnvv`.
2. Take or verify a current database backup before changing the schema.
3. Inspect the existing schema and migration history. Identify which numbered migrations have already been applied.
4. Apply only the missing up migrations in order, using the Supabase SQL Editor or the repository's approved migration workflow.
5. Apply the seed script only after the schema migrations complete successfully.
6. Verify expected tables, functions, policies, plan rows and the `platform_settings` records used by the admin and Drive services.
7. Test the application with a non-owner account and verify that RLS prevents cross-user reads and writes.

Never run the `.down.sql` files as part of normal setup. They are rollback scripts and can remove schema objects or data. Plan a rollback separately and take a backup first.

## Current application dependencies

The deployed backend expects a PostgreSQL connection through `DATABASE_URL`, the active Supabase URL and public key, and server-side Supabase credentials. The central Google Drive token vault stores an encrypted token envelope in PostgreSQL when the database is configured. Migration 004 must therefore be applied before expecting Drive token persistence to work.

Migration files and passing mocked/integration tests do **not** prove that the live Supabase database has been migrated. The live schema state must be checked in the dashboard before enabling production storage or billing.
