# Competitor Caption & Motion-Graphics Research Audit

*All observations below were captured via direct read-only browser inspection on 2026-12-25. Features behind paid plans, sign-in gates, or desktop installers are explicitly noted as uninspected.*

## 1. Comparison Table

| Product | Inspected URLs | Observed Style / Hierarchy | Word-Level Behavior | Positioning & Safe Zones | Account / Paywall Gates |
|---|---|---|---|---|---|
| **CapCut** | `capcut.com/tools/auto-caption-generator`, `capcut.com/resource/types-of-captions` | Categories: `Glow`, `Trending`, `Word`, `Frame`, `Aesthetic`, `Monoline`, `Multiline`, `Standard`, `Dual-language`, `Minimal`, `Uppercase impact` | Distinguishes `Word-by-word sync` vs `Highlight` (bold/color pop on key words) vs `Dynamic animated` (scale/slide/bounce) | Bottom-center lower-third above scrub bar; advises mobile layout testing | Interactive editor gated behind `/signup` / `/login` |
| **Adobe Premiere** | `helpx.adobe.com/.../create-styles-for-captions.html` | Track Styles & Linked Styles (`Fill`, multiple `Stroke`, `Background`, multiple `Shadow`, `Mask with Text`) | Track-level styling documented; no automatic word-level karaoke color/scale documented on this page | 9-zone `Align and Transform` grid + `Responsive Design – Position` | Requires Adobe Premiere Desktop installation |
| **VEED** | `veed.io/tools/.../dynamic-subtitles` | Named presets: `Handwritten`, `Whisper`, `Fusion`, `Glide`, `Pulse`; multi-size serif (`"create"` behind head + `"with the most"` below) | AI emphasis pops/resizes important words as spoken; timeline lets user click any word to toggle highlight | Upper-head behind speaker + mid/lower-third; `supersnap` avoids mouth | Clicking editor opened blank white screen; free exports have watermark |
| **Captions.ai** | `captions.ai/styles`, `captions.ai/styles/align` | 11 featured AI edit styles (`Tour`, `Strategist`, `Cozy`, `Vox-Style`, `Sequence`, `Open House`, `Aura`, `Bulletin`, `Tiles`, `Commentator`, `Chronicle`) + 42 guide styles | `Sequence` showed single-word glowing white caption; `Align` uses lower-third boxed phrase | Upper-third title/behind-speaker + lower-mid/lower-third captions; 9:16 + landscape toggle | File upload required before `"Create my video"` activates |
| **Samsaam.io** | `samsaam.io/editor` (prior session) | JSON-driven styles (e.g. `Flashy` / `highlight-stack` with `layoutMode: "splash"`, `splashSlots`, `lineStyles`) | `captions[].words[]` with `{ id, text, start, end, emphasis }`; offscreen `<canvas>` `getImageData` ink-bounds measurer (`opticalAnchor`) | `[data-video-stage]` over 720p proxy video; `--ft-hl` CSS highlight flow | WebCodecs (`VideoEncoder`) + `OffscreenCanvas` client export; FFmpeg server export for complex styles |

## 2. Key Engineering Takeaways for Gana Captions Studio

1. **Five Distinct Compositions Beat 60+ Shallow Presets:** Having 5 genuinely distinct compositions (`Clean`, `Kinetic`, `Editorial`, `Podcast`, `Cinematic Depth`) with real layout engines and shared preview/export state prevents drift and broken edge cases.
2. **Real Glyph Measurement:** Like Samsaam's offscreen canvas ink-bounds pass and Adobe's 9-zone responsive positioning, Gana must measure actual loaded font glyphs (including Telugu & Hindi combining marks) rather than wrapping by word count alone.
3. **Never Alter Speech Timing on Template Switch:** Switching a template is purely visual; canonical `startMs` / `endMs` word records must remain untouched.
4. **Honest Fallback for Depth/Masking:** Behind-the-person layering (`Gana Cinematic Depth`) must gracefully fall back to front-facing placement when segmentation is unavailable, never hiding spoken transcript text.
