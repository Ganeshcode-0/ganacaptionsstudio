# Kinetic Dual-Layer — Reference Match (`KINETIC_DUAL_LAYER_REFERENCE_V1`)

## Overview

`KINETIC_DUAL_LAYER_REFERENCE_V1` (`Kinetic Dual-Layer — Reference Match`) is Gana Captions Studio's reusable dual-layer kinetic typography preset modeled on the visual behavior of the inspected 240 × 426, 30 fps reference reel (`39.77s`).

> **Provenance & Honesty Note:** Because the supplied source clip is a compressed 240 × 426 reference video, fonts (`Plus Jakarta Sans Light Italic` for supporting speech, `Poppins ExtraBold/Black` with `Noto Sans Telugu` fallback for kinetic emphasis and callouts) and the 7-color palette (`#5DC3D9`, `#4392A6`, `#873ED7`, `#DD64A1`, `#F06543`, `#F6B837`, `#39CFAF`) are visually matched approximations and remain editable per item without mutating the preset.

---

## 3-Layer Visual Hierarchy

| Layer | Track | Role Key | Visual Style | Animation |
| --- | --- | --- | --- | --- |
| **Layer A — Supporting Speech** | `C1 Supporting Speech` | `supporting` | Light/Thin (`300 italic`), `#F2F0F0`, 94% opacity, subtle shadow, no box, no outline, no karaoke box | Soft fade in/out (`soft_fade`) |
| **Layer B — Main Kinetic Emphasis** | `T1 Kinetic Emphasis` | `emphasis` | Heavy geometric bold (`900`), dynamic wrapping ≤ 2 lines inside 86% frame width, multi-color accent palette | `pop_entrance` (85% → 108% → 100%) or `horizontal_reveal` + optional matching-color motion streak |
| **Layer C — Special Callouts** | `T2 Special Callouts` | `callout` | Large display numbers, money values (`$300K`, `$1M`, `₹25,000`), and closing CTAs (`TAKE THAT STEP`), optional uppercase kicker (`HOME`, `PROPERTY`) | `display_callout` (78% → 110% → 100%) |

---

## Architecture & Pipeline (`js/kinetic-dual-layer.js`)

1. **4 Supported Inputs:** Video with voice-over, standalone voice-over audio (`.mp3`, `.wav`, `.m4a`, `.ogg`), voice-over + written script (`alignScriptToWordTimeline`), and voice-over + `.SRT` (`verifySrtAgainstAudio`).
2. **Word-Level Timing & Caching:** Uses real ASR word timestamps from configured providers (`/api/transcribe` — Deepgram Nova-3, Groq Whisper Large v3, Gemini, Sarvam, ElevenLabs), caches aligned results per media fingerprint (`project.transcriptionCache`) so color/position edits never trigger duplicate transcription calls, and flags low-confidence (`< 0.65`) or interpolated spans with `needsReview: true`.
3. **Subject / Face-Safe Spatial Placement:** Alternates normalized anchors across Upper (`20–32%`), Upper-Middle (`33–46%`), Center (`47–58%`), and Lower-Middle (`59–72%`) while avoiding foreground face regions detected by `analyzeMaskProtectedZones(fgCanvas)` when Person Mask is active.
4. **Separate Style vs Content Persistence:** Saved inside `project.activeStylePresetId = 'KINETIC_DUAL_LAYER_REFERENCE_V1'` (`js/store.js` & `js/templates.js`), so uploading new media or voice-overs reuses the exact design profile without carrying over old script text.
5. **1:1 Live Preview & Export (`js/editor.js`, `js/export.js`):** Renders Layer A/B/C cleanly across Behind/Front mask planes in proportional `cqw` units in DOM preview and matching `canvasWidth / 720` scaling in Canvas video export.
