# Gana Captions Studio — Render Deployment Guide

This guide walks you through deploying Gana Captions Studio on [Render.com](https://render.com) using the production Dockerfile and Blueprint configuration.

---

## 1. Architecture On Render

Render hosts two companion services configured via `render.yaml`:
1. **Web Service (`gana-captions-studio-web`)**:
   - Runs `node backend/src/server.js`.
   - Listens on `0.0.0.0:10000`.
   - Serves both the REST API and the static frontend assets (`index.html`, `js/*`, `css/*`).
   - Liveness probe: `GET /health`.
2. **Background Worker (`gana-captions-studio-worker`)**:
   - Runs `node backend/src/workers/worker.js`.
   - Claims and processes FFmpeg video jobs and AI transcription tasks asynchronously.

---

## 2. Deploying with Blueprint (`render.yaml`)

1. Connect your GitHub repository (`https://github.com/Ganeshcode-0/ganacaptionsstudio`) in the Render Dashboard.
2. Select **Blueprints** from the top menu, then click **New Blueprint Instance**.
3. Select the repository and the branch `feat/complete-application-framework` (or merged main branch).
4. Render automatically parses `render.yaml` and provisions:
   - Web Service (`gana-captions-studio-web`)
   - Worker Service (`gana-captions-studio-worker`)
5. In the environment variables prompt, enter your real secrets (detailed below).

---

## 3. Environment Variables Reference

| Variable | Web Service | Worker | Purpose | Example |
| :--- | :---: | :---: | :--- | :--- |
| `NODE_ENV` | `production` | `production` | Enforces strict security & rate limits | `production` |
| `HOST` | `0.0.0.0` | — | Binds to all interfaces | `0.0.0.0` |
| `PORT` | `10000` | — | Default Render HTTP port | `10000` |
| `DATABASE_URL` | Required | Required | Supabase PostgreSQL Connection String | `postgresql://postgres.bjclzgplwieezifzvhkl:...@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require` |
| `SUPABASE_URL` | Required | Required | Supabase project URL | `https://bjclzgplwieezifzvhkl.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Required | — | Public frontend client key | `sb_publishable_...` |
| `SUPABASE_JWT_SECRET` | Required | — | Verifies client Bearer JWT signatures | `your_supabase_jwt_secret` |
| `SUPABASE_SERVICE_ROLE_KEY` | Required | Required | Server-side elevated database key | `sb_secret_...` |
| `R2_ACCOUNT_ID` | Required | Required | Cloudflare account ID | `abc123def456` |
| `R2_ACCESS_KEY_ID` | Required | Required | Cloudflare R2 access key | `r2_access_key` |
| `R2_SECRET_ACCESS_KEY` | Required | Required | Cloudflare R2 secret key | `r2_secret_key` |
| `R2_BUCKET_MEDIA` | `gana-media-private` | `gana-media-private` | Private video/audio bucket | `gana-media-private` |
| `R2_BUCKET_EXPORTS` | `gana-exports-private` | `gana-exports-private` | Private export video bucket | `gana-exports-private` |
| `R2_ENDPOINT` | Required | Required | S3 endpoint URL | `https://abc123def456.r2.cloudflarestorage.com` |
| `ALLOWED_FRONTEND_ORIGINS` | Required | — | Exact frontend URLs (CORS) | `https://ganacaptionsstudio.onrender.com` |
| `GEMINI_API_KEY` | Optional | Optional | Google Gemini Speech/AI API Key | *(Leave blank until configured)* |
| `SARVAM_API_KEY` | Optional | Optional | Sarvam AI Indic Speech Key | *(Leave blank until configured)* |
| `GROQ_API_KEY` | Optional | Optional | Groq Whisper Speech Key | *(Leave blank until configured)* |
| `ELEVENLABS_API_KEY`| Optional | Optional | ElevenLabs Voice Key | *(Leave blank until configured)* |

---

## 4. Manual Deployment (Alternative Without Blueprint)

If deploying manually without `render.yaml`:
1. **Web Service**:
   - Environment: `Docker`
   - Dockerfile Path: `./Dockerfile`
   - Plan: `Starter`
   - Health Check Path: `/health`
   - Start Command: Default (`node backend/src/server.js`)
2. **Background Worker**:
   - Environment: `Docker`
   - Dockerfile Path: `./Dockerfile`
   - Plan: `Starter`
   - Start Command: `node backend/src/workers/worker.js`
