# Gana Captions Studio — Cloudflare Pages Frontend Deployment

## Current application topology

- **Frontend:** Cloudflare Pages static site, repository root as the output directory.
- **Backend/API:** Render web service at `https://ganacaptionsstudio.onrender.com`.
- **Supabase:** Active project ref `dkehutmpxhriswpfxnvv`; the browser uses only the public publishable key.
- **Primary cloud media target:** central Google Drive through the authenticated backend. The current verified production runtime still reports Google Drive `NOT_CONFIGURED`; do not describe Drive persistence as live until Admin confirms connected and durable.

## Cloudflare Pages build settings

- Framework preset: None
- Root directory: repository root
- Build command: none
- Build output directory: `.`
- Production branch: verify the actual branch configured in the Cloudflare Pages dashboard before changing it. Render and Pages deployments are separate integrations.

The site is plain HTML/CSS/JavaScript. Pages must publish `index.html`, `studio-v2.html`, `admin.html`, `js/`, `css/`, `assets/`, `_headers` and `_redirects`.

## Public runtime configuration

The following are public browser values and must match the active project:

- API base URL: `https://ganacaptionsstudio.onrender.com`
- Supabase URL: `https://dkehutmpxhriswpfxnvv.supabase.co`
- Supabase publishable key: inject or set the current public publishable key in the existing meta/config mechanism.

Never publish `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SECRET_KEY`, `DATABASE_URL`, provider API keys, Google OAuth client secret, Google Drive refresh tokens, token-encryption keys, R2 secret keys, or Razorpay secrets in Pages assets or frontend configuration.

## Route behavior

- `/` serves the marketing landing page and Google Sign-In CTA.
- `/studio-v2` serves Studio V2, which requires Google authentication before showing the workspace.
- `/admin` serves the Admin Control Center and still enforces owner authorization through the backend.
- Legacy editor entry URLs must redirect to the landing page; do not expose a separate unauthenticated editor.

Cloudflare Pages clean-URL behavior and `_redirects` must be tested on the deployed preview. Render has its own static route handler and does not process Cloudflare's `_redirects` file.

## Security and API alignment

The `_headers` file sets browser security headers on static assets. Render's `ALLOWED_FRONTEND_ORIGINS` must include the exact production Pages origin(s) being used; never use a wildcard. Test the production and preview domains separately.

A Pages preview build succeeding does not prove OAuth, backend CORS, Google Drive, database migrations, media upload, transcription, or export are working. Those require their own end-to-end checks.
