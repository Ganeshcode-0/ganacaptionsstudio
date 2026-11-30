# Gana Captions Studio — Complete Application Architecture

## 1. Executive Summary
Gana Captions Studio is a high-performance Telugu, Tenglish, and English video captioning and editing platform. The application is architected with a **local-first client foundation** that operates seamlessly in the browser, complemented by a **cloud-ready Node.js backend runtime** prepared for deployment on Render.com with Supabase PostgreSQL and Cloudflare R2 media storage.

```
+-------------------------------------------------------------------------------+
|                             CLIENT / FRONTEND                                 |
|  - Vanilla ES6+ SPA (index.html, css/*, js/*)                                 |
|  - Local-first IndexedDB (localDB / appStore)                                 |
|  - Web Audio API (PCM sample extraction, real waveform rendering)             |
|  - MediaPipe Person Masking (video over caption layering)                     |
|  - 6 Built-in Cinematic Caption Templates                                     |
|  - Client Modules: api-client, auth, cloud-ui, dashboard, project-sync,       |
|    upload-client, editor, timeline, transcription, transliteration, export    |
+-------------------------------------------------------------------------------+
                                    |
                    REST / Signed HTTP / WebSocket
                                    v
+-------------------------------------------------------------------------------+
|                       RENDER WEB SERVICE (Node.js 20)                         |
|  - Server Composition Root: backend/src/server.js                             |
|  - HTTP Router & Middleware: backend/src/app.js                               |
|  - Health Probes: GET /health, GET /ready                                     |
|  - Public Config: GET /api/public-config                                      |
|  - Static Frontend Serving (co-located or CORS-separated)                     |
|  - Ownership-Enforcing Repositories (PostgresProjectRepository)               |
|  - Pure Node Crypto AWS4 Presigned URL Generator (R2StorageAdapter)           |
|  - In-process Worker Pool & Graceful Shutdown Orchestrator                   |
+-------------------------------------------------------------------------------+
               |                                            |
               v                                            v
+-----------------------------+             +-------------------------------+
|   RENDER BACKGROUND WORKER   |             |   DATABASE & CLOUD STORAGE     |
| - node backend/src/workers/  |             | - Supabase PostgreSQL 17      |
|   worker.js                  |             |   (Pooler port 6543, SSL)    |
| - Claims jobs via FOR UPDATE |             | - Cloudflare R2 Media Buckets |
|   SKIP LOCKED                |             |   (gana-media-private)        |
| - FFmpeg/FFprobe Pipeline    |             | - Supabase Auth (ES256 JWKS)  |
| - AI Speech Dispatcher       |             +-------------------------------+
+-----------------------------+
```

---

## 2. Architectural Boundaries & System Components

### 2.1 Frontend Architecture (`js/`)
- **Local-First Editor**: The client functions 100% offline using IndexedDB (`db.js`) and in-memory application store (`store.js`). Video files and audio tracks are loaded directly into browser memory without requiring immediate cloud uploads.
- **Telugu Script & Transliteration Engine** (`js/transliteration.js`): Preserves genuine Unicode Telugu glyphs, prevents character corruption during caption re-chunking, and supports bidirectional Telugu-to-Tenglish phonetic transliteration.
- **Waveform & Timeline Engine** (`js/timeline.js`): Decodes real PCM audio data using the Web Audio API, generates normalized waveform peak buckets, and keeps playhead position synchronized with active subtitle cues.
- **Built-in Templates** (`js/templates.js`): Exposes the exact six built-in cinematic caption styles (`minimal`, `bold-stroke`, `boxed-highlight`, `retro-pop`, `neon-glow`, `cinema-sub`) without inflated counts or stub entries.
- **Export Engine** (`js/export.js`): High-speed client-side canvas-to-video recording via `MediaRecorder` with real progress events and honest capability reporting.

### 2.2 Backend Application Runtime (`backend/src/`)
- **Composition Root** (`backend/src/server.js`): Validates environment variables, initializes PostgreSQL connection pool, registers AI providers, configures storage adapters, spins up background workers, binds HTTP listeners, and orchestrates graceful shutdown on SIGTERM/SIGINT.
- **Unified App Router** (`backend/src/app.js`): Strict CORS verification, rate limiting, request tracing (`X-Request-Id`), JSON body limits, public routes (`/health`, `/ready`, `/api/public-config`), static asset serving, and authenticated route protection.
- **Ownership Repository Pattern** (`backend/src/repositories/project-repository.js`): Enforces authenticated `user_id` ownership across all queries using parameterized SQL, eliminating horizontal privilege escalation (IDOR) even if database RLS is bypassed by service roles.
- **PostgreSQL Job Queue** (`backend/src/queue/postgres-queue.js`): High-concurrency job dispatcher using `SELECT ... FOR UPDATE SKIP LOCKED`, heartbeats, crash lease recovery, and state machine transition validation.
- **FFmpeg Processing Pipeline** (`backend/src/media/ffmpeg-pipeline.js`): Subprocess execution wrapper with hard timeouts, SIGTERM/SIGKILL escalation, container validation, audio extraction to 16kHz mono WAV, and guaranteed temporary file cleanup.
- **Storage Subsystem** (`backend/src/storage/r2.storage.js`): Zero-dependency AWS4-HMAC-SHA256 presigned URL generator for Cloudflare R2 private bucket uploads and downloads.

---

## 3. Four Explicitly Deferred Product Areas

To maintain clear separation between core framework readiness and owner credentials, four areas are intentionally deferred with clean interfaces:

1. **Payment Gateway Integration**:
   - Live Razorpay/Stripe processing is intentionally disabled.
   - `/api/billing/checkout` and `/api/billing/verify` return HTTP `503 Service Unavailable` with error code `PAYMENT_NOT_CONFIGURED`.
   - Webhook verifier and usage ledger architecture are implemented and unit-tested in isolation without live keys.

2. **Login and Authentication**:
   - Client editor remains local-first and functional without logging in.
   - Cloud routes requiring authenticated ownership (`/api/projects`, `/api/media`, `/api/transcription`) safely reject unauthenticated requests with HTTP `401 AUTHENTICATION_REQUIRED`.
   - Supabase Auth JWKS ES256 / HS256 validation middleware is fully wired and ready to accept JWTs once authentication UI is enabled.

3. **Template Development & Expansion**:
   - The six built-in templates (`minimal`, `bold-stroke`, `boxed-highlight`, `retro-pop`, `neon-glow`, `cinema-sub`) are preserved exactly.
   - No mock templates, fake styles, or count inflations have been introduced.

4. **Private AI Provider API Keys**:
   - No private keys are hardcoded in repository files.
   - When API keys (`GEMINI_API_KEY`, `SARVAM_API_KEY`, `GROQ_API_KEY`, `ELEVENLABS_API_KEY`) are missing, the server reports status as `NOT_CONFIGURED` via `GET /api/public-config`.
   - Once the owner enters keys into Render environment variables, the provider registry dynamically activates each provider without code changes.

---

## 4. Security & Compliance Posture
- **Zero Secret Leakage**: Scanning tests verify that no private keys, passwords, or service role credentials exist in frontend code or Git history.
- **Strict CORS Policy**: Disallows wildcard `*` origins in production; explicitly requires exact allowed origins.
- **Parameterization**: 100% of database queries use parameterized SQL `$1, $2` to eliminate SQL injection vulnerabilities.
- **Buffer Sanitization**: Media buffer sniffers verify MP4/WAV/SVG byte signatures before processing.
