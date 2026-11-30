# Gana Captions Studio — Render Deployment Guide

This guide details deployment preparation for Gana Captions Studio on [Render.com](https://render.com) using the production Dockerfile and Blueprint configuration.

> [!NOTE]
> **DEPLOYMENT STATUS: PREPARED (NOT YET DEPLOYED)**
> Live cloud resources have not been provisioned and no production settings have been modified.
> This repository contains deployment artifacts ready for independent inspection and review.

---

## 1. Architecture On Render

Render hosts two companion Starter compute services configured via `render.yaml`:
1. **Web Service (`gana-captions-studio-web`)**:
   - Runs `node backend/src/server.js`.
   - Listens on `0.0.0.0:10000`.
   - Serves both the REST API and the static frontend assets (`index.html`, `js/*`, `css/*`).
   - Liveness probe: `GET /health`.
   - `autoDeploy: false`: Prevents unintended deployments.
2. **Background Worker (`gana-captions-studio-worker`)**:
   - Runs `node backend/src/workers/worker.js`.
   - Claims and processes FFmpeg video jobs and AI transcription tasks asynchronously.
   - Cleans up ephemeral files in `os.tmpdir()` with zero permanent disk requirements.
   - `autoDeploy: false`: Prevents unintended deployments.

Cost & Safety Protections:
- `autoDeploy: false` on both services.
- `ENABLE_OPTIONAL_R2_ARCHIVE: "false"` by default (R2 credentials are not required).
- No persistent disks (`disk:`) attached; runs on Render Starter compute.
- Scratch files are ephemeral in `os.tmpdir()` with guaranteed cleanup in `finally` blocks.

---

## 2. Environment Variables Reference

| Variable | Web Service | Worker | Required? | Purpose |
| :--- | :---: | :---: | :---: | :--- |
| `NODE_ENV` | `production` | `production` | Yes | Enforces strict security & rate limits |
| `HOST` | `0.0.0.0` | — | Yes | Binds to all interfaces |
| `PORT` | `10000` | — | Yes | Default Render HTTP port |
| `DATABASE_URL` | Required | Required | Yes | Supabase PostgreSQL Connection String (Pooler port 6543) |
| `SUPABASE_URL` | Required | Required | Yes | Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Required | — | Yes | Public frontend client key |
| `SUPABASE_JWT_SECRET` | Required | — | Yes | Verifies client Bearer JWT signatures |
| `SUPABASE_SERVICE_ROLE_KEY` | Required | Required | Yes | Server-side elevated database key |
| `ALLOWED_FRONTEND_ORIGINS` | Required | — | Yes | Exact frontend URLs for CORS |
| `R2_*` | Optional | Optional | **No (Optional)** | Cloudflare R2 credentials (only if owner enables R2) |
| `GEMINI_API_KEY` | Optional | Optional | **No (Deferred)** | Google Gemini Speech/AI API Key |
| `SARVAM_API_KEY` | Optional | Optional | **No (Deferred)** | Sarvam AI Indic Speech Key |
| `GROQ_API_KEY` | Optional | Optional | **No (Deferred)** | Groq Whisper Speech Key |
| `ELEVENLABS_API_KEY`| Optional | Optional | **No (Deferred)** | ElevenLabs Voice Key |
| `GOOGLE_DRIVE_CLIENT_ID` | Optional | — | **No (BYOS)** | Google Drive OAuth Client ID for BYOS |
| `ONEDRIVE_CLIENT_ID` | Optional | — | **No (BYOS)** | Microsoft OneDrive OAuth Client ID for BYOS |
| `DROPBOX_APP_KEY` | Optional | — | **No (BYOS)** | Dropbox OAuth App Key for BYOS |

---

## 3. Deploying with Blueprint (`render.yaml`)

When you are ready to deploy to Render:
1. Connect your GitHub repository (`https://github.com/Ganeshcode-0/ganacaptionsstudio`) in the Render Dashboard.
2. Select **Blueprints** from the top menu, then click **New Blueprint Instance**.
3. Select the repository and the branch `feat/complete-application-framework`.
4. Render automatically parses `render.yaml` and provisions:
   - Web Service (`gana-captions-studio-web`)
   - Worker Service (`gana-captions-studio-worker`)
5. In the environment variables prompt, enter your database connection string and Supabase keys.
