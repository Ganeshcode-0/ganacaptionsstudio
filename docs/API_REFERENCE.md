# Gana Captions Studio — Complete API Reference

This document provides the definitive HTTP API specification for Gana Captions Studio backend services.

## Common Headers

| Header | Description | Required | Example |
| :--- | :--- | :--- | :--- |
| `Content-Type` | MIME type of request body | For POST/PATCH | `application/json` |
| `Authorization` | Bearer JWT from Supabase Auth | Protected routes | `Bearer eyJhbGci...` |
| `X-Request-Id` | Unique client request identifier | Optional (echoed in response) | `550e8400-e29b-41d4-a716-446655440000` |
| `Idempotency-Key`| Prevents duplicate queue jobs | Optional | `tx:user123:req456` |

---

## 1. System Health & Public Config

### `GET /health`
Liveness probe used by Render load balancer.
- **Auth**: None (Public)
- **Response `200 OK`**:
```json
{
  "ok": true,
  "status": "alive",
  "requestId": "uuid"
}
```

### `GET /ready`
Readiness probe evaluating downstream dependencies.
- **Auth**: None (Public)
- **Response `200 OK` or `503 Service Unavailable`**:
```json
{
  "ok": true,
  "checks": {
    "authConfigured": true,
    "databaseConfigured": true,
    "storageReady": true,
    "queueReady": true,
    "providersReady": true
  },
  "requestId": "uuid"
}
```

### `GET /api/public-config`
Exposes non-sensitive public runtime settings to the frontend.
- **Auth**: None (Public)
- **Response `200 OK`**:
```json
{
  "success": true,
  "supabaseUrl": "https://bjclzgplwieezifzvhkl.supabase.co",
  "supabasePublishableKey": "sb_publishable_...",
  "razorpayMode": "test",
  "providers": {
    "gemini": { "configured": false, "status": "NOT_CONFIGURED" },
    "sarvam": { "configured": false, "status": "NOT_CONFIGURED" },
    "groq": { "configured": false, "status": "NOT_CONFIGURED" },
    "elevenlabs": { "configured": false, "status": "NOT_CONFIGURED" }
  },
  "storage": {
    "mode": "byos",
    "localFirst": true,
    "r2Configured": false,
    "byosProviders": {
      "google-drive": { "configured": false, "connected": false, "status": "NOT_CONFIGURED" },
      "onedrive": { "configured": false, "connected": false, "status": "NOT_CONFIGURED" },
      "dropbox": { "configured": false, "connected": false, "status": "NOT_CONFIGURED" }
    }
  }
}
```

---

## 2. Storage & BYOS Routes (`/api/storage/byos`)

### `GET /api/storage/byos/status`
Returns connection status for user-authorized cloud storage providers.
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**:
```json
{
  "success": true,
  "mode": "byos",
  "providers": {
    "google-drive": { "configured": true, "connected": false, "status": "CONNECT_REQUIRED", "message": "User authorization required. Connect your personal google-drive account." },
    "onedrive": { "configured": false, "connected": false, "status": "NOT_CONFIGURED", "message": "onedrive integration is not configured on this server." },
    "dropbox": { "configured": false, "connected": false, "status": "NOT_CONFIGURED", "message": "dropbox integration is not configured on this server." }
  }
}
```

### `GET /api/storage/byos/auth-url`
Constructs standard OAuth 2.0 authorization URL with scopes and server-issued single-use CSRF state parameter. Returns HTTP `501 NOT_CONFIGURED` if provider OAuth credentials are absent on server.
- **Headers**: `Authorization: Bearer <token>`
- **Query Params**: `provider` (e.g. `google-drive`), `redirectUri`
- **Response `200 OK`**:
```json
{
  "success": true,
  "provider": "google-drive",
  "status": "AUTHORIZATION_URL_READY",
  "oauthOperational": false,
  "state": "<server-issued-csrf-nonce>",
  "authorizationUrl": "https://accounts.google.com/o/oauth2/v2/auth?client_id=...&state=..."
}
```

### `POST /api/storage/byos/connect`
Validates authorization code and single-use server-issued CSRF state.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
```json
{
  "provider": "google-drive",
  "code": "auth_code_from_provider",
  "state": "<server-issued-csrf-nonce>"
}
```
- **Security Rules**:
  - Supplying direct tokens (`accessToken`, `refreshToken`, `token`) is strictly rejected with HTTP `400`.
  - CSRF state is validated against the server's single-use registry (never by comparing caller-supplied values).
- **Response `501 Not Implemented`**:
```json
{
  "success": false,
  "error": {
    "code": "BYOS_OAUTH_DEFERRED_PENDING_AUTH",
    "provider": "google-drive",
    "status": "BYOS_OAUTH_DEFERRED_PENDING_AUTH",
    "message": "BYOS OAuth connection for google-drive is not yet operational. Server-side credential exchange and vault persistence are intentionally deferred pending Gana user identity ownership. Continue using local-first browser storage."
  }
}
```

### `POST /api/storage/byos/disconnect`
Revokes user authorization grant.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**: `{ "provider": "google-drive" }`
- **Response `200 OK`**: `{ "success": true, "status": { "provider": "google-drive", "disconnected": true, "status": "CONNECT_REQUIRED" } }`

---

## 3. Media Upload & Storage Invariants (`/api/media`)

### `POST /api/media/upload-url`
Generates a signed upload URL for optional cloud archiving.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
```json
{
  "projectId": "proj-uuid",
  "fileName": "raw_take.mp4",
  "mimeType": "video/mp4",
  "sizeBytes": 1048576,
  "assetRole": "source_video"
}
```
- **BYOS Local-First Mode (Default)**: If R2 archive is not enabled, returns HTTP `400`:
```json
{
  "success": false,
  "error": {
    "code": "BYOS_LOCAL_FIRST_MODE",
    "message": "Direct cloud upload URL is disabled in BYOS local-first mode. Source media is kept locally or in your personal cloud storage (Google Drive / OneDrive / Dropbox). R2 video archiving is optional and currently disabled."
  }
}
```
- **Supabase Storage Invariant**: If storage adapter is Supabase Storage, returns HTTP `400`:
```json
{
  "success": false,
  "error": {
    "code": "SUPABASE_VIDEO_STORAGE_BLOCKED",
    "message": "Supabase Storage is restricted to database metadata. Storing source video archives in Supabase is strictly disallowed by architecture."
  }
}
```

---

## 4. Workflow A: Caption Studio (`/api/projects`)

### `GET /api/projects`
List projects owned by the authenticated user with safe pagination.
- **Headers**: `Authorization: Bearer <token>`
- **Query Params**: `limit` (default 20), `offset` (default 0)
- **Response `200 OK`**: `{ "success": true, "projects": [ ... ], "pagination": { "limit": 20, "offset": 0 } }`

### `POST /api/projects`
Create a new Caption Studio project record.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**: `{ "title": "Telugu Reel", "language": "te", "templateId": "bold-stroke" }`
- **Response `201 Created`**: `{ "success": true, "project": { ... } }`

### `GET /api/projects/:id`
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "project": { ... } }`

### `PATCH /api/projects/:id`
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**: `{ "title": "Updated Title", "templateId": "neon-glow" }`
- **Response `200 OK`**: `{ "success": true, "project": { ... } }`

### `DELETE /api/projects/:id`
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "deleted": true, "id": "proj-uuid" }`

---

## 5. Workflow B: AI Rough Cut Studio (`/api/rough-cut`)

### `POST /api/rough-cut/projects`
Create an independent Rough Cut Studio workspace for analyzing video footage. Persisted in project repository across restarts.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
```json
{
  "sourceMediaId": "media-asset-id",
  "sourceDurationSec": 60.0,
  "title": "Podcast Episode 1 - Raw Takes"
}
```
- **Response `201 Created`**:
```json
{
  "success": true,
  "project": {
    "id": "rough-cut-uuid",
    "workflowType": "rough_cut",
    "sourceDurationSec": 60.0,
    "status": "analyzed",
    "proposedCuts": []
  }
}
```

### `POST /api/rough-cut/analyze`
Executes real FFmpeg silence analysis (`silencedetect=noise=-30dB:d=0.5`) strictly against an owned project `assetId`.
- **Security Rule**: Client-provided file paths (`mediaInput`, `filePath`), remote URLs (`url`, `mediaUrl`), raw `objectKey` values, and foreign-user assets are strictly rejected (`400`/`403`).
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
```json
{
  "roughCutId": "rough-cut-uuid",
  "assetId": "owned-media-asset-uuid",
  "options": {
    "noiseThresholdDb": -30,
    "minDurationSec": 0.5
  }
}
```
- **Response `200 OK`**: `{ "success": true, "project": { ... "proposedCuts": [ ... ] } }`

### `POST /api/rough-cut/detect-silence`
Generates candidate silence/pause cuts non-destructively. All cuts start with `accepted: false`. Enforces interval bounds (`startSec >= 0`, `startSec < endSec <= sourceDurationSec`).
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
```json
{
  "roughCutId": "rough-cut-uuid",
  "silenceRanges": [
    { "startSec": 10.0, "endSec": 15.0, "reason": "long_pause" },
    { "startSec": 25.0, "endSec": 28.0, "reason": "mic_silence" }
  ]
}
```
- **Response `200 OK`**: `{ "success": true, "project": { ... "proposedCuts": [ ... ] } }`

### `PATCH /api/rough-cut/:id/cuts/:cutId`
Reviews a specific cut decision (accept or reject). Persists decision in database and calculates edited duration via interval union (no double-counting overlapping cuts).
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**: `{ "accepted": true }`
- **Response `200 OK`**:
```json
{
  "success": true,
  "decision": {
    "cutId": "cut_1_abc123",
    "accepted": true,
    "editedDurationSec": 55.0
  }
}
```

### `GET /api/rough-cut/:id/edl`
Exports the non-destructive CMX 3600 Edit Decision List (EDL) for accepted cuts.
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**:
```json
{
  "success": true,
  "edl": {
    "edlType": "CMX_3600_EDL",
    "roughCutId": "rough-cut-uuid",
    "sourceDurationSec": 60.0,
    "editedDurationSec": 55.0,
    "totalCuts": 2,
    "appliedCutsCount": 1,
    "cuts": [ ... ]
  }
}
```

### `POST /api/rough-cut/:id/promote`
Explicit user action that creates a **brand new, distinct Caption Studio project** from the approved rough cut without altering the original rough cut project.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**: `{ "newTitle": "Podcast Episode 1 (Captions Edit)" }`
- **Response `201 Created`**:
```json
{
  "success": true,
  "promoted": true,
  "sourceRoughCutId": "rough-cut-uuid",
  "captionProject": {
    "id": "new-caption-proj-uuid",
    "title": "Podcast Episode 1 (Captions Edit)",
    "editorState": {
      "originRoughCutId": "rough-cut-uuid",
      "durationSec": 55.0,
      "isRoughCutPromotion": true
    }
  }
}
```

### `GET /api/rough-cut/capabilities`
Reports honest transcription backend availability (`whisper-cpp` binary/model presence + owner-configured cloud ASR providers; never returns fake capability or keys).

### `POST /api/rough-cut/analyze-intelligence`
Runs the 7-module Rough Cut Intelligence suite against a structured transcript (or owned R2 media asset when `whisper.cpp`/provider key is configured).
- **Security**: Rejects arbitrary client `filePath`, `objectKey`, `url`, or `mediaUrl` inputs (`400 VALIDATION_ERROR`). Returns `501 TRANSCRIPTION_UNAVAILABLE` if audio transcription is requested without configured local `whisper.cpp` or ASR keys.

### `POST /api/rough-cut/:id/suggestions/:suggestionId/review`
Accepts (`accepted`), rejects (`rejected`), resets (`pending`), or trims (`adjusted` with `adjustedStartSec`, `adjustedEndSec`) an individual suggestion, pushing an atomic snapshot to `undoStack`.

### `POST /api/rough-cut/:id/bulk-review`
Bulk-updates suggestions matching `analysisType` (`repeated_take`, `filler_disfluency`, `long_pause`, etc.) in a single undoable operation.

### `POST /api/rough-cut/:id/undo` & `POST /api/rough-cut/:id/redo`
Steps backward/forward through review history and returns recomputed `keepRanges` and `editedDurationSec`.

### `GET /api/rough-cut/:id/timeline`
Returns merged `keepRanges`, `cutQualityWarnings`, `editedDurationSec`, `remappedCaptions`, unified `timelineDocument`, `compositingPlan`, and OpenTimelineIO (`Timeline.1`) JSON.

### `POST /api/rough-cut/:id/script-match` & `POST /api/rough-cut/:id/script-match/override`
Attaches a planned script document (`scriptText`), aligns it against the recording's time-aligned transcript, flags missing/extra/reordered sections without auto-cutting improvisation, compares alternate takes, and supports manual reassignment of uncertain matches.

### `POST /api/rough-cut/:id/media`
Registers a creator-selected gallery asset (video, image, or audio) in `timelineDocument.mediaLibrary` with local-first metadata (rejects arbitrary local filesystem paths or URLs).

### `POST /api/rough-cut/:id/timeline-op`
Executes validated non-destructive manual operations on the unified `timelineDocument` (`split_clip`, `trim_clip`, `move_clip`, `duplicate_clip`, `delete_clip`, `ripple_delete_clip`, `add_overlay_clip`, `update_clip_transform`, `update_clip_audio`, `apply_jump_cut_cover`, `add_marker`, `remove_marker`, `update_track_state`, `add_track`) with full Undo/Redo snapshots.

### `POST /api/rough-cut/:id/render`
Compiles approved `keepRanges` OR the multi-track compositing plan (`V1` punch-in zoom/pan, `V2`/`V3` B-roll overlays, `A1`/`A2` mixed audio) via FFmpeg H.264/AAC into a real MP4 binary (`video/mp4`), verified via `ffprobe`, with guaranteed scratch cleanup. Accepts single `assetId` or `assetIds` map (each verified via repository ownership) plus optional `responseFormat: "metadata"`.

---

## 6. Workflow C: NLE Bridge (`/api/nle-bridge/export`)

### `POST /api/nle-bridge/export`
Formats caption tracks into standard NLE interchange formats.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
```json
{
  "format": "fcpxml",
  "options": { "fps": 30, "title": "Telugu Reel" },
  "captions": [
    { "startSec": 0.5, "endSec": 2.5, "text": "నమస్కారం అందరికీ" },
    { "startSec": 2.6, "endSec": 5.0, "text": "స్వాగతం సుస్వాగతం" }
  ]
}
```
- **Supported Formats**: `fcpxml`, `premiere_marker_csv`, `srt`, `vtt`.
- **Note on Premiere Pro Markers CSV**: Produces timeline comments/markers (CSV), not native caption tracks.
- **Note on CMX 3600 EDL**: Subtitle export rejects CMX 3600 EDL, directing callers to Rough Cut EDL export (`/api/rough-cut/:id/edl`).
- **Response `200 OK`**:
```json
{
  "success": true,
  "format": "fcpxml",
  "content": "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<fcpxml version=\"1.9\">...</fcpxml>"
}
```

---

## 7. Authentication Boundaries (Deferred)

### `POST /api/auth/register` & `POST /api/auth/login`
Gana account registration and login are intentionally deferred. Client runs 100% local-first without requiring account creation.
- **Response `501 Not Implemented`**:
```json
{
  "success": false,
  "error": {
    "code": "AUTH_DEFERRED",
    "message": "Gana account registration and login are intentionally deferred. Gana Captions Studio operates in local-first mode without requiring account creation."
  }
}
```

---

## 8. Billing Endpoints (Deferred)

### `POST /api/billing/checkout` & `POST /api/billing/verify`
Intentionally deferred. Honest status code returned:
- **Response `503 Service Unavailable`**:
```json
{
  "success": false,
  "error": {
    "code": "PAYMENT_NOT_CONFIGURED",
    "message": "Payment gateway integration is intentionally deferred and not configured."
  }
}
```

---

## 9. Local Model Registry, Sidecar & Ephemeral Local-First Compute Routes

- **`GET /api/models/registry`** *(Public read-only, no secrets)*: Lists registered open-source models (`indic-conformer-asr`, `whisperx-aligner`, `whisper-cpp-local`, `indic-xlit`, `indic-trans2`, `multilingual-embedding-small`, `pyannote-speaker-diarization-community-1`, `sam2-hiera-small`), license metadata (`codeLicense` / `weightLicense`), excluded models (`matanyone-2`), honest disk states (`READY`, `DOWNLOAD_REQUIRED`, `ACCESS_TERMS_REQUIRED`, `CORRUPT_CHECKSUM`), and live Python AI sidecar package status.
- **`POST /api/models/:id/verify` | `/download` | `/cancel`** *(Authenticated)*: Verifies checkpoint SHA-256 on disk, executes resumable HTTP Range download with `acceptLicenseTerms` guard and disk quota checks, or cancels and removes temporary `.part` bytes.
- **`POST /api/rough-cut/transcribe-ephemeral`** *(Local-first stateless when auth deferred; strictly requires Bearer JWT when Supabase auth is configured)*: Extracts 16kHz WAV via FFmpeg if needed and runs `TranscriptPipeline` (`faster-whisper`, `whisperx`, `whisper-cpp`, or `indic-conformer`). Returns `MODEL_NOT_DOWNLOADED` / `TRANSCRIPTION_UNAVAILABLE` when uncached without fabricating transcripts.
- **`POST /api/rough-cut/indic-xlit`** *(Local-first / Auth-gated when configured)*: Runs `IndicXlitAdapter` script transliteration (`tenglish`, `native`, `mixed`, `english`) without translation.
- **`POST /api/rough-cut/render-ephemeral`** *(Local-first / Auth-gated when configured)*: Renders multi-track `compositingPlan` / `timelineDocument` + base64-encoded media blobs via `ffmpeg` (`renderMultiTrackRoughCut`), rejecting arbitrary `filePath`/`url`/`objectKey` parameters, returning binary `video/mp4`.
- **`POST /api/rough-cut/:id/speakers`** *(Authenticated)*: Renames speaker IDs, reassigns sentence speakers, or flags low-confidence speaker boundary turns on an owned Rough Cut project.
