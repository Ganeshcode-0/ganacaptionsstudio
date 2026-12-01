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

## 4. Non-Destructive Timeline Math, Rendering & Promotion
- **Overlap-safe keep ranges (`computeKeepRanges`)**: Merges accepted/adjusted cut intervals cleanly and discards micro-slivers shorter than `0.08s`.
- **Cut boundary quality warnings (`checkCutBoundaryQuality`)**: Warns on invalid word timestamps (`endSec <= startSec`), mid-word cuts, and edges `<50ms` from kept speech.
- **Undo / Redo stack**: Single and bulk category reviews record reversible snapshots on the Rough Cut project (`undoStack` / `redoStack`).
- **Real MP4 Rendering (`ffmpeg-pipeline.js#renderRoughCut`)**: Trims kept video/audio segments via FFmpeg `trim`/`atrim`, applies `15ms` audio micro-fades (`afade`) at splice edges, encodes H.264 + AAC (`+faststart`), probes rendered output via `ffprobe`, and cleans up all temp files.
- **OpenTimelineIO (`.otio`) & CMX 3600 EDL**: Exports Apache-2.0 `Timeline.1` JSON (`Clip.2` keep ranges + `Marker.2` topic sections) and CMX 3600 EDL cleanly.
- **Caption Studio Promotion**: `promoteToCaptionStudioProject` remaps source captions via `remapCaptionsToEditedTimeline()` into a **new** Caption Studio project without mutating the source Rough Cut project.
