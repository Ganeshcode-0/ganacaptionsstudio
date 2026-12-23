# Gana Captions Studio — Render Deployment & Operations

## Current service topology

The active Render service is a single web service:

- Service name: `ganacaptionsstudio`
- Repository: `Ganeshcode-0/ganacaptionsstudio`
- Production branch: `deploy/render-docker-repair`
- Runtime: Docker using the root `Dockerfile`
- Start command: `node backend/src/server.js`
- Health-check path: `/health`
- Region/plan: inspect the live Render dashboard; do not provision a second service from this guide.

The backend starts its configured in-process worker pool. The current Blueprint sets `WORKER_CONCURRENCY=1`; it does not define a separate Render background-worker service or persistent disk.

The Docker image also installs Python 3 and the pinned Indic Shift tokenizer in an isolated virtual environment. The optional Indic Shift Text Lab starts its local JSON-lines Python worker only when an authenticated user requests text analysis. It has a 12,000-character input limit, does not call an external inference API, and does not consume transcription quota. The runtime path is set by the Dockerfile's `INDIC_SHIFT_PYTHON`; no additional secret is required.

## Deployment behavior — important

The current Render Blueprint uses `autoDeploy: true`. A new commit pushed to `deploy/render-docker-repair` can therefore start a deployment without waiting for the full test suite. The Node CI workflow has been updated on the QA branch to include the Render branch, but that workflow change does not protect production until it is reviewed and merged.

Before treating the pipeline as release-gated, configure repository branch protection so the required CI check must pass before a pull request can merge. Do not push unverified changes directly to the production branch.

## Runtime configuration

Production backend configuration requires the active Supabase project settings and a real PostgreSQL connection. The relevant environment values include:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side only)
- `DATABASE_URL`
- `ALLOWED_FRONTEND_ORIGINS`

For central Google Drive, configure server-only OAuth client credentials, callback URI and token-encryption key:

- `GOOGLE_DRIVE_CLIENT_ID`
- `GOOGLE_DRIVE_CLIENT_SECRET`
- `GOOGLE_DRIVE_REDIRECT_URI=https://ganacaptionsstudio.onrender.com/auth/google/callback`
- `GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY`
- `OWNER_ADMIN_EMAIL` / `GOOGLE_DRIVE_OWNER_EMAIL`

The encrypted token vault can store its envelope in PostgreSQL. Do not store OAuth refresh tokens in frontend code, and do not assume the container filesystem is durable. The current verified runtime has not connected central Drive.

AI provider credentials are optional server-side secrets. Groq remains the intended default provider; do not switch providers or run paid-provider tests without owner approval. Razorpay remains deferred/test-mode until the full payment lifecycle is explicitly approved.

Cloudflare R2 is an optional adapter in this Blueprint and is disabled by default. The current storage mode is `local-first`; this is not equivalent to durable cloud storage or a successful Google Drive connection.

## Health endpoints

- `GET /health` is a liveness probe. HTTP 200 means the Node process can answer.
- `GET /ready` should represent actual production readiness: Supabase auth configuration, PostgreSQL connectivity, durable primary storage, queue readiness and at least one configured provider.

Do not use `/health` alone as a launch-readiness signal. Check `/api/public-config` for non-secret provider/storage configuration and Admin's Google Drive status for the OAuth and durability state.

## Release checklist

1. Review the exact candidate commit and run syntax checks plus all backend/frontend tests.
2. Verify the active Supabase project ref before applying schema migrations.
3. Apply only missing migrations in order and confirm database connectivity.
4. Configure and connect owner Google Drive; confirm durable token storage.
5. Test Google sign-in and owner-only Admin access.
6. Test project create, source-video upload, edits, refresh, reopen and video retrieval from a second browser/device.
7. Test transcription only with an approved provider and non-sensitive test clip.
8. Validate exported media by opening it and checking its streams/duration.
9. Check Cloudflare Pages and Render endpoints independently.
10. Only then approve the production merge/deploy.

No checklist can prove a live external integration without testing it against the actual account and credentials.
