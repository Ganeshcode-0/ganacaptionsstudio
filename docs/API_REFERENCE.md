# GANA CAPTIONS STUDIO — API REFERENCE & OPERATIONS GUIDE

## 1. Environment Modes & Security Defaults

- **`local-dev` (default)**: Binds `127.0.0.1:${PORT}`, allows exact loopback origins only, requires no cloud keys for offline editor/unit tests.
- **`production` (SaaS)**: Requires `SUPABASE_*`, `DATABASE_URL`, `R2_*`, and non-wildcard `ALLOWED_FRONTEND_ORIGINS`; explicitly binds hosting `HOST=0.0.0.0` + `PORT`. Local `/api/save-config` is disabled in SaaS production mode.

## 2. Current Endpoints (`server.js` baseline) vs Target SaaS Endpoints

| Route | Method | Auth / Security | Status / Target Batch |
| :--- | :--- | :--- | :--- |
| `/health`, `/ready` | `GET` | Public / Infra probe | Target: Batches B, L |
| `/api/config` | `GET` | Loopback in dev; Auth in SaaS | Existing (`server.js`), harden in A/D |
| `/api/test-connection` | `GET` | Loopback/Admin; `400`/`502`/`504` | Existing (`server.js`), fix fake success in A/C/D |
| `/api/save-config` | `POST` | Loopback dev only; disabled in prod | Existing (`server.js`), harden atomically in A |
| `/api/transcribe`, `/api/translate` | `POST` | Bounded upload -> Sync dev / Async Job SaaS | Existing (`server.js`), Batches B–D |
| `/api/auth/register`, `login`, `logout`, `refresh`, `forgot-password`, `reset-password`, `me` | `POST` / `GET` | Public / Supabase JWT | Prepared in `auth-service.js` + `authentication.js`; wire in Batch E/H |
| `/api/users/me` | `GET`, `PATCH`, `DELETE` | Supabase JWT Owner | Prepared in `auth-service.js`; wire in Batch E/H |
| `/api/projects`, `/api/projects/:id` | `GET`, `POST`, `PATCH`, `DELETE` | JWT + Owner + RLS | Prepared in `project-repository.js`; wire in Batch F/I |
| `/api/media/upload-url`, `complete-upload`, `/:id` | `POST`, `GET`, `DELETE` | JWT + Owner + Magic-Byte Check | Prepared in `storage/*`; wire in Batch G/J |
| `/api/jobs/:id`, `/:id/cancel`, `/:id/progress` | `GET`, `POST` | JWT + Owner | Prepared in `queue/*` + `workers/*`; wire in Batch H/K |
| `/api/plans`, `/api/billing/*` | `GET`, `POST` | Public (`plans`) / JWT Owner | Prepared in `billing/*`; wire in Batch J/K/M |
| `/api/webhooks/razorpay` | `POST` | Raw-body HMAC (`X-Razorpay-Signature`) | Prepared in `webhook-handler.js` (supports rotation) |
| `/api/admin/billing/reconcile` | `POST` | Admin RBAC / Internal Worker only | Restricted in `webhook-handler.js` |

## 3. Setup, Database & Worker Guides

1. **PostgreSQL Migrations**: Apply `backend/database/migrations/001_initial_schema.sql`, then `002_rls_policies.sql`, then `seeds/001_default_plans_and_templates.sql`. Roll back in reverse order via `.down.sql`.
2. **Storage Setup**: Configure private `gana-media-private` and `gana-exports-private` R2 buckets (CORS restricted to frontend origin for direct `PUT` multipart uploads; zero public read policies).
3. **Worker Runner**: Launch `BackgroundWorker` in an independent Node worker process using `PostgresJobQueue` with `WORKER_CONCURRENCY` bounded to available CPU/RAM.
