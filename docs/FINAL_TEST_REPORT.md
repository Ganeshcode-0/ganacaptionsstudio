# Gana Captions Studio — Final Test & Verification Report

## 1. Automated Verification Summary (`feat/ai-platform-v2`)
- **Exact Syntax Check Command**:
  ```bash
  npm.cmd run syntax-check
  ```
  - **Exit Code**: `0`
- **Python Sidecar & E2E Script Check**:
  ```bash
  python -m py_compile backend/ai_sidecar/sidecar_cli.py tests/e2e/browser-e2e.py
  ```
  - **Exit Code**: `0`
- **Exact Node Test Execution Command**:
  ```bash
  npm.cmd test
  # Equivalent: node --test tests/backend/*.test.js tests/backend/runtime/*.test.js tests/frontend/*.test.js
  ```
  - **Exit Code**: `0`
  - **Total Node Tests**: `111`
  - **Passed**: `111`
  - **Failed**: `0`
  - **Cancelled**: `0`
  - **Skipped**: `0`
- **Real Browser End-to-End Suite (Chromium + Microsoft Edge)**:
  ```bash
  python tests/e2e/browser-e2e.py
  ```
  - **Exit Code**: `0`
  - **Verified in Chromium (`chromium-1255`) and Microsoft Edge (`channel="msedge"`)**:
    1. Offline deferred-auth flow, workspace switching (`#workspaceCaptionStudio`, `#workspaceRoughCut`, `#workspaceNleBridge`), zero uncaught `pageerror`, zero `5xx` responses.
    2. **Caption Studio**: 3.0s MP4 load, Telugu + English captions rendered sequentially across Layer 2 behind-person (`z-index: 5`) and Layer 4 front-of-person (`z-index: 16`) with Layer 3 foreground cutout matte (`z-index: 12`, `16,298` non-zero matte alpha pixels in Chromium, `16,193` in Edge) and manual keep/erase brush strokes.
    3. **Model Registry Drawer**: Honest checkpoint status inspection (`DOWNLOAD_REQUIRED`, `ACCESS_TERMS_REQUIRED`) via `GET /api/models/registry`.
    4. **AI Rough Cut Studio**: Main MP4 load (`3.00s`), gallery B-roll probing (`4.20s`, eliminating the previous `10s` placeholder), transcript intelligence + suggestion accept + Undo/Redo, Script Match alignment, V2 overlay track addition + real mouse pointer drag (`0.0s -> 0.333s`), real FFmpeg MP4 render via `POST /api/rough-cut/render-ephemeral` validated by `ffprobe` (`duration=4.53s`, `audio` + `video` streams), and full `page.reload()` IndexedDB media recovery.
- **Host Binaries & Runtime Environment**:
  - `ffmpeg` / `ffprobe` (Real execution verified)
  - `Python 3.12.10`, `playwright 1.65.2`, `faster-whisper 1.2.1`, `ctranslate2 4.8.4`, `sentence-transformers 6.2.0`, `transformers 5.2.2`, `torch 2.15.0`, `mediapipe 1.2.2`, `onnxruntime 1.31.1`, `opencv-python 5.0.0.93`, `librosa 1.0.0`, `huggingface_hub 2.4.0`.

### Model Registry, Sidecar, IndicXlit & Caption Layering Coverage (`tests/backend/model-registry-and-sidecar.test.js`, expanded `tests/frontend/workflows-ui.test.js`)
- `ModelRegistry`: License separation (`codeLicense` vs `weightLicense`), S-Lab non-commercial `matanyone-2` exclusion (`403 MODEL_LICENSE_EXCLUDED`), gated HuggingFace acceptance guard (`ACCESS_TERMS_REQUIRED`) on `pyannote-speaker-diarization-community-1`, SHA-256 verification & mismatch `.part` cleanup (`CHECKSUM_MISMATCH`), resumable `Range: bytes=12-` retry, `AbortSignal` temporary cleanup, and `checkDiskQuota`.
- `PythonSidecarClient`: Live sidecar package probe (`getStatus()`) and honest `MODEL_NOT_DOWNLOADED` / `TRANSCRIPTION_UNAVAILABLE` errors when uncached without fabricating transcripts.
- `IndicXlitAdapter` & `IndicTrans2Adapter`: Roman <-> native Telugu script transliteration preserving Unicode combining matras without silent translation; strict separation of explicit translation (`MODEL_NOT_DOWNLOADED` until cached).
- `analyzeRoughCutIntelligenceHybrid`: Blends dense semantic embeddings when cached and falls back gracefully (`lexical_fallback_model_uncached`) when absent.
- Same-origin CORS handling (`applyCorsHeaders` allows same-host `Origin`), fail-closed auth enforcement (`401` whenever Supabase auth is configured), and arbitrary path/URL rejection (`400`).
- `PersonMaskEngine`: Quality presets (`fast`/`balanced`/`refined`), BFS connected-component subject isolation (`_isolateSelectedComponent`), temporal smoothing, and corrupt/empty browser media probing guards.

### AI Rough Cut Intelligence & Expansion Coverage (`tests/backend/roughcut-intelligence.test.js`, `tests/backend/roughcut-expansion.test.js` & `tests/frontend/workflows-ui.test.js`)
- Repeated takes (exact + near-exact immediate retakes) & Best Take recommendation without fake visual scoring.
- Semantic repetition marked `review_duplicate` (never auto-cut) while preserving explicit recap phrases.
- False starts & self-corrections cleanly split while preserving valid short standalone replies (`"Yes."`, `"Exactly."`).
- Accidental stutters (`"the the"`) flagged while preserving rhetorical emphasis (`"no no no"`, `"very very"`) and meaningful `"like"` (`"I really like..."`, `"looks like rain"`).
- Multi-speaker diarization boundaries respected; Telugu + Tenglish Unicode vowel marks (`\p{L}\p{M}\p{N}`) preserved cleanly.
- Script Match Mode: LCS + fuzzy synonym sequence alignment comparing script, spoken words, and recording timestamps; missing-script info notices, extra speech review (never auto-deleted), reordered sections, alternate-take comparison (not biased to last take), uncertain matches & manual reassignment.
- Unified Multi-Track Timeline (`V1`, `V2`, `V3`, `A1`, `A2` + extensible tracks): Split, Trim, Move, Duplicate, Delete, Ripple Delete, Snap, Markers, Gallery asset registration (`local-first`), and unified Undo/Redo snapshots.
- Jump-Cut Cover & Punch-In framing: `1.05x`, `1.10x`, `1.15x`, `1.25x`, custom zoom, alternating V1 pattern, X/Y pan, crop safety warnings (explicit manual framing), B-roll PiP/Fullscreen/Split-screen/Cutaway, and canvas preview coordinate parity.
- Real Multi-Track FFmpeg Render: composites primary video + `V1` punch-in zoom + `V2` PiP B-roll overlay + synchronized speaker audio into real playable MP4 over HTTP `POST /api/rough-cut/:id/render` and `/api/rough-cut/render-ephemeral`, validated by real `ffprobe`, guaranteed scratch cleanup, and `AbortSignal` cleanup.

---

## 2. Key Security & Architectural Contracts Verified

1. **BYOS Authorization Routing & Deferred OAuth**:
   - Real HTTP `GET /api/storage/byos/auth-url` tested; missing provider OAuth configuration returns HTTP `501 NOT_CONFIGURED`.
   - `POST /api/storage/byos/connect` rejects direct tokens (`400`), validates single-use server-issued CSRF state, and returns HTTP `501 BYOS_OAUTH_DEFERRED_PENDING_AUTH` with `success: false`.
2. **Default Production Local-First Storage Routing**:
   - Canonical `STORAGE_MODES` (`['local-first', 'optional-r2']`) validated in `backend/src/config/env.js`, defaulting to `'local-first'`.
3. **PostgreSQL Rough Cut Hydration & Async EDL**:
   - Tested `PostgresProjectRepository` with snake_case PostgreSQL rows, async EDL recovery, and project-type ownership guards.
4. **Rough Cut Media Ownership & Input Security**:
   - Verified HTTP routes reject client file paths (`filePath`), remote URLs (`url`, `mediaUrl`), raw `objectKey` substitutions, and foreign-user assets (`403`).
5. **NLE Bridge API Contract**:
   - Verified `POST /api/nle-bridge/export` accepts caption interchange formats (`srt`, `vtt`, `fcpxml`, `premiere_marker_csv`) and rejects `cmx3600_edl` (`400`).
6. **Frontend Deferred Policy & Three Distinct Workspaces**:
   - Verified `index.html`, `js/cloud-ui.js`, and `js/workflows-ui.js` display `AUTH_DEFERRED` status with working Continue Offline flow and isolated workspaces (`#workspaceCaptionStudio`, `#workspaceRoughCut`, `#workspaceNleBridge`).

---

## 3. Known Testing Scope & Honest Limitations
- **Host FFmpeg & Browser Execution**: Executed real `ffmpeg` / `ffprobe` binaries, Node backend HTTP server, Python AI sidecar bridge, and automated Playwright E2E flows in both real **Chromium** and real **Microsoft Edge**.
- **Pretrained Checkpoint Downloads**: Live multi-GB HuggingFace / AI4Bharat weight downloads were intentionally NOT bundled in Git or auto-downloaded during automated CI; uncached models report honest `DOWNLOAD_REQUIRED` / `ACCESS_TERMS_REQUIRED` states while Range-resumable download + SHA-256 verification + cancellation cleanup were exercised via mock fetch streams in unit tests.
- **Simulated Cloud Service Boundaries**: PostgreSQL SQL queries, R2 HTTP calls, live paid AI provider API keys, and Razorpay webhooks/checkout remain verified against deterministic doubles without deploying or billing live cloud infrastructure.
- **Deferred Product Areas**: Account registration/login (`AUTH_DEFERRED`), payment gateway activation (`PAYMENT_NOT_CONFIGURED`), owner BYOS OAuth app credentials, and live Render deployment from `feat/ai-platform-v2` remain intentionally unactivated.
