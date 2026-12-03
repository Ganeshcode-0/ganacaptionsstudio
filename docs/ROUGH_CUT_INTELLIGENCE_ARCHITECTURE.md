# AI Rough Cut Intelligence Architecture

## Overview
Gana Captions Studio's **AI Rough Cut Studio (`#workspaceRoughCut`)** upgrades rough cutting from basic audio silence removal to a transcript-aware, content-aware first-editing system while preserving strict isolation from **Caption Studio** (`#workspaceCaptionStudio`) and **NLE Bridge** (`#workspaceNleBridge`).

---

## 1. Local-First Cost & Honesty Model
- **Zero forced paid AI API calls**: Transcription and analysis default cleanly to client-side Web Audio PCM + browser transcript parsing (`js/workflows-ui.js`), or server-side `whisper.cpp` when `WHISPER_CPP_BIN` and `WHISPER_CPP_MODEL` are configured.
- **No fabricated transcripts**: Calling server transcription without `whisper.cpp` or configured provider keys returns an explicit `HTTP 501 TRANSCRIPTION_UNAVAILABLE` error.
- **Content-addressed transcript caching**: `TranscriptPipeline` (`backend/src/roughcut/transcript-pipeline.js`) keys transcripts by `${mediaAssetId}:${sourceSha256}:${provider}:${language}`. Any media modification invalidates the cache.
- **BYOS & Ephemeral Processing**: Temporary audio/video staging files in `os.tmpdir()/gana-captions` are cleaned up in `finally` blocks across extraction, scene detection, `whisper.cpp`, and MP4 rendering (`renderRoughCut`).

---

## 2. Canonical Transcript & Suggestion Schemas

### Normalized Transcript (`TranscriptPipeline`)
- **Words**: `{ wordId, index, text, normalized, startSec, endSec, confidence, speakerId, timingSource }`
- **Sentences**: `{ sentenceId, startSec, endSec, startWordId, endWordId, startWordIndex, endWordIndex, speakerId, text }`
- **Unicode Indic/Telugu preservation**: Normalization regexes preserve combining marks (`\p{L}\p{M}\p{N}`) so Telugu vowel signs, halants, anusvara, mixed Tenglish, and English words remain intact.

### Validated Suggestion (`backend/src/roughcut/suggestion-schema.js`)
Every intelligence module emits schema-validated records containing:
- `suggestionId`, `projectId`, `analysisType`, `suggestedAction` (`cut`, `keep_best_take`, `review_duplicate`, `section_marker`, `adjust_boundary`)
- `sourceStartSec`, `sourceEndSec`, `transcriptStartWordId`, `transcriptEndWordId`
- `originalText`, `proposedReplacement`, `reason`, `confidence` (`0..1`), `severity` (`low` | `medium` | `high`)
- `alternativeTakeIds`, `reviewStatus` (`pending` | `accepted` | `rejected` | `adjusted`)
- `adjustedStartSec`, `adjustedEndSec`, `cutQualityWarning`, `createdAt`

---

## 3. Seven Modular Analysis Engines

| # | Analyzer Module | Behavior & Safety Rules | Execution Basis |
|---|---|---|---|
| 1 | `repeated-take-detector.js` | Detects contiguous exact & near-exact retakes plus adjacent sentence restarts within same speaker. Suggests cutting the earlier attempt. | Deterministic / Transcript-driven |
| 2 | `semantic-repetition-detector.js` | Flags non-adjacent paraphrased explanations as `review_duplicate` (`reviewStatus: 'pending'`). Never auto-cuts and skips explicit recap markers. | Deterministic / Synonym canonicalization |
| 3 | `false-start-detector.js` | Detects truncated ellipses & self-correction cues (`"actually"`, `"wait"`, `"i mean"`, `"sorry"`); preserves short valid replies (`"Yes."`, `"No."`, `"Exactly."`). | Deterministic / Lexical + timing |
| 4 | `filler-detector.js` | Flags `"um"`, `"uh"`, `"erm"`, accidental stutters (`"the the"`), and context-aware `"like"`/`"actually"` only when disfluent; preserves `"really like"` / `"no no no"`. | Deterministic / Contextual POS heuristics |
| 5 | `pause-detector.js` | Merges FFmpeg `silencedetect`/PCM silence with word gaps, protecting natural breathing pauses (`<0.8s`) and keeping `breathPaddingSec` margins. | Physical audio + Transcript timing |
| 6 | `best-take-recommender.js` | Compares multi-attempt clusters on completeness, disfluencies, WPM pacing, ASR confidence, and supplied audio SNR/clipping metrics. Never fakes visual metrics. | Heuristic + Optional real audio stats |
| 7 | `topic-scene-analyzer.js` | Combines lexical topic transitions, pauses, and optional FFmpeg visual `select='gt(scene,0.35)'` cut timestamps into timeline section markers (`section_marker`). | Transcript + Optional FFmpeg scene detect |

---

## 4. Script Match, Multi-Track Timeline & Real Compositing
- **Script Match Mode** (`backend/src/roughcut/script-matcher.js`, `js/roughcut-studio-engine.js`): Sequence/LCS + synonym-aware fuzzy alignment comparing attached script text against time-aligned recording words. Never invents timestamps from script text and never auto-deletes unscripted improvisation or missing script lines. Supports alternate-take comparison without assuming the last take is always best, out-of-order paragraph flags, and manual override assignment (`correctScriptMatch`).
- **Unified Multi-Track Document (`timeline-document.js`)**: Single document (`V1`, `V2`, `V3`, `A1`, `A2`, extensible tracks) shared across AI suggestions, manual timeline edits (`split_clip`, `trim_clip`, `move_clip`, `duplicate_clip`, `delete_clip`, `ripple_delete_clip`, `add_overlay_clip`, `update_clip_transform`, `update_clip_audio`, `apply_jump_cut_cover`, markers, snap, zoom), Canvas composite preview, and FFmpeg MP4 rendering.
- **Gallery Import & B-Roll Overlays**: Browser file picker (`#rcGalleryImportInput`) registers user-selected videos, images, and audio locally with isolated IndexedDB `GanaRoughCutAssetsDB` caching (`QuotaExceededError` safe; never stored in `localStorage` or permanent Gana server uploads). Supports Picture-in-Picture (corner presets + custom X/Y), Full-screen B-roll, Split Screen, Cutaway, and muted overlay audio by default to keep main speaker clear.
- **Jump-Cut Cover / Punch-In**: Supports `1.05x`, `1.10x`, `1.15x`, `1.25x`, custom scale, X/Y manual framing, alternating wide/close cuts across V1 joins, and manual crop safety warnings (does not claim automatic face tracking).
- **Non-Destructive Timeline Math, Rendering & Promotion**:
  - Overlap-safe keep ranges (`computeKeepRanges`) synced cleanly onto `V1`/`A1` clips, preserving segment transforms and B-roll overlays.
  - Real Single- & Multi-Track MP4 Rendering (`ffmpeg-pipeline.js#renderRoughCut`, `renderMultiTrackRoughCut`): Composites `V1` zoomed/cropped base clips, `V2`/`V3` timed overlays, still images (`-loop 1`), and synchronized audio (`afade` + `adelay` + `amix` stereo 48kHz) into H.264/AAC MP4 verified via `ffprobe`, with `finally` temp cleanup. Connected directly to frontend **Render Final MP4** (`#rcRenderMp4Btn`) via `POST /api/rough-cut/render-ephemeral` (local-first mode) or `POST /api/rough-cut/:id/render`.
  - Browser Gallery Probing & Reload Recovery (`js/roughcut-studio-engine.js`, `js/workflows-ui.js`): Real media metadata probing via `<video>`/`<audio>`/`<img>` eliminates placeholder durations (`probeBrowserMediaMetadata`); `RoughCutAssetBlobStore` (`GanaRoughCutAssetsDB`) persists uploaded video/B-roll blobs across browser reloads and flags missing/evicted blobs as `missing_blob_reselect_required`.

---

## 5. Model Registry, Cache Policy & Honest States (`backend/src/models/model-registry.js`)

| Model ID | Task | Code / Weight License | Compute / Memory Est. | Cache Location & Honesty Guarantee |
|---|---|---|---|---|
| `indic-conformer-asr` | Indian ASR (te/hi/ta/22 langs) | MIT / MIT | ~4 GB RAM (`cpu_or_gpu`) | External cache `~/.cache/gana-captions-models`; reports `DOWNLOAD_REQUIRED` until SHA-256 verified on disk. |
| `whisperx-aligner` | Word Forced Alignment | BSD-2 / MIT | ~1.5 GB RAM (`cpu_int8`/`cuda`) | Runs via Python `sidecar_cli.py`; fallback timing noted honestly for languages lacking native `wav2vec2`. |
| `whisper-cpp-local` | Local C++ Speech ASR | MIT / MIT | ~512 MB RAM (`cpu`) | Requires configured `WHISPER_CPP_BIN` & `WHISPER_CPP_MODEL`. |
| `indic-xlit` | Roman <-> Native Transliteration | MIT / MIT | ~600 MB RAM (`cpu`) | Hybrid rule+dictionary adapter runs offline without translating meaning; strictly separate from `indic-trans2`. |
| `indic-trans2` | Explicit Translation | MIT / CC-BY-4.0 | ~2 GB RAM (`cpu_or_gpu`) | Separated into `IndicTrans2Adapter`; never runs silently inside transliteration/transcription. |
| `multilingual-embedding-small` | Semantic Repetition Cosine Matrix | Apache-2.0 / Apache-2.0 | ~640 MB RAM (`cpu`) | Blends dense cosine similarity with lexical heuristics inside `analyzeRoughCutIntelligenceHybrid`; falls back cleanly when uncached. |
| `pyannote-speaker-diarization-community-1` | Speaker Diarization Turns | MIT / CC-BY-4.0 (Gated) | ~1 GB RAM (`cpu_or_gpu`) | Enforces explicit `acceptLicenseTerms` + `HF_TOKEN` (`ACCESS_TERMS_REQUIRED`). |
| `sam2-hiera-small` / MediaPipe | 3-Layer Foreground Cutout | Apache-2.0 / Apache-2.0 | GPU / WebGL / CPU fallback | Powers 4-stage `Video -> Behind Captions -> Foreground Cutout -> Front Captions` parity across Preview (`editor.js`) & Export (`export.js`). |
| `matanyone-2` | **EXCLUDED** | S-Lab Non-Commercial | Excluded (`HTTP 403`) | Rejected by policy in `ModelRegistry` (`MODEL_LICENSE_EXCLUDED`). |
