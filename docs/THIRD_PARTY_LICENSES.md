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

## 2. Optional External Binaries (Unbundled)
- **FFmpeg / FFprobe**: External system binaries (`ffmpeg` / `ffprobe`), invoked via child process (`backend/src/media/ffmpeg-pipeline.js`). Not distributed inside the repository.
- **whisper.cpp**: Optional external binary (`WHISPER_CPP_BIN`, MIT License) and GGML model weights (`WHISPER_CPP_MODEL`), invoked via `execFile`/`spawn` when configured by the server operator (`backend/src/roughcut/transcript-pipeline.js`).

---

## 3. Excluded Copyleft Sources
- Any GPL-3.0 video editors or libraries were intentionally excluded from both study imports and dependencies so Gana Captions Studio remains cleanly distributable under proprietary or permissive commercial terms.
