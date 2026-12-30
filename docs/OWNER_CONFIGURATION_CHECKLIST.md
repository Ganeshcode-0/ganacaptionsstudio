# Gana Captions Studio — Current Owner Configuration & Release Checklist

**Last checked:** 2026-12-31. This replaces older notes that referenced the retired Supabase project, per-customer BYOS Drive, or alternative transcription providers.

## Current system layout

- **Frontend:** Cloudflare Pages project `ganacaptionsstudio`, build `npm run build:pages`, output `dist`.
- **Backend:** existing Render service `ganacaptionsstudio` at `https://ganacaptionsstudio.onrender.com`; do not create a duplicate service.
- **Authentication / PostgreSQL metadata:** Supabase project ref `dkehutmpxhriswpfxnvv`.
- **Primary customer media:** one separately owner-authorized central Google Drive account.
- **Offline editing:** IndexedDB and the local outbox/sync flow.
- **Never use Supabase Storage or Cloudflare R2 as a silent primary-media fallback.**

## Identity separation

- Customer Google login and app admin identity: `ganacaptionsstudio@gmail.com`.
- Central Drive storage owner: configured separately by `GOOGLE_DRIVE_OWNER_EMAIL`. This must identify the separate Drive storage account, not the customer/admin login by assumption.
- Owner Drive refresh/access tokens, OAuth secret and encryption key remain server-side and encrypted. Never commit them, send them in chat, expose them to browser storage, or include them in logs/API payloads.

## Environment variables

Set secrets only in protected environment-variable interfaces. Do not add values to Git.

**Supabase / backend database**
- `SUPABASE_URL=https://dkehutmpxhriswpfxnvv.supabase.co`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side only)
- `SUPABASE_JWT_SECRET` (server-side only, if the configured auth mode requires it)
- `DATABASE_URL` (server-side PostgreSQL connection string)

**Central owner Drive**
- `GOOGLE_DRIVE_CLIENT_ID`
- `GOOGLE_DRIVE_CLIENT_SECRET`
- `GOOGLE_DRIVE_REDIRECT_URI=https://ganacaptionsstudio.onrender.com/auth/google/callback`
- `GOOGLE_DRIVE_OWNER_EMAIL=<separate central Drive owner email>`
- `GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY`
- `GOOGLE_DRIVE_TOKEN_STORE_PATH` only when it points to confirmed durable storage
- `GOOGLE_DRIVE_WEBHOOK_TOKEN` if Drive change notifications are enabled

**Customer transcription**
- `ELEVENLABS_API_KEY` is the only active customer speech-to-text provider credential.
- Active customer model is `scribe_v1`.
- Do not activate Groq, Sarvam, Deepgram, Cartesia, Gnani, Chariot, Gemini ASR or local Whisper as an alternate customer provider. Adapter-only tests do not make those services active.

**Billing**
- Keep Razorpay in test/deferred mode until the owner supplies approved live plan IDs, keys and webhook secret and authorizes launch.
- The current plan catalogue has no live Razorpay plan IDs. Do not set live mode, initiate a real charge or display a false successful purchase.

## Verified database state on 2026-12-31

The current Supabase project `dkehutmpxhriswpfxnvv` was inspected read-only:
- Project status: `ACTIVE_HEALTHY`, PostgreSQL 17.
- Remote migration history includes the initial schema, RLS, profile trigger, seeds, Drive/admin schema, atomic usage/admin RPCs, owner-role/RLS hardening and optimization migrations, plus `20261230135443` (`008_plan_catalog_and_trial_minutes`), `20261230140524` (`010_harden_security_definer_search_paths`) and `20261230191410` (`011_persistent_billing_webhook_ordering`).
- `public.platform_settings` exists with `key`, `value_json`, `description`, `updated_by`, `updated_at`; RLS is enabled.
- The table listing reported RLS enabled for all listed public application tables.
- The live migration history also records the plan catalogue/trial-minute migration and migrations 010/011 for privileged-function hardening and persistent billing webhook ordering.
- No migration was applied or changed during this task.

**Security follow-up:** Supabase's issue checker reports leaked-password protection disabled. Enable it in Supabase Auth security settings after reviewing the current authentication configuration and user impact.

Repository SQL migration filenames do not match the live remote migration names exactly for later migrations. Reconcile local source and remote history before running `supabase db push`; do not blindly replay DDL or reset the database.

## Approved plan / storage behavior

- Free: 200 MB per customer; 7-day media retention.
- Grandfathered Creator ₹199: preserve existing customers; do not silently migrate.
- Creator ₹249: 10 GB plan storage.
- Agency ₹499: 15 GB, 2 GB per-file upload cap.
- Agency Plus ₹549: same storage/file cap as Agency.
- Team ₹1499: four members and shared usage; Team customer storage/per-file values remain **unset** until owner approval.
- Team uploads must fail closed while either limit is unset or status is `BLOCKED_NEEDS_OWNER_CONFIRMATION`; null limits must never mean unlimited.
- Paid media retention: 98 days.
- Backend application-wide hard cap: 8 GB. This is separate from per-customer plan quotas and is a release-scale constraint to review before opening uploads broadly.
- Server-side quota enforcement is authoritative; UI counters are not.

## Deployment checklist

1. Verify CI on the exact current feature-branch head.
2. Build a Cloudflare Pages preview from a `qa/*` branch and inspect the preview.
3. Verify Render Docker build, `/health`, `/ready` and required runtime environment variables.
4. Confirm the central Drive OAuth owner and durable token-store status before relying on Drive as the cloud source of truth.
5. Verify customer A cannot list, read, overwrite or delete customer B's projects/files.
6. Verify quotas, retention expiry, upload resume, retries, offline recovery and manifest conflicts.
7. Verify transcription with mocked tests in CI. A real ElevenLabs request may consume paid quota; do not make one without owner authorization.
8. Verify an actual browser export file and inspect container, codecs, dimensions, FPS, duration, A/V sync and integrity with FFprobe.
9. Confirm Razorpay remains test/deferred and no checkout can charge customers.
10. Promote only the exact tested commit to `deploy/render-docker-repair`. Both Cloudflare Pages and Render are configured to use that production branch.
11. Verify deployment IDs, commit SHAs, public URLs and health results after promotion.

## Do not do as part of routine deployment

- Do not change the configured production branch, create another Render backend, create paid infrastructure or change secrets without explicit approval.
- Do not apply unreviewed database migrations or seed live customer data.
- Do not enable another customer transcription provider or fallback.
- The retired project ref `bjclzgplwieezifzvhkl` must not be used.
- Do not expose owner Drive tokens or use customer BYOS Drive as primary storage.
