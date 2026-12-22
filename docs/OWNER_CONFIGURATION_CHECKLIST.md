# Gana Captions Studio — Owner Production Configuration Checklist

This checklist separates code readiness from the external credentials and account setup required to operate production. A passing test suite does not prove that a third-party account is connected.

## 1. Active Supabase project and PostgreSQL

Use only the active project:
- Project ref: `dkehutmpxhriswpfxnvv`
- Project URL: `https://dkehutmpxhriswpfxnvv.supabase.co`
- Dashboard: https://supabase.com/dashboard/project/dkehutmpxhriswpfxnvv

Set these Render environment variables from the active Supabase project:
- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side only)
- `SUPABASE_JWKS_URL` or the supported JWT verification configuration
- `DATABASE_URL` (PostgreSQL connection URI)

Before activating project storage, verify and apply the six up migrations in numeric order plus the default plan/template seed. Follow `docs/DATABASE_MIGRATION_GUIDE.md`; do not apply migrations to the old project.

## 2. Required central Google Drive storage

Central Google Drive is the intended primary cloud media store. It is **not configured or connected in the currently verified production runtime**. The public runtime config has reported `NOT_CONFIGURED`; do not advertise Drive storage as active until the live Admin status says connected and durable.

Set these server-only Render variables:
- `GOOGLE_DRIVE_CLIENT_ID`
- `GOOGLE_DRIVE_CLIENT_SECRET`
- `GOOGLE_DRIVE_REDIRECT_URI=https://ganacaptionsstudio.onrender.com/auth/google/callback`
- `GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY` (strong random 32-byte key; store and back it up securely)
- `OWNER_ADMIN_EMAIL=ganacaptionsstudio@gmail.com`
- `GOOGLE_DRIVE_OWNER_EMAIL=ganacaptionsstudio@gmail.com` (if using the explicit owner setting)
- Optional `GOOGLE_DRIVE_WEBHOOK_TOKEN` when configuring Drive change notifications

Then:
1. In Google Cloud Console, enable the Google Drive API and configure the OAuth consent screen.
2. Add the exact callback URI above to the OAuth client.
3. Ensure the account authorizing Drive is the verified owner account.
4. Confirm migrations 004 and 005 are applied and the production PostgreSQL connection is healthy. The encrypted token vault can use PostgreSQL for durable storage; do not rely on an ephemeral Render container filesystem.
5. Sign in to the Admin Control Center with the verified owner account and select **Connect Drive**.
6. Complete the Google consent flow. Return to Admin and verify configured, connected, and durable persistence available.
7. Test creating a project, uploading a source video, editing captions, refreshing, signing in on a second browser/device, reopening the project and streaming the original media back.

A successful OAuth redirect alone is not proof of durable storage. End-to-end upload, reopen and media retrieval checks are required.

## 3. AI provider credentials

Keep active provider routing on **Groq** unless the owner explicitly changes it. Set only the provider keys actually approved for use:
- `GROQ_API_KEY`
- `SARVAM_API_KEY`
- Optional `DEEPGRAM_API_KEY` and other provider keys only when their usage and pricing are approved

Do not run live paid-provider tests until the owner explicitly approves them. A key being present proves configuration only; use a controlled test clip and check the actual provider response before declaring transcription ready.

## 4. Payments remain deferred

Razorpay is currently in test mode in the verified runtime. Keep live payments disabled until pricing, webhook verification, idempotency, refunds and real checkout reconciliation have been tested.

When approved, configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and the correct `RAZORPAY_MODE`. Never paste replacement credentials into chat or source control.

## 5. Release checks

Before a production release:
- Require syntax checks and all backend/frontend tests to pass on the exact release commit.
- Confirm `/health` is alive and `/ready` reflects real PostgreSQL and durable primary-storage readiness.
- Confirm Google sign-in, owner-only admin authorization, central Drive OAuth, project upload, save, refresh, reopen and media retrieval.
- Test transcription only with an owner-approved provider/key and test asset.
- Test export output by opening and probing the resulting file, not just by checking that a download button was clicked.
- Verify Cloudflare Pages routes and Render routes independently.
- Keep production credentials in the hosting secret manager. Rotate credentials that were previously exposed in the dashboard/browser inspection.

Do not mark the product production-ready solely because deployment health checks return HTTP 200.