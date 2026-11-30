# Gana Captions Studio — Database Migration & Schema Guide

This guide details the PostgreSQL schema, Row Level Security (RLS) policies, and migration instructions for Supabase PostgreSQL 17.

## 1. Supabase Project Information

- **Project Name**: Gana Captions Studio Backend
- **Project Ref**: `bjclzgplwieezifzvhkl`
- **Region**: Mumbai, India (`ap-south-1`)
- **PostgreSQL Version**: 17
- **Connection URI Format**:
  ```
  postgresql://postgres.bjclzgplwieezifzvhkl:[PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require
  ```

> [!IMPORTANT]
> **LIVE PROJECT STATUS: UNTOUCHED**
> Migrations have been thoroughly verified locally and in automated test suites against DDL syntax, constraints, and RLS policies.
> **No migrations have been applied to the live Supabase project (`bjclzgplwieezifzvhkl`).**
> The live database remains in its initial clean state awaiting explicit owner approval before deployment.

---

## 2. Migration Files Structure

All SQL migrations and their rollbacks are located in `backend/database/migrations/`:

| Up Migration | Down Rollback | Purpose |
| :--- | :--- | :--- |
| `001_initial_schema.sql` | `001_initial_schema.down.sql` | Creates all 19 core relational tables, indexes, check constraints, and foreign keys |
| `002_rls_policies.sql` | `002_rls_policies.down.sql` | Enables RLS across all tables and applies granular user ownership and service_role policies |
| `003_supabase_auth_and_storage.sql` | `003_supabase_auth_and_storage.down.sql` | Creates auto-profile triggers (`auth.users -> profiles`) and storage buckets/policies |
| `seeds/001_default_plans_and_templates.sql` | — | Seeds default plans (`free`, `creator`, `pro`) and 6 built-in caption templates |

---

## 3. Relational Tables Overview (19 Tables)

1. **`profiles`**: User metadata mirrored from Supabase Auth (`id`, `email`, `role`, `tier`).
2. **`templates`**: Canonical caption styling templates.
3. **`brand_kits`**: Custom user branding presets (colors, logos, font families).
4. **`projects`**: Top-level video editing project records.
5. **`media_assets`**: Tracks source videos, extracted audio WAVs, and render outputs.
6. **`captions`**: Versioned subtitle cues and word timing JSON blobs.
7. **`project_versions`**: Historical snapshots for undo/redo and project rollback.
8. **`ai_jobs`**: PostgreSQL-backed job queue for async transcription and translation.
9. **`export_jobs`**: Job queue for server-side video rendering.
10. **`notifications`**: In-app notifications for completed jobs or quota alerts.
11. **`subscription_plans`**: Plan definitions and limits.
12. **`customer_subscriptions`**: Active customer subscription records.
13. **`payment_orders`**: Pre-payment order records.
14. **`payment_transactions`**: Verified payment transaction records.
15. **`refund_records`**: Refund tracking.
16. **`webhook_event_inbox`**: Idempotent inbox preventing duplicate webhook events.
17. **`usage_ledger`**: Immutable audit ledger of AI minutes and exports consumed.
18. **`monthly_usage_counters`**: Fast aggregation counters for billing periods.
19. **`audit_logs`**: Administrative and security event audit logs.

---

## 4. How to Apply Migrations (When Ready for Deployment)

### Option A: Supabase Dashboard SQL Editor
1. Log in to [Supabase Dashboard](https://supabase.com/dashboard/project/bjclzgplwieezifzvhkl).
2. Navigate to the **SQL Editor** in the left sidebar.
3. Copy and run the contents of `001_initial_schema.sql`.
4. Copy and run the contents of `002_rls_policies.sql`.
5. Copy and run the contents of `003_supabase_auth_and_storage.sql`.
6. Copy and run `backend/database/seeds/001_default_plans_and_templates.sql`.

### Option B: Supabase CLI (Local Development)
```bash
# Link local CLI to Supabase project
supabase link --project-ref bjclzgplwieezifzvhkl

# Apply migrations
supabase db push
```

---

## 5. Rollback Procedures

If you ever need to reset or rollback the schema, execute the corresponding `.down.sql` files in exact reverse order:
1. `003_supabase_auth_and_storage.down.sql`
2. `002_rls_policies.down.sql`
3. `001_initial_schema.down.sql`
