# Gana Captions Studio — Earlier Test & Verification Report (Historical)

> **Superseded report.** The counts and limitations below describe an earlier branch/test baseline. Use current GitHub Actions results for the exact candidate commit; the current suite has additional tests and updated auth, Drive and readiness contracts.

## 1. Test Suite Summary (AI Rough Cut Intelligence Branch Verification)
- **Exact Syntax Check Command**:
  ```bash
  npm.cmd run syntax-check
  ```
  - **Exit Code**: `0`
- **Exact Test Execution Command**:
  ```bash
  npm.cmd test
  # Equivalent: node --test tests/backend/*.test.js tests/backend/runtime/*.test.js tests/frontend/*.test.js
  ```
- **Exit Code**: `0`
- **Total Tests**: `105`
- **Passed**: `105`
- **Failed**: `0`
- **Cancelled**: `0`
- **Skipped**: `0`
- **Binary Environment**:
  - `ffmpeg.exe` version N-127043-g5a54fcf75e-20260930 (Real execution verified)
  - `ffprobe.exe` version N-127043-g5a54fcf75e-20260930 (Real execution verified)

### New AI Rough Cut Intelligence & Expansion Coverage (`tests/backend/roughcut-intelligence.test.js`, `tests/backend/roughcut-expansion.test.js` & `tests/frontend/workflows-ui.test.js`)
- Repeated takes (exact + near-exact immediate retakes) & Best Take recommendation without fake visual scoring.
- Semantic repetition marked `review_duplicate` (never auto-cut) while preserving explicit recap phrases.
- False starts & self-corrections cleanly split while preserving valid short standalone replies (`"Yes."`, `"Exactly."`).
- Accidental stutters (`"the the"`) flagged while preserving rhetorical emphasis (`"no no no"`, `"very very"`) and meaningful `"like"` (`"I really like..."`, `"looks like rain"`).
- Multi-speaker diarization boundaries respected; Telugu + Tenglish Unicode vowel marks (`\p{L}\p{M}\p{N}`) preserved cleanly.
- Script Match Mode: LCS + fuzzy synonym sequence alignment comparing script, spoken words, and recording timestamps; missing-script info notices, extra speech review (never auto-deleted), reordered sections, alternate-take comparison (not biased to last take), uncertain matches & manual reassignment.
- Unified Multi-Track Timeline (`V1`, `V2`, `V3`, `A1`, `A2` + extensible tracks): Split, Trim, Move, Duplicate, Delete, Ripple Delete, Snap, Markers, Gallery asset registration (`local-first`), and unified Undo/Redo snapshots.
- Jump-Cut Cover & Punch-In framing: `1.05x`, `1.10x`, `1.15x`, `1.25x`, custom zoom, alternating V1 pattern, X/Y pan, crop safety warnings (explicit manual framing), B-roll PiP/Fullscreen/Split-screen/Cutaway, and canvas preview coordinate parity.
- Real Multi-Track FFmpeg Render: composites primary video + `V1` punch-in zoom + `V2` PiP B-roll overlay + synchronized speaker audio into real playable MP4 over HTTP `POST /api/rough-cut/:id/render`, validated by real `ffprobe`, guaranteed scratch cleanup, and `AbortSignal` cleanup.

---

## 2. Key Round 3 Contracts Verified

1. **BYOS Authorization Routing & Deferred OAuth**:
   - Real HTTP `GET /api/storage/byos/auth-url` tested (`urlObj.searchParams` fix confirmed).
   - Missing provider OAuth configuration returns HTTP `501 NOT_CONFIGURED`.
   - `POST /api/storage/byos/connect` rejects direct tokens (`400`), validates single-use server-issued CSRF state (never trusting two caller-supplied params), and returns HTTP `501 BYOS_OAUTH_DEFERRED_PENDING_AUTH` with `success: false`.
2. **Default Production Local-First Storage Routing**:
   - Canonical `STORAGE_MODES` (`['local-first', 'optional-r2']`) validated in `backend/src/config/env.js`, defaulting to `'local-first'`.
   - Exercised real default `loadAndValidateEnv({ NODE_ENV: 'production', ... })` without injecting `storageMode`; confirmed `POST /api/media/upload-url` refuses permanent Gana-owned media storage (`400 BYOS_LOCAL_FIRST_MODE`), never exposes localhost URLs, and strictly rejects Supabase video storage (`400 SUPABASE_VIDEO_STORAGE_BLOCKED`).
3. **PostgreSQL Rough Cut Hydration & Async EDL**:
   - Tested `PostgresProjectRepository` with genuine snake_case PostgreSQL rows (`editor_state_json` as both serialized JSON string and JSONB object, `user_id`, `created_at`, `updated_at`).
   - Verified `GET /api/rough-cut/:id/edl` recovers project, cut reviews, and interval union duration asynchronously after simulating a fresh service restart.
   - Verified regular Caption Studio projects are rejected with `400` if passed to Rough Cut routes.
4. **Rough Cut Media Ownership & Input Security**:
   - Verified HTTP `POST /api/rough-cut/analyze` rejects client file paths (`mediaInput`, `filePath`), remote URLs (`url`, `mediaUrl`), raw `objectKey` substitutions, and foreign-user assets (`403`).
   - Verified honest `501 BYOS_SOURCE_UNAVAILABLE` and `400 LOCAL_FIRST_SOURCE_UNAVAILABLE_ON_SERVER` errors.
   - Verified real FFmpeg `silencedetect` runs against an owned R2 asset resolved from repository state and deletes staging scratch files afterwards.
5. **NLE Bridge API Contract**:
   - Verified `POST /api/nle-bridge/export` accepts caption interchange formats (`srt`, `vtt`, `fcpxml`, `premiere_marker_csv`), labels Premiere Marker CSV explicitly as Comment Markers (`isMarkerCommentExport: true`), and rejects `cmx3600_edl` (`400`).
6. **Frontend Deferred Policy & Three Distinct Workspaces**:
   - Verified `index.html`, `js/cloud-ui.js`, and `js/workflows-ui.js` display `AUTH_DEFERRED` status with a working Continue Offline flow, disable broken auth submission, isolate Caption Studio (`#workspaceCaptionStudio`), AI Rough Cut Studio (`#workspaceRoughCut`), and NLE Bridge (`#workspaceNleBridge`), and include no desktop plugin claims.

---

## 3. Known Testing Scope & Honest Limitations
- **Host FFmpeg Execution**: Executed real `ffmpeg.exe` and `ffprobe.exe` binaries on synthetic WAV audio.
- **Simulated Boundaries**: PostgreSQL SQL queries, R2 HTTP calls, AI speech provider endpoints, and Razorpay endpoints were verified against deterministic test doubles rather than deploying or billing live cloud infrastructure.
- **Browser Testing**: Frontend scripts and DOM structures were validated via Node test runner assertions (`tests/frontend/*.test.js`), not automated Chromium/Playwright execution.
- **BYOS OAuth**: Real Google Drive, OneDrive, and Dropbox OAuth token exchange remains deferred pending Gana account authentication.
