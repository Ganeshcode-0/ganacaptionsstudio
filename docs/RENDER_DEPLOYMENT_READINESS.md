# Gana Captions Studio — Render Deployment Readiness Audit

> **Status**: Audited and prepared for manual Docker deployment when the owner chooses to merge and deploy. **No live deployment or paid infrastructure provisioning has been performed from this branch.**

---

## 1. Root Cause of Nov 29 Deployment Failures

The existing `ganacaptionsstudio` Render service was configured on `main` using the Python runtime (`pip install -r requirements.txt`) with start command `node server.js`, causing `Error: Cannot find module '/opt/render/project/src/server.js'` (`exit status 1`).

The updated application framework uses the root [Dockerfile](../Dockerfile) with Node.js 20 (`node:20-bookworm-slim`), system `ffmpeg`, `PORT=10000`, and entrypoint `node backend/src/server.js`.

---

## 2. Verified Deployment Configuration

- **Blueprint (`render.yaml`)**:
  - `autoDeploy: false` on both services so branches/pushes never trigger surprise production builds or unexpected charges.
  - Web Service (`gana-captions-api`): `env: docker`, `dockerfilePath: ./Dockerfile`, `healthCheckPath: /health`.
  - Worker Service (`gana-captions-worker`): `env: docker`, `dockerfilePath: ./Dockerfile`, `dockerCommand: node backend/src/workers/worker.js`.
  - Storage defaults: `STORAGE_MODE: local-first`, `ENABLE_OPTIONAL_R2_ARCHIVE: "false"`.
- **Docker Container (`Dockerfile`)**:
  - Base image: `node:20-bookworm-slim` with `ffmpeg` installed.
  - Exposes port `10000` (`PORT=10000`, `NODE_ENV=production`).
  - Copies application code, installs Node dependencies (`npm ci --omit=dev`), and runs non-root / clean `node backend/src/server.js`.
  - **AI Model Cache**: Pretrained checkpoints are **not** bundled into the image; `ModelRegistry` stores checkpoints outside Git (`GANA_MODEL_CACHE_DIR` or `~/.cache/gana-captions-models`) and reports honest `DOWNLOAD_REQUIRED` / `ACCESS_TERMS_REQUIRED` when absent.
- **Health & Readiness Endpoints**:
  - `GET /health` -> `{ ok: true, status: "alive", requestId }`
  - `GET /ready` -> evaluates `storageReady`, `queueReady`, `providersReady`, `authConfigured`, and `databaseConfigured`.

---

## 3. Billing & Cost Guardrails

| Resource in `render.yaml` | Plan Tier | Notes |
|---|---|---|
| `gana-captions-api` (Docker Web Service) | `starter` | Paid Starter plan incurs recurring monthly Render billing while active. Verify current Render Starter pricing before enabling. |
| `gana-captions-worker` (Docker Worker Service) | `starter` | Separate Starter worker instance; also incurs recurring monthly billing when enabled. Can be deferred until async background cloud jobs are required. |
| Cloudflare R2 / BYOS / Paid AI Keys | Disabled by default | `STORAGE_MODE=local-first` and `ENABLE_OPTIONAL_R2_ARCHIVE="false"` avoid storage egress/bucket fees until explicitly turned on by owner. |

---

## 4. Database Migrations Verified on Disk

Apply cleanly in order against managed PostgreSQL / Supabase before enabling authenticated cloud persistence:
1. `backend/database/migrations/001_initial_schema.sql` (`001_initial_schema.down.sql`)
2. `backend/database/migrations/002_rls_policies.sql` (`002_rls_policies.down.sql`)
3. `backend/database/migrations/003_supabase_auth_and_storage.sql` (`003_supabase_auth_and_storage.down.sql`)
4. `backend/database/seeds/001_default_plans_and_templates.sql`

---

## 5. Manual Pre-Deploy Checklist for the Owner

1. Merge the desired tested feature branch into the branch connected to Render only after reviewing PR checks.
2. In Render Dashboard -> `gana-captions-api` Settings, switch **Environment / Runtime** from `Python` to **Docker** (`./Dockerfile`) so `node backend/src/server.js` runs on port `10000` with `ffmpeg` present.
3. Configure required production env vars when activating auth/DB (`ALLOWED_FRONTEND_ORIGINS`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_JWT_SECRET`, and optional owner AI provider keys).
4. Trigger a manual deploy, confirm `GET /health` returns `200`, and inspect `/api/models/registry` and `/api/rough-cut/capabilities`.
