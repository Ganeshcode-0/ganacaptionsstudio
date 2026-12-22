# Frontend ↔ Backend Integration Contract (Historical Draft)

> **Historical snapshot — not the current source of truth.** This document was written against an earlier `master` / pre-SaaS prototype and contains old implementation findings and endpoint status. It predates the current Studio V2 auth gate, central owner Google Drive OAuth and current Render backend. Do not apply its old TODOs or configuration values as current instructions. Use the current source files and the root README plus the updated deployment/configuration guides.

Matches the backend routes defined in `prep/backend-framework` (`backend/src/app.js` & `docs/API_REFERENCE.md`). Zero unverified endpoints or invented response shapes.

---

## 1. Runtime Configuration Rules (`js/config.js`)
Static HTML/CSS/JS deployed on Cloudflare Pages cannot consume build-time Vite variables automatically. Runtime config resolves cleanly in order:
1. Optional `window.__GANA_RUNTIME_CONFIG__` (or `gana-config.js` / meta tags in `index.html`)
2. Local loopback detection (`http://127.0.0.1:3000` / `http://localhost:3000`) -> API base `''` (same origin)
3. Public non-secret values exposed ONLY:
   * `apiBaseUrl`: Render backend URL (or `''` same-origin locally)
   * `supabaseUrl`: `https://dkehutmpxhriswpfxnvv.supabase.co`
   * `supabasePublishableKey`: `[Use the current public publishable key from the active Supabase project; do not copy a key from this historical draft]`
   * **NEVER** `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, provider keys, R2 secret, or Razorpay secret.

## 2. Endpoint Contract Matrix

| Endpoint & Method | Request Shape | Response Shape | Auth Required | Error Codes | Frontend Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET /health` | None | `{ ok, status, requestId }` | Public | `503` | `IMPLEMENTED` in `api-client.js` |
| `GET /api/public-config` | None | `{ success, supabaseUrl, supabasePublishableKey, razorpayMode, providers }` | Public | `500` | `IMPLEMENTED` in `config.js` & `api-client.js` |
| `GET /api/config` | None | `{ geminiConfigured, sarvamConfigured, groqConfigured, elevenlabsConfigured }` | Dev loopback | `403`, `500` | `VERIFIED` (`server.js` dev) |
| `POST /api/auth/register` | `{ email, password, displayName }` | `{ success, data: { user, access_token?, refresh_token? } }` | Public | `400`, `401` | `IMPLEMENTED` in `auth.js` (`WAITING FOR BACKEND` live) |
| `POST /api/auth/login` | `{ email, password }` | `{ success, data: { user, access_token, refresh_token } }` | Public | `400`, `401` | `IMPLEMENTED` in `auth.js` (`WAITING FOR BACKEND` live) |
| `POST /api/auth/refresh` | `{ refresh_token }` | `{ success, data: { access_token, refresh_token, user } }` | Public (refresh token) | `400`, `401` | `IMPLEMENTED` in `api-client.js` & `auth.js` |
| `POST /api/auth/logout` | Empty body | `{ success, userId }` | Bearer JWT | `401` | `IMPLEMENTED` in `auth.js` |
| `POST /api/auth/forgot-password` | `{ email, redirectTo? }` | `{ success, data }` | Public | `400` | `IMPLEMENTED` in `auth.js` |
| `POST /api/auth/reset-password` | `{ newPassword }` | `{ success, data }` | Recovery Bearer JWT | `400`, `401` | `IMPLEMENTED` in `auth.js` |
| `GET /api/users/me` | None | `{ success, user: { id, email, role, displayName } }` | Bearer JWT | `401` | `IMPLEMENTED` in `auth.js` |
| `PATCH /api/users/me` | `{ displayName }` | `{ success, profile }` | Bearer JWT | `400`, `401` | `IMPLEMENTED` in `auth.js` |
| `GET /api/projects` | Query `?limit&offset` | `{ success, projects, pagination }` | Bearer JWT | `401` | `IMPLEMENTED` in `project-sync.js` |
| `POST /api/projects` | `{ title, language, templateId? }` | `{ success, project }` | Bearer JWT | `400`, `401`, `402` | `IMPLEMENTED` in `project-sync.js` |
| `GET/PATCH/DELETE /api/projects/:id` | PATCH `{ title?, language? }` | `{ success, project }` or `{ success, deleted, id }` | Bearer JWT Owner | `401`, `403`, `404` | `IMPLEMENTED` in `project-sync.js` |
| `POST /api/media/upload-url` | `{ projectId, fileName, mimeType, sizeBytes, assetRole }` | `{ success, asset, upload: { url, key } }` | Bearer JWT Owner | `400`, `401`, `403` | `IMPLEMENTED` in `upload-client.js` |
| `PUT <signed_upload_url>` | Raw binary file + `Content-Type` | `200 OK` (R2 / Supabase Storage direct) | Signed URL | `403`, `413` | `IMPLEMENTED` in `upload-client.js` (`WAITING FOR BACKEND` live) |
| `POST /api/media/complete-upload` | `{ assetId, checksumSha256? }` | `{ success, asset }` | Bearer JWT Owner | `400`, `401`, `403`, `404` | `IMPLEMENTED` in `upload-client.js` |
| `GET/DELETE /api/media/:id` | None | `{ success, asset }` or `{ success, deleted }` | Bearer JWT Owner | `401`, `403`, `404` | `IMPLEMENTED` in `upload-client.js` |
| `POST /api/transcription` | `{ provider, language, projectId?, mediaAssetId? }` | `{ success, created, job }` | Bearer JWT Owner | `400`, `401`, `402` | `IMPLEMENTED` (Async Cloud) + Existing `/api/transcribe` (Local Dev) |
| `POST /api/translation` | `{ texts, targetLang }` | `{ success, created, job }` | Bearer JWT | `400`, `401`, `402` | `IMPLEMENTED` (Async Cloud) + Existing `/api/translate` (Local Dev) |
| `GET /api/jobs/:id` | None | `{ success, job }` | Bearer JWT Owner | `401`, `403`, `404` | `IMPLEMENTED` in `api-client.js` |
| `POST /api/jobs/:id/cancel` | Empty body | `{ success, job }` | Bearer JWT Owner | `401`, `403`, `404` | `IMPLEMENTED` in `api-client.js` |
| `GET /api/plans` | None | `{ success, plans }` | Public | `500` | `IMPLEMENTED` in `api-client.js` |
| `GET /api/billing/usage` | None | `{ success, entitlements }` | Bearer JWT | `401` | `IMPLEMENTED` in `api-client.js` |
| `POST /api/billing/checkout` / `verify` | Plan checkout / Razorpay signature payload | `{ success, checkout / verified }` | Bearer JWT | `400`, `401`, `403` | `WAITING FOR BACKEND` (Phase M live test activation) |
