# Gana Captions Studio — Complete Application Architecture

## 1. Executive Summary
Gana Captions Studio is a high-performance video captioning, rough cutting, and NLE export platform designed specifically for Telugu, Tenglish, and English content creators.

The architecture is built on three foundational pillars:
1. **Local-First & BYOS (Bring Your Own Storage)**: Users maintain full ownership of their media. Local files remain local in browser memory/IndexedDB. Cloud storage uses user-authorized Google Drive, OneDrive, or Dropbox. Source videos are **never permanently archived in Gana-owned cloud storage by default**.
2. **Three Completely Independent Workflows**:
   - **Workflow A (Caption Studio)**: Timeline synchronization, caption styling, multilingual transliteration, and video caption export.
   - **Workflow B (AI Rough Cut Studio)**: Independent workspace for analyzing silences/pauses, non-destructive edit decision list (EDL) review, and individual cut accept/reject.
   - **Workflow C (NLE Bridge)**: Standard file exchange (FCPXML, CMX 3600 EDL, Premiere CSV, SRT, VTT) for external editing software.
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
- **User-Authorized Cloud Storage**: Google Drive, OneDrive, and Dropbox integrations require explicit user OAuth authorization.
- **No Silent Cloud Archiving**: Gana Captions Studio does not maintain permanent video repositories for users.
- **R2 is Optional and Disabled by Default**: Cloudflare R2 is an optional enterprise adapter. It is **never required** for normal application operation, nor is it provisioned automatically.
- **Supabase Storage is for Metadata Only**: Supabase PostgreSQL holds project metadata, captions, and job state. It does not store user video archives.
- **Worker Ephemeral Staging**: Background workers stage media temporarily in `os.tmpdir()/gana-captions/` exclusively for duration of processing (e.g. extracting 16kHz mono audio WAV) and unlink all temporary files in `finally` blocks upon completion, failure, cancellation, or timeout.

---

## 3. The Three Independent Workflows

### Workflow A: Caption Studio
- **Scope**: Editing and styling subtitles, word-level timing, Telugu Unicode preservation, Tenglish transliteration, and caption video export.
- **Duration Invariant**: The source video duration is strictly preserved. Caption Studio never silently truncates or cuts video footage.
- **Isolation**: Changes in Caption Studio never mutate Rough Cut projects or NLE Bridge settings.

### Workflow B: AI Rough Cut Studio
- **Scope**: Automated silence, pause, and filler word detection.
- **Edit Decision List (EDL)**: Generates candidate cuts that are displayed for explicit creator review.
- **Accept / Reject**: Creators individually accept or reject proposed cuts. The edited duration is calculated dynamically based only on accepted cuts.
- **Promotion to Caption Studio**: If a creator wants to caption the edited rough cut, an explicit user action (`promoteToCaptionStudioProject`) creates a **brand new, distinct Caption Studio project** with the edited duration. The original Rough Cut project is never merged or altered.

### Workflow C: NLE Bridge
- **Scope**: Exporting caption tracks and cues to industry-standard external editing software formats.
- **Supported File Formats**:
  - `fcpxml`: Final Cut Pro XML standard exchange.
  - `cmx3600_edl`: CMX 3600 Edit Decision List format.
  - `premiere_csv`: Adobe Premiere Pro Marker CSV format.
  - `srt`: SubRip Subtitle file.
  - `vtt`: WebVTT subtitle track.
- **Honest Integration**: The bridge generates standard interchange files. It does **not** claim to be an installed desktop plugin for Premiere, DaVinci Resolve, or After Effects.
- **Isolation**: NLE Bridge does not own or modify rough-cut decisions.

---

## 4. Four Intentionally Deferred Features

1. **Payment Gateway Integration**: Live Razorpay/Stripe billing is deferred. Routes `/api/billing/checkout` and `/api/billing/verify` return HTTP `503` with `PAYMENT_NOT_CONFIGURED`.
2. **Login and Authentication**: Client editor operates local-first without requiring user sign-in. Cloud routes reject unauthenticated requests with HTTP `401`. Dormant backend authentication services implement Supabase Auth JWKS contracts for future enablement.
3. **Template Expansion**: Exactly the 6 built-in templates (`minimal`, `bold-stroke`, `boxed-highlight`, `retro-pop`, `neon-glow`, `cinema-sub`) are provided without artificial inflation.
4. **Private AI Provider API Keys**: No API keys are hardcoded. Providers report `NOT_CONFIGURED` until the owner supplies keys in Render environment variables.
