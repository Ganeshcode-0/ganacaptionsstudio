# Gana Captions Studio

Gana Captions Studio is a browser-based short-form video editing workspace focused on Telugu, Tenglish and English captions. The repository contains the marketing entry page, Studio V2 frontend, admin center, Node.js API, PostgreSQL integration, media/AI workflows and deployment configuration.

**Important:** Passing the automated test suite does not mean every live integration is connected. The deployment and external-service status below is deliberately separated from the code-level test status.

## Current application structure

- `index.html` — marketing landing page and Google Sign-In entry.
- `studio-v2.html` — current Studio V2 interface. The workspace is gated behind Google authentication.
- `admin.html` — owner-only Admin Control Center. Admin API calls are authorized by the backend.
- `backend/src/server.js` — production composition root and HTTP server.
- `backend/src/app.js` — API routes, authorization, Drive service wiring and static file serving.
- `backend/src/drive/` — owner Google Drive OAuth, encrypted token vault, central Drive media service, sync and retention.
- `js/idb-project-store.js` — local IndexedDB project/media cache and resumable sync outbox.
- `js/auth.js` — browser auth/session client.
- `js/pro-templates.js`, `js/templates.js`, `js/exact-template-engine.js` — template library and exact template rendering.
- `tests/backend/`, `tests/frontend/` — API, integration, security, media and editor regression tests.

The old `server.js` and `legacy-studio.html` files are legacy/local-development artifacts; production starts `backend/src/server.js`. Legacy editor URLs should resolve to the landing page rather than expose a separate editor.

## Runtime topology

- **Frontend:** Cloudflare Pages serves static assets from the repository root.
- **Backend:** Render runs the Docker web service and serves the API plus static frontend fallback routes.
- **Identity:** Supabase Auth; browser sign-in uses the public publishable key, while privileged keys remain server-side.
- **Database:** Supabase PostgreSQL through `DATABASE_URL`.
- **Primary cloud media target:** central Google Drive, accessed server-side using the owner's OAuth connection.
- **Offline/local recovery:** browser IndexedDB caches projects and media and queues upload work while offline.
- **Optional archive:** Cloudflare R2 is disabled by default.
- **AI:** Groq is the intended active transcription provider unless the owner explicitly changes it. Other provider adapters are configurable.
- **Payments:** Razorpay is deferred/test-mode; live payment processing is not approved by this setup.

## Live configuration status

The active Supabase project is:

- Ref: `dkehutmpxhriswpfxnvv`
- URL: `https://dkehutmpxhriswpfxnvv.supabase.co`

Do not use the retired ref `bjclzgplwieezifzvhkl`.

The last verified production runtime configuration reported `STORAGE_MODE=local-first` and optional R2 disabled. Central Google Drive OAuth was not configured in that runtime. This means local IndexedDB is not the same as cloud-backed, cross-device media persistence. A Drive OAuth connection, durable token vault and end-to-end media test are still required before claiming cloud storage is operational.

The live PostgreSQL migration state has not been confirmed by this repository audit. Check the active Supabase database before applying migrations; follow `docs/DATABASE_MIGRATION_GUIDE.md`.

## Canonical routes

| Route | Purpose |
|---|---|
| `/` | Landing page and Google sign-in |
| `/studio-v2` | Auth-gated Studio V2 |
| `/studio` | Alias for Studio V2 |
| `/projects` | Alias for Studio V2 |
| `/admin` | Owner-only Admin Control Center |
| `/health` | Backend process liveness |
| `/ready` | Readiness checks for database, auth, provider and primary storage |
| `/api/public-config` | Public, non-secret runtime configuration |
| `/api/indic-shift/analyze` | Authenticated Indic Shift token analysis (12,000-character limit) |

Cloudflare Pages uses `_redirects`; Render has its own static route handler. Test both hosts independently.

## Local development

Requirements:

- Node.js 20 or newer.
- FFmpeg and FFprobe for media pipeline integration tests.
- Python 3.10 or newer for the optional Indic Shift Text Lab.
- A local `.env.local` file for the external services you intend to test.

Install and run:

```bash
npm install
python -m pip install -r requirements-indic-shift.txt
npm run syntax-check
npm test
```

Run the production backend locally:

```bash
node backend/src/server.js
```

The backend reads validated environment configuration. Do not commit `.env.local` or paste replacement credentials into source files or chat.

## Indic Shift Text Lab

Studio includes an authenticated text-analysis tool for the pinned Indic Shift tokenizer. It compares text tokenization characteristics and verifies exact decode round-trips; it does not improve speech recognition, transliterate Telugu into Tenglish, or generate word timestamps. See [docs/INDIC_SHIFT_TOOL.md](docs/INDIC_SHIFT_TOOL.md).

## Database migrations

Canonical SQL files are in `backend/database/migrations/`:

1. `001_initial_schema.sql`
2. `002_rls_policies.sql`
3. `003_supabase_auth_and_storage.sql`
4. `004_drive_storage_and_admin_center.sql`
5. `005_atomic_usage_and_admin_rpcs.sql`
6. `006_plan_catalog_and_currencies.sql`

The seed is `backend/database/seeds/001_default_plans_and_templates.sql`. Verify migration history and back up the database before applying missing migrations. Do not run rollback scripts as setup.

## Release verification

A production release needs more than green unit tests. At minimum, verify:

1. The exact candidate commit passes `npm run syntax-check` and `npm test`.
2. Google sign-in and owner-only Admin authorization work against the real Supabase project.
3. PostgreSQL is reachable and the required migrations are applied.
4. Owner Drive is configured, connected and durably backed by PostgreSQL or an explicitly configured persistent disk.
5. A test project can upload media, save edits, survive refresh, reopen on another browser/device, and retrieve its original media.
6. Transcription is tested only with owner-approved provider credentials and a controlled test asset.
7. Export output is opened and inspected as a media file.
8. Cloudflare Pages and Render routes are verified independently.

See `docs/OWNER_CONFIGURATION_CHECKLIST.md`, `docs/FRONTEND_DEPLOYMENT.md` and `docs/RENDER_DEPLOYMENT.md` for the current operational steps.
