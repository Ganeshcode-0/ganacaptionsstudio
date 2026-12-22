# Supabase Integration Status — Current Reference

## Active project

- **Project ref:** `dkehutmpxhriswpfxnvv`
- **Project URL:** `https://dkehutmpxhriswpfxnvv.supabase.co`
- **Dashboard:** https://supabase.com/dashboard/project/dkehutmpxhriswpfxnvv

The old ref `bjclzgplwieezifzvhkl` and the publishable key shown in earlier versions of this report are retired references. Do not use them in Render, frontend metadata, local environment files or migration instructions.

## Application integration

The codebase includes:

- Supabase Auth integration via the browser auth client and backend auth routes.
- PostgreSQL connection pool and repositories using `DATABASE_URL`.
- Server-side privileged Supabase credentials; never put service-role or secret keys in browser code.
- Row-level security migrations and user/project ownership checks.
- Admin/platform tables, central Drive metadata and usage RPCs in later migrations.

Implemented code and automated tests are not proof that the live project is configured. This report does not claim to have inspected or migrated the active production database.

## Migration inventory

Apply only missing migrations, in order, after checking the active project's schema and migration history:

1. `backend/database/migrations/001_initial_schema.sql`
2. `backend/database/migrations/002_rls_policies.sql`
3. `backend/database/migrations/003_supabase_auth_and_storage.sql`
4. `backend/database/migrations/004_drive_storage_and_admin_center.sql`
5. `backend/database/migrations/005_atomic_usage_and_admin_rpcs.sql`
6. `backend/database/migrations/006_plan_catalog_and_currencies.sql`
7. `backend/database/seeds/001_default_plans_and_templates.sql`

Use `docs/DATABASE_MIGRATION_GUIDE.md` for the controlled procedure. Do not blindly rerun migrations or apply rollback scripts.

## Production runtime facts observed during the audit

- The frontend is configured for the active Supabase URL and a public publishable key. Public keys are not service-role credentials, but the value must still match the active project.
- The backend configuration requires a PostgreSQL connection and server-side Supabase credentials in production.
- The Node API code includes PostgreSQL-backed project, entitlement, admin and Drive token-vault paths.
- The previous production `/ready` implementation reported readiness too loosely; a stricter fail-closed version is under QA validation.
- Google Drive OAuth and durable central storage were not connected in the last verified production configuration.
- No live migration or DB write was performed by this audit.

## Owner verification still required

1. Confirm the Supabase dashboard project ref is `dkehutmpxhriswpfxnvv`.
2. Check database connectivity from the actual Render service.
3. Inspect migration history and apply only missing migrations.
4. Verify Auth providers and callback URLs for the production Pages and Render domains.
5. Verify RLS using both owner and non-owner accounts.
6. Test real project persistence, central Drive token durability and media retrieval before describing the service as cloud-ready.

Never put `DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, provider API keys, OAuth client secrets, refresh tokens or token-encryption keys in frontend configuration, documentation examples, Git commits or chat.
