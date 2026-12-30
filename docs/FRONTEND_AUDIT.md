> **Historical audit notice:** This document records an older `origin/master` baseline. It is not the current branch's feature inventory or approved product specification. Current decisions: all 16 canonical templates are customer-accessible; ElevenLabs Scribe is the only customer ASR; central Drive is primary media storage; customer/admin login and Drive owner identities are separate. Use `FOUNDER_DECISION_LOG.md`, `PRODUCT_BACKLOG.md` and current tests for release truth.

# GANA CAPTIONS STUDIO — FRONTEND TECHNICAL & UX AUDIT

**Inspected Baseline**: Branch `feat/frontend-cloud-ready` created from `origin/master` (`d821f39f53d60625dee50afbf60d029fcc4e9f9b`) and cross-referenced against isolated backend prep docs (`prep/backend-framework` @ `e75fdad`).

---

## 1. Existing Working Features Preserved
* Video preview playback (`#mainVideoPlayer`), aspect-ratio switching (`9:16`, `16:9`, `1:1`), safe-zone overlay, magnetic center snapping, drag/reposition captions (`js/editor.js`).
* Interactive transcript editing, inline word-click/edit, split caption, search & replace, emoji inserter (`js/editor.js`, `js/app.js`).
* Synchronized timeline with playhead scrub, zoom, slide, trim, and `.SRT` / `.VTT` subtitle import/export (`js/timeline.js`, `js/transcription.js`).
* Telugu script, Tenglish transliteration, English translation toggle, and phrasing re-chunking (`js/transliteration.js`).
* `6` built-in caption style templates + custom template JSON import + visual Custom Template Builder (`js/templates.js`).
* MediaPipe selfie segmentation subject mask behind captions (`js/masking.js`).
* Client-side HTML5 Canvas + `MediaRecorder` real-time video export with optional watermark (`js/export.js`).

## 2. Critical Broken & Incomplete Interactions Found on `master`
1. **Broken Navigation (`switchView` missing)**: [js/app.js](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/js/app.js#L284), [#L348](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/js/app.js#L348), [#L368](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/js/app.js#L368) call `switchView('editor')` and `switchView('dashboard')`, which is undefined on `master`, crashing upload creation and project open clicks.
2. **Missing Product Screens**: [index.html](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/index.html) loads `css/landing.css` and `css/dashboard.css` while `#viewLanding`, `#viewDashboard`, `#projectsGrid`, `#backToProjectsBtn`, Auth UI (Sign In / Sign Up / Reset Password / Sign Out), and Account/Profile settings are completely absent.
3. **Media Persistence Gaps (`origin/master` baseline)**: On unmerged `master`, `ProjectStore.setCurrentProject` (`js/store.js:51`) clones projects via `JSON.parse(JSON.stringify(...))`, discarding live `Blob`/`File` references; `LocalDatabase` (`js/db.js:47`) resolves on `req.onsuccess` instead of `tx.oncomplete`; drag-drop upload (`js/app.js:75`) omits IndexedDB persistence.
4. **Honesty & Accuracy Drift**:
   * [index.html](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/index.html#L103) advertises `"66+ Creator & Premiere MOGRT Styles"` while `js/templates.js` contains **`6` built-in templates** (`gana_editorial_italic`, `gana_cinematic_kinetic`, `gana_mask_rise`, `gana_command_bar`, `gana_metric_counter`, `gana_hormozi_bold`).
   * [index.html](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/index.html#L79), [#L85](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/index.html#L85), and [#L167](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/index.html#L167) display `"🟢 AI: Ready"`, `"Gemini 3.5 Flash Ready"`, and `"🚀 Export MP4"` even when keys aren't verified or `MediaRecorder` outputs `video/webm`.
   * [js/app.js](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/js/app.js#L1510) hardcodes `'Sarvam AI'` progress label for all non-Gemini engines (`groq`, `elevenlabs`).
   * [js/app.js](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/js/app.js#L1708) initializes demo captions with `opacity: 100` while [js/editor.js](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/js/editor.js#L2955) multiplies by `100`, displaying `10000%`.
   * [js/transliteration.js](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/js/transliteration.js#L332) resets `textTelugu: ''` during `rechunkCaptions()`, destroying Telugu script when re-chunking captions.
   * [js/timeline.js](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/js/timeline.js#L245) renders synthetic `Math.sin` noise rather than actual decoded audio PCM waveform data.
   * [js/export.js](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/js/export.js#L661) omits `gana_hormozi_bold` inside `renderPremiumTemplateToCanvas()`.
5. **Responsive & Mobile Defects**:
   * [css/editor.css](file:///C:/Users/mogil/.gemini/antigravity/scratch/gana-frontend-cloud-ready/css/editor.css#L25) sets `overflow: hidden` on `.app-header`, clipping action controls at `1280px` / `1366px` / `768px` / `390px`.
   * `@media (max-width: 868px)` hides `.editor-sidebar-left` and `.editor-sidebar-right` without providing slide-up/drawer access to Transcript editing or Style Inspector controls on mobile/tablet screens.
6. **Missing SaaS Integration Layer**: No runtime environment configuration (`js/config.js`), centralized timeout/cancellation API client (`js/api-client.js`), Supabase Auth client (`js/auth.js`), signed R2/Storage uploader (`js/upload-client.js`), or cloud/local draft sync controller (`js/project-sync.js`).
