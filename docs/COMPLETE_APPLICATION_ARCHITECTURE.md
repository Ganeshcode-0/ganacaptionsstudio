# Gana Captions Studio — Complete Application Architecture

## 1. Executive Summary
Gana Captions Studio is a high-performance video captioning, rough cutting, and NLE export platform designed specifically for Telugu, Tenglish, and English content creators.

The architecture is built on three foundational pillars:
1. **Local-First & BYOS (Bring Your Own Storage)**:
   - Users maintain full ownership of their media.
   - Local files remain local in browser memory/IndexedDB.
   - Cloud storage uses user-authorized Google Drive, OneDrive, or Dropbox via valid OAuth 2.0 authorization code exchange with CSRF protection. Direct access token injection is strictly rejected.
   - Source videos are **never permanently archived in Gana-owned cloud storage by default**.
   - Cloudflare R2 is strictly optional and disabled by default (`ENABLE_OPTIONAL_R2_ARCHIVE="false"`).
   - Supabase Storage is **strictly restricted to database metadata and never stores video archives**.
2. **Three Completely Independent Workflows**:
   - **Workflow A (Caption Studio)**: Timeline synchronization, caption styling, multilingual transliteration, and video caption export. Preserves source video duration.
   - **Workflow B (AI Rough Cut Studio)**: Independent workspace for analyzing silences/pauses via real FFmpeg `silencedetect`, candidate cuts unaccepted by default, non-destructive edit decision list (CMX 3600 EDL) review, individual cut accept/reject, interval union duration calculation (preventing double-counting overlapping cuts), and persistence in `projectRepo` across restarts.
   - **Workflow C (NLE Bridge)**: Standard file exchange (FCPXML, CMX 3600 EDL, Premiere Markers CSV, SRT, VTT) for external editing software. Cleanly separates subtitle tracks from rough-cut edit decisions.
3. **Four Intentionally Deferred Features**: Payment processing, user login/registration activation, template count inflation, and private AI API keys remain deferred with clean, honest boundaries.

```
+-------------------------------------------------------------------------------+
|                             CLIENT / FRONTEND                                 |
|  - Local-first IndexedDB (localDB / appStore)                                 |
|  - Web Audio API (PCM sample extraction, real waveform rendering)             |
|  - MediaPipe Person Masking (video over caption layering)                     |
|  - 6 Built-in Cinematic Caption Templates (minimal, bold-stroke, etc.)        |
|  - Three Independent Workflows: Caption Studio, Rough Cut Studio, NLE Bridge  |
|  - BYOS Connection Manager: Local, Google Drive, OneDrive, Dropbox            |
+-------------------------------------------------------------------------------+
                                    |
                    REST / Signed HTTP / WebSocket
                                    v
+-------------------------------------------------------------------------------+
|                       RENDER WEB SERVICE (Node.js 20)                         |
|  - Server Composition Root: backend/src/server.js                             |
|  - HTTP Router & Middleware: backend/src/app.js                               |
|  - Health Probes: GET /health, GET /ready                                     |
|  - Public Config: GET /api/public-config (reports BYOS & Provider truth)      |
|  - Ownership Repositories: PostgresProjectRepository (IDOR-guarded)          |
|  - BYOS Manager: ByosProviderManager (truthful NOT_CONFIGURED/CONNECT_REQUIRED)|
|  - Optional Enterprise R2 Adapter: Disabled by default                        |
|  - In-process Worker Pool & Graceful Shutdown Orchestrator                   |
+-------------------------------------------------------------------------------+
               |                                            |
               v                                            v
+-----------------------------+             +-------------------------------+
|   RENDER BACKGROUND WORKER   |             |   DATABASE & METADATA         |
| - node backend/src/workers/  |             | - Supabase PostgreSQL 17      |
|   worker.js                  |             |   (Holds metadata, NOT video  |
| - Claims jobs via FOR UPDATE |             |    archives; Pooler port 6543)|
|   SKIP LOCKED                |             | - Ephemeral Worker Staging:   |
| - FFmpeg/FFprobe Pipeline    |             |   os.tmpdir()/gana-captions/  |
| - Automatic Temp Cleanup     |             |   (Guaranteed unlink in       |
|   (Zero permanent retention) |             |    finally blocks)            |
+-----------------------------+             +-------------------------------+
```

---

## 2. Storage Architecture: BYOS (Bring Your Own Storage)

### 2.1 Core Rules
- **Local Files Stay Local**: When working in local mode, media files reside exclusively in browser memory and IndexedDB.
- **User-Authorized Cloud Storage**: Google Drive, OneDrive, and Dropbox integrations require explicit user OAuth authorization (`getAuthorizationUrl` and `exchangeAuthorizationCode`). Direct access token submission is strictly rejected with `ValidationError`.
- **Honest Connection State**: While user authentication is deferred, validated OAuth codes report `BYOS_OAUTH_DEFERRED_PENDING_AUTH` rather than fabricating persistent token vaults without user identity ownership.
- **No Video Storage in Supabase**: Supabase PostgreSQL holds project metadata, captions, and job state. The media upload endpoint strictly blocks targeting Supabase Storage with `SUPABASE_VIDEO_STORAGE_BLOCKED`.
- **R2 is Optional and Disabled by Default**: Cloudflare R2 is an optional enterprise archive adapter. It is **never required** for normal application operation. `ENABLE_OPTIONAL_R2_ARCHIVE` defaults to `"false"`.
- **Worker Ephemeral Staging**: Background workers stage media temporarily in `os.tmpdir()/gana-captions/` exclusively for duration of processing (e.g. extracting 16kHz mono audio WAV or analyzing silence) and unlink all temporary files in `finally` blocks upon completion, failure, cancellation, or timeout.

---

## 3. The Three Independent Workflows

### Workflow A: Caption Studio
- **Scope**: Editing and styling subtitles, word-level timing, Telugu Unicode preservation, Tenglish transliteration, and caption video export.
- **Duration Invariant**: The source video duration is strictly preserved. Caption Studio never silently truncates or cuts video footage.
- **Isolation**: Changes in Caption Studio never mutate Rough Cut projects or NLE Bridge settings.

### Workflow B: AI Rough Cut Studio
- **Scope**: Non-destructive audio/video silence, pause, and dead-air detection and timeline editing.
- **Real FFmpeg Media Analysis**: `mediaTools.detectSilence(mediaInput, options)` executes `ffmpeg -af silencedetect=noise=-30dB:d=0.5 -f null -` against the media file and parses `silence_start` and `silence_end` timestamps from stderr.
- **Candidate Cuts Unaccepted by Default**: All candidate cuts are generated with `accepted: false`. Creators must explicitly review each cut.
- **Interval Union Duration Calculation**: When multiple cuts are accepted, overlapping or adjacent intervals are merged via an interval union algorithm, preventing double-counting.
- **Repository Persistence**: Rough cut projects, proposed cuts, and user review decisions are persisted in `PostgresProjectRepository` / `InMemoryProjectRepository` and survive server restarts.
- **Promotion to Caption Studio**: If a creator wants to caption the edited rough cut, an explicit user action (`promoteToCaptionStudioProject`) creates a **brand new, distinct Caption Studio project** with the edited duration. The original Rough Cut project is never merged or altered.

### Workflow C: NLE Bridge
- **Scope**: Exporting caption tracks and edit decisions to industry-standard external editing software formats.
- **Supported File Formats**:
  - `fcpxml`: Final Cut Pro XML standard subtitle titles.
  - `premiere_marker_csv`: Adobe Premiere Pro Marker CSV format (explicitly designated as timeline comments, not native closed caption tracks).
  - `srt`: SubRip Subtitle file.
  - `vtt`: WebVTT subtitle track.
  - `cmx3600_edl`: CMX 3600 Edit Decision List format for Rough Cut edit decisions (cleanly separated via `exportEdl`).
- **Honest Integration**: The bridge generates standard interchange files. It does **not** claim to be an installed desktop plugin for Premiere, DaVinci Resolve, or After Effects.
- **Isolation**: NLE Bridge does not own or modify rough-cut decisions.

---

## 4. Four Intentionally Deferred Features

1. **Payment Gateway Integration**: Live Razorpay/Stripe billing is deferred. Routes `/api/billing/checkout` and `/api/billing/verify` return HTTP `503` with `PAYMENT_NOT_CONFIGURED`.
2. **Login and Authentication**: Client editor operates local-first without requiring user sign-in. HTTP routes `/api/auth/register` and `/api/auth/login` return HTTP `501` with `AUTH_DEFERRED`. Dormant backend authentication services implement Supabase Auth JWKS contracts for future enablement.
3. **Template Expansion**: Exactly the 6 built-in templates (`minimal`, `bold-stroke`, `boxed-highlight`, `retro-pop`, `neon-glow`, `cinema-sub`) are provided without artificial inflation.
4. **Private AI Provider API Keys**: No API keys are hardcoded. Providers report `NOT_CONFIGURED` until the owner supplies keys in Render environment variables.
