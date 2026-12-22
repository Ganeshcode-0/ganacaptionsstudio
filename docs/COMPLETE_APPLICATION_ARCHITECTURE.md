# Gana Captions Studio — Complete Application Architecture (Historical Snapshot)

> **Historical snapshot — not the current source of truth.** This document was written against an earlier `master` / pre-SaaS prototype and contains old implementation findings and endpoint status. It predates the current Studio V2 auth gate, central owner Google Drive OAuth and current Render backend. Do not apply its old TODOs or configuration values as current instructions. Use the current source files and the root README plus the updated deployment/configuration guides.

## 1. Executive Summary
Gana Captions Studio is a video captioning, rough cutting, and NLE export platform designed for Telugu, Tenglish, and English content creators.

The architecture enforces three foundational pillars:
1. **Local-First Default & BYOS (Bring Your Own Storage)**:
   - Canonical `STORAGE_MODE` defaults to `local-first` (validated in `backend/src/config/env.js`).
   - Browser IndexedDB & memory store user video/audio media locally by default without Gana-owned permanent video archiving.
   - Cloudflare R2 is strictly optional (`STORAGE_MODE="optional-r2"` + `ENABLE_OPTIONAL_R2_ARCHIVE="true"` + full credentials).
   - Supabase Storage is **strictly blocked from receiving source videos**; Supabase PostgreSQL stores metadata only.
   - Server-side temporary FFmpeg scratch files are isolated in `os.tmpdir()/gana-captions/` and deleted in `finally` blocks across all exit paths (completion, failure, cancellation, timeout).
   - Google Drive / OneDrive / Dropbox BYOS OAuth URL construction uses server-side single-use CSRF states; connection completion returns HTTP `501 BYOS_OAUTH_DEFERRED_PENDING_AUTH` until Gana user identity & encrypted vaults are enabled.
2. **Three Completely Independent Workflows**:
   - **Workflow A (Caption Studio)**: Dedicated frontend (`#workspaceCaptionStudio`) and backend (`CaptionStudioService`) for timeline synchronization, 6 templates, multilingual transliteration, and video export. Preserves source duration.
   - **Workflow B (AI Rough Cut Studio)**: Dedicated frontend (`#workspaceRoughCut` with local Web Audio PCM silence detection) and backend (`RoughCutStudioService` with FFmpeg `silencedetect` against verified owned `assetId`s). Candidate cuts start unaccepted (`accepted: false`), overlapping intervals merge via interval union, state hydrates from PostgreSQL `editor_state_json`, and promotion creates a **new** Caption Studio project.
   - **Workflow C (NLE Bridge)**: Dedicated frontend (`#workspaceNleBridge`) and backend (`NleBridgeService.exportCaptions`) generating SRT, WebVTT, FCPXML, and Premiere Pro Comment Marker CSV. Strictly separates subtitle interchange from CMX 3600 EDL (which belongs solely to Rough Cut Studio).
3. **Four Intentionally Deferred Features**: Payment processing, user registration/login, template count expansion, and private AI API keys remain deferred with explicit honest boundaries.

---

## 2. Capability Matrix: Usable Frontend vs Backend-Only / Deferred

| Feature / Workflow | Usable in Frontend Today (Local-First) | Backend Service & HTTP API Status |
| :--- | :--- | :--- |
| **Caption Studio (Workflow A)** | **Active**: IndexedDB storage, 6 caption templates, Telugu/Tenglish/English switching, timeline editing, MediaRecorder export | **Implemented**: `CaptionStudioService`, `/api/projects`, `/api/nle-bridge/export` |
| **AI Rough Cut Studio (Workflow B)** | **Active (Local Audio Analysis)**: `#workspaceRoughCut` scans local video/audio files via Web Audio API PCM, lets user accept/reject cuts, computes interval union duration, exports CMX 3600 EDL, promotes to new Caption project | **Implemented (Auth-Gated)**: `RoughCutStudioService`, PostgreSQL `editor_state_json` hydration, `/api/rough-cut/*`, real FFmpeg `silencedetect` against verified owned `assetId`s (blocks arbitrary paths/URLs) |
| **NLE Bridge (Workflow C)** | **Active (Interchange Files)**: `#workspaceNleBridge` exports SRT, WebVTT, FCPXML, and Premiere Marker CSV (Comment Markers only) from any Caption project | **Implemented**: `/api/nle-bridge/export` (caption interchange only; rejects CMX 3600 EDL) |
| **Gana Account Login & Cloud Sync** | **Deferred**: UI displays `AUTH_DEFERRED` status and provides working **Continue Offline** path; no fake sessions | **Deferred (`501 AUTH_DEFERRED`)**: `/api/auth/register` & `/api/auth/login` return HTTP 501; dormant `AuthService` preserved |
| **BYOS Personal Drives (Drive/OneDrive/Dropbox)** | **Deferred**: Settings honestly shows `OAuth Deferred Pending Auth`; zero tokens in `localStorage` | **Scaffolded / Deferred (`501 BYOS_OAUTH_DEFERRED_PENDING_AUTH`)**: `/api/storage/byos/auth-url` issues URLs + server CSRF states; `/connect` returns 501; rejects direct token injection |
| **AI Speech Transcription Providers** | **Waiting for Keys**: UI allows manual captions / SRT import cleanly | **Implemented (Key-Gated)**: Gemini, Sarvam, Groq, ElevenLabs adapters report `NOT_CONFIGURED` until owner adds env keys |
| **Billing / Subscriptions** | **Deferred**: Free local studio active | **Deferred (`503 PAYMENT_NOT_CONFIGURED`)**: Checkout/verify disabled; webhook verifier & quota ledger implemented |
