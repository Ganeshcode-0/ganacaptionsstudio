# Third-Party Open-Source References & License Compliance

Gana Captions Studio studied architectural patterns from permissively licensed open-source projects while keeping all production source implementations clean-room written in Node.js and browser JavaScript.

**Zero GPL-3.0, AGPL, or copyleft source code was copied into this repository.**

---

## 1. Inspected & Referenced Open-Source Projects

| Project | License | Inspected Components / Patterns | How Gana Applied the Pattern |
|---|---|---|---|
| `MakeMyClip/editor` | **MIT** | `src/timeline/transcript.ts` (longest-first immediate phrase retake detection), `compile.ts` (minimal sliver filtering & interval keep-range compilation), `ops.ts`, `verbs.ts` | Inspired Gana's `detectRepeatedTakes` scanner, `computeKeepRanges` guard, and non-destructive operation log patterns in [suggestion-schema.js](../backend/src/roughcut/suggestion-schema.js) and [timeline-document.js](../backend/src/roughcut/timeline-document.js). |
| `amide-init/transcriptcut` | **MIT** | `filler-words.ts` (unambiguous vs context-dependent filler classification), `cuts.ts` (cut start padding clamped to previous word boundary) | Inspired `padCutStart` speech protection, context-aware filler filtering, and B-roll/cutaway overlay framing conventions across [filler-detector.js](../backend/src/roughcut/analyzers/filler-detector.js) and [ffmpeg-pipeline.js](../backend/src/media/ffmpeg-pipeline.js). |
| `timkulbaev/ai-video-editor` | **MIT** | `edit_decisions.py` (separation of transcript segmentation, edit-decision JSON generation, and render plan compilation) | Inspired the modular pipeline split across `transcript-pipeline.js`, `analyzers/*`, and FFmpeg execution. |
| `OpenTimelineIO` | **Apache-2.0** | `Timeline.1`, `Stack.1`, `Track.1`, `Clip.2`, `Marker.2`, `RationalTime.1`, `TimeRange.1` interchange schema | Guided clean JSON schema compliance in [workflows.js](../backend/src/workflows/workflows.js) (`NleBridgeService.exportOtioTimeline`) and [workflows-ui.js](../js/workflows-ui.js). |

---

## 2. Pretrained AI Models, Sidecar Adapters & Optional External Binaries

| Model / Tool | Code License | Weight / Runtime License | Alignment & Access Rules |
|---|---|---|---|
| **FFmpeg / FFprobe** | LGPL/GPL system binary | External system binary | Invoked out-of-process via `backend/src/media/ffmpeg-pipeline.js`; never bundled in Git. |
| **whisper.cpp** | **MIT** | **MIT** (GGML weights) | Optional external binary (`WHISPER_CPP_BIN`, `WHISPER_CPP_MODEL`); token `-ojf` ms timestamps. |
| **faster-whisper / WhisperX** (`Systran/faster-whisper`, `m-bain/whisperX`) | **MIT / BSD-2-Clause** | **MIT** (Whisper) + language wav2vec2 aligners | Invoked via `backend/ai_sidecar/sidecar_cli.py`; CTranslate2/word alignment honesty notes tracked in `ModelRegistry`. |
| **AI4Bharat IndicConformerASR** | **MIT** | **MIT** | Indian-language ASR (Telugu, Hindi, Tamil & scheduled Indic languages); cached externally via `ModelRegistry`. |
| **AI4Bharat IndicXlit** | **MIT** | **MIT** | Bidirectional Roman <-> Native script transliteration only (`backend/src/roughcut/indic-xlit.js`); never translates meaning. |
| **AI4Bharat IndicTrans2** | **MIT** | **CC-BY-4.0** | Explicitly separated translation adapter (`IndicTrans2Adapter`); gated behind explicit translation action & attribution. |
| **Horizon-Labs/multilingual-embedding-small** | **Apache-2.0** | **Apache-2.0** | Dense multilingual cosine similarity (`sidecar_cli.py` + `semantic-repetition-detector.js`); surfaces human-review suggestions only. |
| **pyannote.audio** (`speaker-diarization-community-1`) | **MIT** | **CC-BY-4.0 (Gated)** | Requires explicit owner acceptance of HuggingFace model card (`ACCESS_TERMS_REQUIRED`) & `HF_TOKEN`; speaker segments only ("Speaker 1"/"Speaker 2"). |
| **MediaPipe ImageSegmenter / SAM 2** | **Apache-2.0** | **Apache-2.0** | Client-side 3-layer foreground person matte (`js/masking.js`, WebGL GPU + CPU fallback). |

---

## 3. Excluded Models & Copyleft Sources
- **MatAnyone / MatAnyone 2**: Explicitly excluded (`HTTP 403 MODEL_LICENSE_EXCLUDED` in `backend/src/models/model-registry.js`) because the S-Lab License restricts usage to non-commercial research unless separate commercial permission is obtained.
- Any GPL-3.0/AGPL video editors or copyleft libraries were excluded from imports and dependencies so Gana Captions Studio remains cleanly distributable under commercial terms.
