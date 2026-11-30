# GANA CAPTIONS STUDIO — CLOUDFLARE PAGES FRONTEND DEPLOYMENT GUIDE

## 1. Cloudflare Pages Build Settings
* **Production Branch**: `master` (merge PRs cleanly into `master` before deploying)
* **Framework Preset**: `None`
* **Root Directory**: Repository root
* **Build Command**: *(Leave empty / none — zero bundler step required)*
* **Build Output Directory**: `.` (Repository root)

## 2. Validated Public Assets Required in Output
* `index.html`
* `css/{main,landing,dashboard,editor,timeline}.css`
* `js/{config,ui-state,api-client,auth,upload-client,project-sync,dashboard,cloud-ui,db,audio-extractor,store,transliteration,templates,transcription,masking,editor,timeline,export,app}.js`
* `assets/logo.svg`
* `_headers` and `_redirects`

## 3. Runtime Environment Configuration (Zero Secrets in Frontend)
Because Cloudflare Pages serves static files cleanly without bundler env injection:
* Set `<meta name="gana-api-base-url" content="https://api.ganacaptionsstudio.com">` and `<meta name="gana-supabase-url" content="https://bjclzgplwieezifzvhkl.supabase.co">` or load a tiny deploy-generated `runtime-config.js` setting `window.__GANA_RUNTIME_CONFIG__`:
  ```js
  window.__GANA_RUNTIME_CONFIG__ = {
    env: 'production',
    apiBaseUrl: 'https://your-render-api.onrender.com',
    supabaseUrl: 'https://bjclzgplwieezifzvhkl.supabase.co',
    supabasePublishableKey: 'sb_publishable_8znqrcasHeHkaWr7YKdFKw_yNADuZdl'
  };
  ```
* **NEVER** place `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, `R2_SECRET_ACCESS_KEY`, `GEMINI_API_KEY`, or `RAZORPAY_KEY_SECRET` into `runtime-config.js` or `<meta>` tags.

## 4. Security & Backend CORS Alignment
1. `_headers` configures `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and strict `Permissions-Policy` on deployed static routes.
2. In Render (Backend API), configure `ALLOWED_FRONTEND_ORIGINS` with your exact `https://<project>.pages.dev` and custom production domain (never `*`).
3. Ensure Batch A backend security hardening (`server.js` static blocklists, loopback/prod CORS) is merged to `master` before pointing Cloudflare Pages at live endpoints.
