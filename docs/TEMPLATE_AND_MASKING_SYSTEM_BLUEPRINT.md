# Gana Captions Studio — End-to-End Template, Timing, Preview, Export & Behind-Person Masking Blueprint

This document defines the complete legal, original engineering architecture for **Gana Captions Studio** — covering speech-to-text timing, script alignment, JSON-driven animated templates, optical glyph measurement, behind-the-person subject/head masking, and zero-drift preview-to-export rendering.

---

## 1. End-to-End Caption & Template Pipeline

| Stage | Input | Processing | Output |
|---|---|---|---|
| **1. Audio Extraction** | Uploaded MP4/MOV/WebM | FFprobe stream check → FFmpeg 16 kHz mono PCM WAV (24 MB overlap chunks) | Clean speech WAV chunks |
| **2. ASR & Word Timestamps** | WAV chunks + language hint | Groq Whisper Large-v3 (`verbose_json`, `timestamp_granularities: ['word']`) | `words[]`: `{ id, text, startMs, endMs, confidence }` |
| **3. Script & Transliteration** | Raw ASR words + optional user script | Telugu → Tenglish 10-rule transliterator + forced alignment against user script | `Original`, `Telugu`, `Tenglish` with exact `startMs`/`endMs` preserved |
| **4. Cue Grouping & Emphasis** | Word array (`1..4` words/cue) | Split on pauses (`>320ms`), punctuation, or max width; score hero/emphasis words | `captions[]`: `{ id, startMs, endMs, words[], heroWordIndex }` |
| **5. Optical Glyph Measurement** | Cue lines + selected Template JSON | Offscreen `<canvas>` `ctx.measureText` + `getImageData` alpha ink-bounds scan | `opticalAnchor`, line widths, scale factors, safe-zone clamping |
| **6. Subject & Head Detection** | Video frame at `t` | MediaPipe SelfieSegmentation (alpha matte) + FaceDetection (head bounding box) | `personMask` + `faceBox { x, y, w, h }` |
| **7. Shared Render Spec** | Cue + Template JSON + `personMask` | 4-layer compositing (`Video` → `Behind Text` → `Person Cutout` → `Front Text`) | Identical DOM/Canvas preview & MP4/WebM export |

---

## 2. How Every Template Category Works (Data-Driven JSON Spec)

Never hardcode templates as one-off HTML strings. Every template in Gana is a **declarative JSON specification** read by both the live editor preview and the export renderer:

```json
{
  "id": "flashy_stack_v1",
  "name": "Flashy Stack",
  "category": "creators",
  "layoutMode": "splash",
  "captionSyncMode": "WORD",
  "fontFamily": "Montserrat",
  "fontWeight": 800,
  "baseFontSizeRatio": 0.055,
  "lineHeightRatio": 1.12,
  "colors": {
    "base": "#FFF7ED",
    "highlight": "#F97316",
    "highlightBg": "rgba(249, 115, 22, 0.22)",
    "stroke": "#0B0907",
    "shadow": "rgba(0, 0, 0, 0.55)"
  },
  "emphasis": {
    "mode": "hero_word",
    "scale": 1.45,
    "overlapRatio": -0.12,
    "justifyToMain": true
  },
  "animation": {
    "target": "word",
    "type": "spring_pop_highlight",
    "entryMs": 120,
    "exitMs": 90,
    "easing": [0.22, 1, 0.36, 1]
  },
  "safeZone": { "top": 0.14, "bottom": 0.18, "left": 0.08, "right": 0.08 },
  "defaultMaskLayer": "front"
}
```

### Template Categories & Rules
1. **Splash / Dual-Layer Stack (e.g., Kinetic Dual-Layer, Flashy):**
   - Splits a 2–5 word phrase into supporting lines (`baseFontSize`) above/below 1 hero word/number (`scale: 1.45..2.1`).
   - Uses `justifyToMain` so supporting lines match the optical width of the hero word without overlapping letters.
2. **Active Word Highlight / Pill Flow:**
   - All words in the cue remain visible at low opacity (`0.65`) or full opacity, while the currently spoken word (`startMs <= t <= endMs`) animates a sliding/expanding pill (`clip-path` / `scale`) in `#F97316` or template accent color.
3. **Word-by-Word Pop (Hormozi / Creator):**
   - Displays 1–3 words at a time with spring scale (`0.82 → 1.08 → 1.0`) triggered at each word's exact `startMs`.
4. **Behind-Person Display Heading:**
   - Large uppercase title (`maskLayer: "behind"`) placed in the upper/mid safe zone, automatically shifted away from `faceBox` so eyes/face are never covered.
5. **Indic / Bilingual (Telugu + Tenglish):**
   - Uses Noto Sans Telugu / Kohinoor Telugu fallback metrics + wider `lineHeightRatio` (`1.28`) so Telugu vowel signs (`గుణింతాలు`, `ఒత్తులు`) never clip vertically.

---

## 3. Optical Glyph Ink-Bounds Measurement (Why Text Never Looks Off-Center)

Standard CSS `text-align: center` centers the *em-box*, not the visible *ink* (for example, uppercase `A` vs italic `J` or Telugu glyphs have uneven left/right bearings).

**How to implement it in `js/exact-template-engine.js`:**
1. Create a reusable offscreen `<canvas>` (`measureCanvas`, e.g., `1024 × 256`).
2. Render each candidate word/line onto `measureCtx` in the template's exact `fontFamily`, `fontWeight`, and `fontSize`.
3. Scan `getImageData(0, 0, w, h).data` alpha channel (`alpha > 10`) to find:
   - `inkLeft`, `inkRight`, `inkTop`, `inkBottom`
   - Exact visible `inkWidth = inkRight - inkLeft`
   - Optical center offset `opticalShiftX = (w / 2) - (inkLeft + inkWidth / 2)`
4. Cache results in a `Map` keyed by `${fontFamily}:${fontWeight}:${fontSize}:${text}`.
5. Use `inkWidth` to:
   - Auto-shrink `fontSize` if `inkWidth > safeZoneWidth` (prevents edge clipping on mobile 9:16!).
   - Align supporting lines to the hero word's true visual edges.

---

## 4. Exact Timing & Synchronization (Milliseconds Precision)

1. **Millisecond Storage:** Store `startMs` and `endMs` as integer milliseconds (never rounded to whole seconds).
2. **Closed-Interval Word Lookup:**
   - Active cue: `cue.startMs <= currentMs && currentMs <= cue.endMs`
   - Active word: `word.startMs <= currentMs && currentMs <= word.endMs`
   - Animation progress `p = clamp((currentMs - word.startMs) / entryMs, 0, 1)`
3. **Zero-Drift Export Rule:**
   - Live preview reads `video.currentTime * 1000` on `requestAnimationFrame`.
   - Export steps `frameIndex = 0..totalFrames` at `tMs = (frameIndex / fps) * 1000` and evaluates the **exact same** pure function `evaluateTemplateFrame(cue, templateSpec, tMs, metrics)` used by the preview!

---

## 5. Detecting a Person, Head & Placing Text Behind the Person

To render captions **behind** a speaker while keeping smaller subtitles **in front** of them:

### Step A — Subject Segmentation (Person Alpha Matte)
- **Browser-side (Zero server GPU cost):**
  - Use **MediaPipe ImageSegmenter** (Selfie Segmentation / Multiclass Selfie Segmenter, WebAssembly + WebGL/WebGPU delegate).
  - Produces a `256×256` (or `512×512`) float/alpha mask distinguishing `person` (`alpha = 255`) from `background` (`alpha = 0`).
  - Smooth mask edges with a 1.5px feather blur (`ctx.filter = 'blur(1.5px)'`) so hair and shoulders don't look jagged.
- **Performance Optimization:**
  - During playback preview, run segmentation at ~15–20 fps or cache masks per frame timestamp bucket (`Math.round(tMs / 33)`).
  - During export, run segmentation frame-by-frame deterministically before compositing each frame.

### Step B — Head & Face Avoidance
- Run **MediaPipe FaceDetector** (lightweight BlazeFace short-range model) on the frame to get `faceBox = { x, y, width, height }`.
- Before placing a `Behind` or `Top` caption box:
  - Check intersection with `faceBox` (expanded by 15% padding for hair/forehead).
  - If the caption overlaps the face, automatically nudge the caption `y` position upward above the forehead or downward toward the torso/chest safe zone.

### Step C — 4-Layer Compositing Order (Canvas & Export)
Draw on the compositing `<canvas>` in this **exact order**:
1. **Layer 1 (Background Video):** `ctx.drawImage(videoFrame, 0, 0, W, H)`
2. **Layer 2 (`Behind` Text / Display Graphics):** Render all active captions/layers where `maskLayer === 'behind'`.
3. **Layer 3 (Segmented Person Foreground):**
   - On `fgCanvas`: draw `personMask`, set `fgCtx.globalCompositeOperation = 'source-in'`, draw `videoFrame`, reset `globalCompositeOperation = 'source-over'`.
   - Draw `fgCanvas` onto main canvas: `ctx.drawImage(fgCanvas, 0, 0, W, H)`.
   - Result: the speaker cleanly overlaps Layer 2 text!
4. **Layer 4 (`Front` Subtitles & UI Safe Overlays):** Render all active captions where `maskLayer === 'front'` (small readable spoken-word subtitles stay crisp and readable in front of the torso).

---

## 6. Recommended Implementation Order for Gana Captions Studio

1. **Unify `exact-template-engine.js`** with the JSON schema + offscreen `<canvas>` optical ink-bounds measurer (`Section 3`).
2. **Add Click-to-Edit Word Inspector** in `studio-v2.html` so users can edit any word's text, `startMs`/`endMs`, and `emphasis` toggle after Groq transcription.
3. **Wire MediaPipe SelfieSegmentation + FaceDetector** into `export.js` / `studio-v2.html` using the 4-layer compositing pipeline (`Section 5`).
4. **Upgrade Export to WebCodecs (`VideoEncoder`) + `OffscreenCanvas`** (with `MediaRecorder` fallback) for fast, crisp MP4/WebM exports that match the preview frame-for-frame.
