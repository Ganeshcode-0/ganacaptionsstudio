import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT_DIR = Path(__file__).resolve().parents[2]


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def create_sample_video(out_path: Path) -> None:
    cmd = [
        "ffmpeg",
        "-y",
        "-f", "lavfi", "-i", "testsrc=duration=8:size=480x854:rate=30",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=8",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast",
        "-c:a", "aac", "-shortest",
        str(out_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg failed creating test video: {res.stderr}")


def run_browser_e2e(playwright, browser_name: str, channel: str | None, base_url: str, sample_video: Path, temp_dir: Path):
    print(f"\n=== Running E2E on {browser_name} ===")
    launch_opts = {"headless": True}
    if channel:
        launch_opts["channel"] = channel

    browser = playwright.chromium.launch(**launch_opts)
    context = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    page = context.new_page()

    console_errors = []
    page_errors = []
    bad_responses = []

    def on_console(msg):
        if msg.type == "error":
            # MediaPipe TFLite WASM writes its benign C++ INFO delegate line to stderr/console.error
            if msg.text.startswith("INFO: Created TensorFlow Lite"):
                return
            print(f"[{browser_name} CONSOLE ERROR]: {msg.text}")
            console_errors.append(msg.text)

    def on_page_error(err):
        print(f"[{browser_name} PAGE ERROR]: {err}")
        page_errors.append(str(err))

    def on_response(resp):
        if resp.status >= 500 or (resp.status == 401 and "/api/auth/" not in resp.url and "/api/projects" not in resp.url):
            bad_responses.append(f"{resp.status} {resp.url}")

    page.on("console", on_console)
    page.on("pageerror", on_page_error)
    page.on("response", on_response)
    page.route("https://fonts.googleapis.com/**", lambda route: route.fulfill(status=200, content_type="text/css", body=""))
    page.route("https://fonts.gstatic.com/**", lambda route: route.fulfill(status=200, content_type="font/woff2", body=b""))

    page.goto(base_url, wait_until="networkidle")

    # 0. Verify Clean Creator-First Landing: Live Hero Dropzone, Template Swatches, Script Toggle, Auth Modal & Zero Fake/Vendor UI
    assert page.is_visible("#landingDropzone"), "Hero live dropzone missing"
    assert page.locator("#landingTrySampleBtn").count() == 0, "Removed fake Try Sample Reel button should not exist"
    assert page.locator("#stickyDockSampleBtn").count() == 0, "Removed fake sticky sample button should not exist"
    assert page.locator("#landingTemplatesGrid .landing-swatch-card").count() >= 18, "Landing style swatches missing"

    # Verify real Sign In modal with Google OAuth button & active Email form (no AUTH_DEFERRED)
    page.click("#landingSignInBtn")
    page.wait_for_selector("#authModal", state="visible", timeout=5000)
    assert page.is_visible("#authGoogleSignInBtn"), "Continue with Google button missing in Auth modal"
    assert page.is_checked("#googleDriveSyncConsentChk"), "Google Drive storage consent must be pre-checked by default"
    assert page.is_enabled("#authSubmitBtn"), "Email sign-in submit button must be active"
    page.click("#authDriveTermsLink")
    page.wait_for_selector("#infoDialogModal.active", state="visible", timeout=3000)
    terms_body = page.locator("#infoDialogBody").inner_text()
    assert "Google Drive" in terms_body and "drive.file" in terms_body, f"Terms dialog missing Google Drive disclosure: {terms_body}"
    page.click("#closeInfoDialogBtn")
    page.wait_for_selector("#infoDialogModal.active", state="hidden", timeout=3000)
    page.click("#closeAuthModalBtn")
    page.wait_for_selector("#authModal", state="hidden", timeout=5000)

    if not channel:
        scratch_dir = Path(r"C:\Users\mogil\.gemini\antigravity\brain\3b7cee40-ab12-4616-b5e0-68f41c290357\scratch")
        scratch_dir.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(scratch_dir / "landing_hero.png"), full_page=False)
    page.click('#landingScriptPreviewToggle .script-pill[data-script-sample="telugu"]')
    assert "వైరల్" in page.locator("#landingTemplatesGrid").inner_text(), "Telugu script preview switch failed on landing"
    page.click('#landingTemplateFilterPills .landing-tab-pill[data-filter="Retro"]')
    assert page.locator('#landingTemplatesGrid .landing-swatch-card:has-text("Filmstrip")').count() == 1, "Filmstrip template missing from Retro"
    page.click('#landingTemplatesGrid .landing-swatch-card:has-text("Filmstrip")')
    assert "Filmstrip" in page.locator("#landingStyleNameLabel").inner_text()
    assert page.is_visible("#landingStickyDock"), "Sticky floating create dock did not appear on template select"
    if not channel:
        scratch_dir = Path(r"C:\Users\mogil\.gemini\antigravity\brain\3b7cee40-ab12-4616-b5e0-68f41c290357\scratch")
        scratch_dir.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(scratch_dir / "landing_new.png"), full_page=False)

    # 1. Enter Dashboard -> Verify Hero "+ New editing" Banner -> Upload real video (no exposed provider/API key UI)
    page.click("#heroDashboardBtn")
    page.wait_for_selector("#viewDashboard", state="visible", timeout=5000)
    assert page.is_visible("#dashboardHeroCreateCard"), "Dashboard hero create banner must be visible"
    assert page.locator("#dashboardTrySampleBtn").count() == 0, "Removed fake Dashboard Try Sample button should not exist"
    assert page.locator("#headerAiStatusBtn").count() == 0, "Internal AI vendor pill must stay hidden"
    assert page.locator("#settingsTabProviders").count() == 0, "Internal API key tab must stay hidden"

    page.click("#dashboardNewProjectBtn")
    page.wait_for_selector("#videoDropzone", state="visible", timeout=5000)
    page.set_input_files("#videoFileInput", str(sample_video))
    page.wait_for_selector("#fileInfoBar", state="visible", timeout=10000)
    if page.is_checked("#autoTranscribeCheck"):
        page.uncheck("#autoTranscribeCheck")
    page.click("#startProjectBtn")

    page.wait_for_selector("#viewEditor", state="visible", timeout=10000)
    page.wait_for_function("() => !!window.appStore?.currentProject && document.querySelector('#mainVideoPlayer')?.readyState >= 1", timeout=15000)

    # 2. Verify simplified first-time UI + Premiere multi-track timeline headers
    clean_slot_text = page.locator("#sidebarCleanDefaultSlot").inner_text()
    assert "Clean Default" in clean_slot_text, f"Expected Clean Default starter card, got: {clean_slot_text}"

    built_in_open = page.evaluate("() => Boolean(document.getElementById('builtInTemplatesDisclosure')?.open)")
    assert built_in_open is False, "Built-in templates disclosure must start collapsed"

    track_headers = page.locator("#timelineTrackHeadersList .timeline-track-header-row").all_inner_texts()
    joined_headers = " | ".join(track_headers)
    for label in ("V1", "A1", "C1", "T1", "T2"):
        assert label in joined_headers, f"Missing timeline header {label} in: {joined_headers}"

    # 3. Add captions, verify fixed preview stage does not shift on aspect ratio switch (16:9, custom, original, 9:16), Safe Fit, & single Properties button
    stage_box_916 = page.locator("#fixedPreviewStage").bounding_box()
    page.select_option("#toolbarAspectRatioSelect", "16:9")
    stage_box_169 = page.locator("#fixedPreviewStage").bounding_box()
    assert stage_box_916 and stage_box_169 and abs(stage_box_916["height"] - stage_box_169["height"]) < 2, f"Fixed preview stage shifted on aspect ratio change: {stage_box_916} vs {stage_box_169}"
    page.select_option("#toolbarAspectRatioSelect", "custom")
    page.wait_for_selector("#customRatioControls", state="visible")
    page.fill("#customRatioWidthInput", "1080")
    page.fill("#customRatioHeightInput", "1350")
    page.click("#applyCustomRatioBtn")
    custom_dims = page.evaluate("() => ({ r: window.appStore.currentProject.aspectRatio, w: window.appStore.currentProject.customWidth, h: window.appStore.currentProject.customHeight })")
    assert custom_dims == {"r": "custom", "w": 1080, "h": 1350}, f"Custom ratio did not persist: {custom_dims}"
    page.select_option("#toolbarAspectRatioSelect", "original")
    assert page.evaluate("() => window.appStore.currentProject.aspectRatio") == "original"
    page.select_option("#toolbarAspectRatioSelect", "9:16")

    page.click("#timelineAddCaptionBtn")
    page.wait_for_function("() => (window.appStore?.currentProject?.captions?.length || 0) === 1")
    assert page.locator(".canvas-edit-handle").count() >= 1, "Top-right edit handle missing on selected canvas overlay"
    assert page.locator(".canvas-dup-handle").count() >= 1, "Bottom-left duplicate handle missing on selected canvas overlay"
    assert page.locator(".handle-se").count() >= 1, "Bottom-right scale handle missing"
    assert page.locator(".caption-floating-toolbar .cft-btn").count() == 1, "Floating canvas toolbar must have only 1 Properties trigger button"
    assert page.locator('.caption-floating-toolbar [data-cft="properties"]').count() == 1, "Single Properties button missing"
    page.click('.caption-floating-toolbar [data-cft="properties"]')
    assert page.evaluate("() => Boolean(document.getElementById('inspectorAppearanceAccordion')?.open)"), "Clicking Properties pill must open Appearance (fill/stroke/shadow/glow) on the right"

    # Verify Safe-Zone Fit clears Like/Share/Profile UI coordinates
    page.evaluate("""() => {
      const c = window.appStore.currentProject.captions[0];
      c.x = 92; c.y = 92;
      window.editorController.renderCaptionOverlay();
    }""")
    page.click("#fitCaptionsSafeBtn")
    fitted_pos = page.evaluate("() => ({ x: window.appStore.currentProject.captions[0].x, y: window.appStore.currentProject.captions[0].y })")
    assert fitted_pos["x"] <= 72 and fitted_pos["y"] <= 78, f"Fit Safe did not move caption clear of Reels social/profile UI: {fitted_pos}"

    # Test insert after (+), live text edit, editable start/end time, and Merge next
    page.click(".insert-after-cue-btn >> nth=0")
    page.wait_for_function("() => (window.appStore?.currentProject?.captions?.length || 0) === 2")
    assert page.locator(".cue-start-input").count() == 2 and page.locator(".cue-end-input").count() == 2, "Editable cue time inputs missing"

    # Edit cue 1 live -> preview & timeline must update immediately without losing cue 2 styling
    cue1_text = page.locator("#sidebarCaptionList .caption-card-text").first
    cue1_text.click()
    cue1_text.fill("LIVE SYNCED TEXT")
    page.evaluate("() => window.editorController.seek(0.2)")
    preview_txt = " | ".join(page.locator("#captionFrontOverlayLayer, #captionOverlayLayer").all_inner_texts())
    caps_dbg = page.evaluate("() => window.appStore.currentProject.captions.map(c => ({id: c.id, text: c.text, start: c.start, end: c.end, scriptMode: window.appStore.currentProject.scriptMode}))")
    assert "LIVE SYNCED TEXT" in preview_txt, f"Live caption edit did not sync to preview: {preview_txt} | caps={caps_dbg}"

    # Verify Kalakar UX: Caption Tools drawer, clickable word tokens, searchable font picker, and rail Masking toggle
    page.click("#toggleCaptionToolsBtn")
    assert page.is_visible("#captionToolsDrawer"), "Caption Tools drawer did not open"
    page.click("#toggleCaptionToolsBtn")

    page.evaluate("() => { if (window.personMaskEngine) { window.personMaskEngine.ensureLoaded = async () => false; } }")
    page.click("#railMaskingBtn")
    assert page.is_visible("#tabCaptions"), "Clicking #railMaskingBtn must keep Captions tab visible"

    page.evaluate("() => window.editorController.selectItem('caption', window.appStore.currentProject.captions[0].id)")
    word_chips = page.locator("#sidebarCaptionList .kalakar-word-chip")
    assert word_chips.count() >= 2, f"Expected clickable word chips for selected caption, got {word_chips.count()}"
    word_chips.nth(1).click()
    emphasized_state = page.evaluate("() => Boolean(window.appStore.currentProject.captions[0].words?.[1]?.isKeyword)")
    assert emphasized_state is True, "Clicking a Kalakar word chip must toggle word emphasis"

    page.click("#kalakarFontTrigger")
    page.wait_for_selector("#kalakarFontPopover", state="visible")
    page.fill("#kalakarFontSearchInput", "Oswald")
    page.click('#kalakarFontOptionsList .kalakar-font-option-btn:has-text("Oswald")')
    chosen_font = page.evaluate("() => window.appStore.currentProject.captions[0].fontFamily || ''")
    assert "Oswald" in chosen_font, f"Searchable font picker did not apply Oswald: {chosen_font}"

    if not channel:
        scratch_dir = Path(r"C:\Users\mogil\.gemini\antigravity\brain\3b7cee40-ab12-4616-b5e0-68f41c290357\scratch")
        scratch_dir.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(scratch_dir / "studio_kalakar.png"), full_page=False)

    # Verify independent Glow + Shadow + Bottom Action Bar controls exist
    assert page.locator("#glowEnableToggle").count() == 1, "Independent Glow toggle missing"
    assert page.locator("#shadowEnableToggle").count() == 1, "Independent Shadow toggle missing"
    for act_id in ("#actionBarReplaceBtn", "#actionBarSplitBtn", "#actionBarDuplicateBtn", "#actionBarTtsBtn", "#actionBarDeleteBtn"):
        assert page.is_visible(act_id), f"Bottom action button missing: {act_id}"

    # Apply Retro template to cue 1 only -> verify independent styling doesn't overwrite cue 2
    page.evaluate("() => window.editorController.selectItem('caption', window.appStore.currentProject.captions[0].id)")
    page.click('[data-tab="tabTemplates"]')
    page.click('.template-pill-btn[data-filter="Retro"]')
    page.click('.studio-template-card:has-text("Folio")')
    assert page.locator(".studio-template-selected-check").count() >= 1, "Selected template check state missing"
    tpl_ids = page.evaluate("() => window.appStore.currentProject.captions.map(c => c.templateId || 'clean_default')")
    assert tpl_ids[0] == 'preset_folio' and tpl_ids[1] != 'preset_folio', f"Template styling was not independent per caption: {tpl_ids}"
    page.click('[data-tab="tabCaptions"]')

    page.click(".merge-next-cue-btn >> nth=0")
    page.wait_for_function("() => (window.appStore?.currentProject?.captions?.length || 0) === 1")

    overlay_items_1 = page.locator("#captionFrontOverlayLayer .interactive-caption, #captionOverlayLayer .interactive-caption").count()
    assert overlay_items_1 >= 1, "Expected caption rendered in preview"
    frame_bounds_check = page.evaluate("""() => {
      const f = document.getElementById('previewFrame')?.getBoundingClientRect();
      const caps = Array.from(document.querySelectorAll('#captionFrontOverlayLayer .interactive-caption, #captionOverlayLayer .interactive-caption'));
      if (!f || caps.length === 0) return { ok: false, reason: 'missing frame or captions' };
      for (const el of caps) {
        const r = el.getBoundingClientRect();
        if (r.width > f.width * 0.96 || r.left < f.left - 6 || r.right > f.right + 6) {
          return { ok: false, reason: `overflow frame=(${f.left},${f.right}) cap=(${r.left},${r.right}) w=${r.width}/${f.width}` };
        }
      }
      return { ok: true };
    }""")
    assert frame_bounds_check["ok"], f"Caption overflowed video frame: {frame_bounds_check}"

    # Verify CapCut-style quality selector options exist inside Export modal
    quality_opts = page.evaluate("() => Array.from(document.querySelectorAll('#exportResolutionSelect option')).map(o => o.value)")
    for q_val in ("original", "4k", "1080p", "720p", "480p", "360p"):
        assert q_val in quality_opts, f"Missing CapCut export quality '{q_val}' in {quality_opts}"

    # 4. Add Headline + Burst at playhead 0 -> must go to project.textLayers (independent from project.captions)
    page.evaluate("() => { window.editorController.seek(0.0); }")
    page.click('[data-tab="tabText"]')
    page.click("#quickAddHeadlineBtn")
    page.click("#quickAddBurstBtn")

    counts = page.evaluate("() => ({ caps: window.appStore.currentProject.captions.length, texts: window.appStore.currentProject.textLayers.length })")
    assert counts["caps"] == 1, f"Expected 1 caption (text layers must not pollute captions), got {counts}"
    assert counts["texts"] == 2, f"Expected 2 textLayers, got {counts}"

    # Seek to 0.5s so caption + both text layers overlap simultaneously and verify all 3 render simultaneously!
    page.evaluate("() => { window.editorController.seek(0.5); }")
    simultaneous_count = page.locator("#captionFrontOverlayLayer .interactive-caption, #captionOverlayLayer .interactive-caption").count()
    assert simultaneous_count == 3, f"Expected 3 simultaneous layers (1 caption + 2 text overlays), got {simultaneous_count}"

    # 5. Edit selected text layer via right Inspector Basic & Timing + Split at playhead (S)
    page.evaluate("""() => {
      const layers = window.appStore.currentProject.textLayers;
      window.editorController.selectItem('text', layers[0].id);
      window.editorController.seek(1.0);
    }""")
    page.wait_for_selector("#inspectorAccordionBody", state="visible")
    page.fill("#inspBasicTextInput", "INDEPENDENT LAYER 1")
    page.dispatch_event("#inspBasicTextInput", "input")

    page.click("#timelineSplitBtn")
    after_split = page.evaluate("() => ({ caps: window.appStore.currentProject.captions.length, texts: window.appStore.currentProject.textLayers.length })")
    assert after_split["caps"] == 1, f"Splitting text layer must not change caption count: {after_split}"
    assert after_split["texts"] == 3, f"Expected 3 text layers after split, got: {after_split}"

    # 6. Zoom in/out & Fit verification
    zoom_before = page.locator("#timelineZoomLabel").inner_text()
    page.click("#zoomInBtn")
    zoom_after_in = page.locator("#timelineZoomLabel").inner_text()
    assert zoom_before != zoom_after_in, f"Zoom In did not change zoom label ({zoom_before} vs {zoom_after_in})"
    page.click("#zoomOutBtn")
    page.click("#timelineFitBtn")

    # 7. Reload page & verify IndexedDB persistence of captions + textLayers + captionTracks + Resume Where Stopped
    page.evaluate("() => window.editorController.seek(1.4)")
    proj_id = page.evaluate("() => window.appStore.currentProject.id")
    page.reload(wait_until="networkidle")
    page.wait_for_function("() => Boolean(document.querySelector('#viewEditor, #viewDashboard, #viewLanding'))", timeout=10000)
    if page.is_visible("#viewLanding"):
        assert page.is_visible("#landingResumeDraftBtn"), "Resume Draft pill missing on landing"
        page.click("#heroDashboardBtn")
        page.wait_for_selector("#viewDashboard", state="visible", timeout=5000)
        page.click(f'.project-card[data-project-id="{proj_id}"] .open-proj-btn')
    elif page.is_visible("#viewDashboard"):
        assert page.is_visible("#dashboardResumeDraftBtn"), "Resume Draft pill missing on dashboard"
        page.click(f'.project-card[data-project-id="{proj_id}"] .open-proj-btn')
    elif page.is_visible("#viewEditor"):
        page.click("#backToProjectsBtn")
        page.wait_for_selector("#viewDashboard", state="visible", timeout=5000)
        assert page.is_visible("#dashboardResumeDraftBtn"), "Resume Draft pill missing on dashboard"
        assert page.locator(f'.project-card[data-project-id="{proj_id}"] .proj-kebab-btn').count() == 1, "Three-dot menu missing on project card"
        page.click(f'.project-card[data-project-id="{proj_id}"] .project-thumbnail')

    page.wait_for_selector("#viewEditor", state="visible", timeout=10000)
    page.wait_for_function("() => (window.appStore?.currentProject?.textLayers?.length || 0) === 3", timeout=10000)
    page.wait_for_function("() => Number(window.editorController?.currentTime || 0) >= 1.2", timeout=10000)

    # 8. Custom Template Builder & Case Cycle: create, save, edit, duplicate
    page.click('[data-tab="tabTemplates"]')
    page.click("#templatesCaseToggleBtn")
    page.click("#openCustomTemplateBuilderBtn")
    page.wait_for_selector("#customTemplateModal.active", state="visible")
    page.fill("#customTplNameInput", "E2E Neon Creator")
    page.fill("#customTplStrokeInput", "4")
    page.click("#saveAndApplyCustomTemplateBtn")
    page.wait_for_selector("#customTemplateModal.active", state="hidden")
    assert page.locator(".edit-custom-tpl-btn").count() >= 1, "Custom template edit button missing"
    page.click(".dup-custom-tpl-btn >> nth=0")
    custom_tpl_count = page.evaluate("() => window.templateManager.customTemplates.length")
    assert custom_tpl_count >= 2, f"Expected >=2 custom templates after duplicate, got {custom_tpl_count}"

    # Verify Text-to-Template Studio prompt creates an editable custom template & applies live
    page.fill("#textToTemplatePromptInput", "bold gold cyan glow no stroke")
    page.click("#generateTextTemplateBtn")
    prompt_tpl_state = page.evaluate("() => ({ cnt: window.templateManager.customTemplates.length, cap: window.appStore.currentProject.captions[0] })")
    assert prompt_tpl_state["cnt"] >= 3 and prompt_tpl_state["cap"].get("hasGlow") is True and prompt_tpl_state["cap"].get("strokeWidth") == 0, f"Text-to-Template failed: {prompt_tpl_state}"

    # Verify HUD toolbar sits above #previewFrame without overlapping, and fullscreen preserves 9:16 aspect ratio
    hud_check = page.evaluate("""() => {
      const hud = document.querySelector('.viewport-hud')?.getBoundingClientRect();
      const frame = document.getElementById('previewFrame')?.getBoundingClientRect();
      return { hudBottom: hud?.bottom ?? 0, frameTop: frame?.top ?? 0 };
    }""")
    assert hud_check["hudBottom"] <= hud_check["frameTop"] + 2, f"HUD overlaps previewFrame: {hud_check}"

    page.click("#hudFullscreenBtn")
    page.wait_for_function("() => Boolean(document.fullscreenElement) || document.getElementById('fixedPreviewStage')?.classList.contains('is-stage-fullscreen')", timeout=5000)
    fs_ratio = page.evaluate("""() => {
      const fsFrame = document.getElementById('previewFrame')?.getBoundingClientRect();
      return fsFrame ? (fsFrame.width / Math.max(1, fsFrame.height)) : 0;
    }""")
    assert 0.50 <= fs_ratio <= 0.62, f"Fullscreen broke 9:16 ratio: {fs_ratio}"
    page.evaluate("""() => {
      if (document.fullscreenElement) return document.exitFullscreen();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }""")
    page.wait_for_function("() => !document.fullscreenElement && !document.getElementById('fixedPreviewStage')?.classList.contains('is-stage-fullscreen')", timeout=5000)

    # Verify Gana Unsaid applies and stays inside 9:16 safe zone
    unsaid_check = page.evaluate("""() => {
      const tpl = window.templateManager?.getTemplateById?.('preset_gana_unsaid');
      if (!tpl) return { ok: false, reason: 'missing preset_gana_unsaid' };
      const cap = window.appStore.currentProject.captions[0];
      if (cap) window.editorController.selectItem('caption', cap.id);
      const btn = document.querySelector('[data-tpl-id="preset_gana_unsaid"]');
      if (btn) btn.click();
      return { ok: true, y: window.appStore.currentProject.captions[0]?.y, font: window.appStore.currentProject.captions[0]?.fontFamily };
    }""")
    assert unsaid_check.get("ok") and float(unsaid_check.get("y") or 99) <= 72, f"Gana Unsaid safe-zone check failed: {unsaid_check}"

    # 9. Test Burn-in (5s) & verify downloaded video with ffprobe + frame render
    page.evaluate("() => window.editorController.seek(0.2)")
    page.click("#testBurnIn5sBtn")
    page.wait_for_selector("#exportDownloadBtn", state="visible", timeout=35000)

    with page.expect_download() as dl_info:
        page.click("#exportDownloadBtn")
    download = dl_info.value
    exported_path = temp_dir / f"{browser_name}_burnin.webm"
    download.save_as(str(exported_path))
    assert exported_path.exists() and exported_path.stat().st_size > 10000, "Exported burn-in video is missing or too small"

    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(exported_path)],
        capture_output=True, text=True
    )
    assert probe.returncode == 0, f"ffprobe failed on burned-in export: {probe.stderr}"
    probe_json = json.loads(probe.stdout)
    stream_types = {s.get("codec_type") for s in probe_json.get("streams", [])}
    assert "video" in stream_types, f"No video stream in burned-in export: {stream_types}"

    frame_png = temp_dir / f"{browser_name}_frame.png"
    subprocess.run(
        ["ffmpeg", "-y", "-ss", "0.5", "-i", str(exported_path), "-frames:v", "1", str(frame_png)],
        capture_output=True, check=True
    )
    assert frame_png.exists() and frame_png.stat().st_size > 1000, "Extracted frame from burned-in video failed"

    page.click("#closeExportModalBtn")

    # 9b. Test KINETIC_DUAL_LAYER_REFERENCE_V1 reusable preset, 3-layer separation, & real MP4 export
    page.evaluate("""() => {
      const words = [
        { text: 'Being', start: 0.1, end: 0.35, confidence: 0.96 },
        { text: 'a', start: 0.35, end: 0.5, confidence: 0.95 },
        { text: 'luxury', start: 0.5, end: 0.95, confidence: 0.98 },
        { text: 'agent', start: 0.95, end: 1.4, confidence: 0.97 },
        { text: 'for', start: 1.4, end: 1.6, confidence: 0.94 },
        { text: 'a', start: 1.6, end: 1.75, confidence: 0.93 },
        { text: '$300K', start: 1.75, end: 2.45, confidence: 0.99 },
        { text: 'listing', start: 2.45, end: 3.1, confidence: 0.95 },
        { text: 'take', start: 3.15, end: 3.45, confidence: 0.96 },
        { text: 'that', start: 3.45, end: 3.7, confidence: 0.95 },
        { text: 'step', start: 3.7, end: 4.3, confidence: 0.98 }
      ];
      window.appStore.updateCurrentProject({
        alignedWords: words,
        captions: [{ id: 'tmp_sup_1', trackId: 'C1', start: 0.1, end: 4.3, text: words.map(w => w.text).join(' '), words }],
        textLayers: []
      }, false);
    }""")
    page.click('.quick-tpl-chip[data-tpl-id="KINETIC_DUAL_LAYER_REFERENCE_V1"]')
    page.wait_for_function("() => window.appStore?.currentProject?.activeStylePresetId === 'KINETIC_DUAL_LAYER_REFERENCE_V1'")
    k_state = page.evaluate("""() => {
      const p = window.appStore.currentProject;
      return {
        preset: p.activeStylePresetId,
        sup: p.captions.map(c => ({ text: c.text, italic: c.fontStyle, color: c.color, hasBubble: c.hasBubble })),
        emp: p.textLayers.map(t => ({ text: t.text, role: t.kineticRole, color: t.color, y: t.y, trackId: t.trackId }))
      };
    }""")
    assert len(k_state["sup"]) >= 1 and all(c["italic"] == "italic" and c["color"] == "#F2F0F0" and not c["hasBubble"] for c in k_state["sup"]), f"Invalid supporting layer: {k_state}"
    assert any(t["text"] == "LUXURY AGENT" for t in k_state["emp"]) and any(t["text"] == "$300K" and t["role"] == "callout" for t in k_state["emp"]), f"Invalid emphasis/callout layers: {k_state}"

    page.evaluate("() => { window.editorController.seek(0.7); window.editorController.renderCaptionOverlay(); }")
    if not channel:
        scratch_dir = Path(r"C:\Users\mogil\.gemini\antigravity\brain\3b7cee40-ab12-4616-b5e0-68f41c290357\scratch")
        page.screenshot(path=str(scratch_dir / "studio_kinetic_dual_layer.png"), full_page=False)

        page.evaluate("() => window.editorController.seek(0.1)")
        page.click("#testBurnIn5sBtn")
        page.wait_for_selector("#exportDownloadBtn", state="visible", timeout=35000)
        with page.expect_download() as kdl_info:
            page.click("#exportDownloadBtn")
        k_webm = scratch_dir / "kinetic_dual_layer_demo.webm"
        k_mp4 = scratch_dir / "kinetic_dual_layer_demo.mp4"
        kdl_info.value.save_as(str(k_webm))
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(k_webm), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", str(k_mp4)],
            capture_output=True, check=True
        )
        assert k_mp4.exists() and k_mp4.stat().st_size > 15000, "Rendered Kinetic Dual-Layer MP4 missing"
        subprocess.run(["ffmpeg", "-y", "-ss", "0.7", "-i", str(k_mp4), "-frames:v", "1", str(scratch_dir / "kinetic_frame_1.png")], capture_output=True, check=True)
        subprocess.run(["ffmpeg", "-y", "-ss", "1.95", "-i", str(k_mp4), "-frames:v", "1", str(scratch_dir / "kinetic_frame_2.png")], capture_output=True, check=True)
        subprocess.run(["ffmpeg", "-y", "-ss", "3.85", "-i", str(k_mp4), "-frames:v", "1", str(scratch_dir / "kinetic_frame_3.png")], capture_output=True, check=True)
        page.click("#closeExportModalBtn")

    # 10. Verify Safe Zone Social Overlay toggle & workspaces (Rough Cut + NLE Bridge)
    page.click("#hudSafeZoneBtn")
    assert page.is_visible("#safeAreaOverlay"), "Safe Zone overlay did not show on click"
    if not channel:
        scratch_dir = Path(r"C:\Users\mogil\.gemini\antigravity\brain\3b7cee40-ab12-4616-b5e0-68f41c290357\scratch")
        page.screenshot(path=str(scratch_dir / "studio_safezone.png"), full_page=False)
    page.click("#hudSafeZoneBtn")

    page.click("#studioWorkspaceMenuBtn")
    page.click("#workspaceBtnRoughCut")
    page.wait_for_selector("#workspaceRoughCut", state="visible")
    page.click("#studioWorkspaceMenuBtn")
    page.click("#workspaceBtnNleBridge")
    page.wait_for_selector("#workspaceNleBridge", state="visible")
    page.click("#studioWorkspaceMenuBtn")
    page.click("#workspaceBtnCaptions")
    page.wait_for_selector("#workspaceCaptionStudio", state="visible")

    # 11. Verify Consistent Creator Portrait Depth Compositing via Real Video Upload from Landing
    if not channel:
        scratch_dir = Path(r"C:\Users\mogil\.gemini\antigravity\brain\3b7cee40-ab12-4616-b5e0-68f41c290357\scratch")
        portrait_mp4 = temp_dir / "creator_portrait_test.mp4"
        portrait_img = ROOT_DIR / "assets" / "gana_creator_portrait.jpg"
        subprocess.run([
            "ffmpeg", "-y", "-loop", "1", "-i", str(portrait_img),
            "-f", "lavfi", "-i", "sine=frequency=440:duration=4",
            "-vf", "scale=540:960:force_original_aspect_ratio=increase,crop=540:960,format=yuv420p",
            "-t", "4", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest", str(portrait_mp4)
        ], capture_output=True, check=True)

        page.goto(base_url, wait_until="networkidle")
        page.wait_for_selector('.landing-swatch-card[data-landing-tpl-id="KINETIC_DUAL_LAYER_REFERENCE_V1"]', state="visible")
        kinetic_card = page.locator('.landing-swatch-card[data-landing-tpl-id="KINETIC_DUAL_LAYER_REFERENCE_V1"]')
        kinetic_card.scroll_into_view_if_needed()
        page.wait_for_function("""() => {
          const imgs = Array.from(document.querySelectorAll('.landing-swatch-card[data-landing-tpl-id="KINETIC_DUAL_LAYER_REFERENCE_V1"] img'));
          return imgs.length === 2 && imgs.every(img => img.complete && img.naturalWidth > 0);
        }""")
        page.screenshot(path=str(scratch_dir / "landing_templates_portrait.png"), full_page=False)

        kinetic_card.click()
        page.set_input_files("#landingFileInput", str(portrait_mp4))
        page.wait_for_selector("#landingStickyDock", state="visible", timeout=5000)
        if page.is_checked("#landingAutoTranscribeCheck"):
            page.uncheck("#landingAutoTranscribeCheck")
        page.click("#stickyDockCreateBtn")
        page.wait_for_selector("#viewEditor", state="visible", timeout=15000)
        page.wait_for_function("() => !!window.appStore?.currentProject && document.querySelector('#mainVideoPlayer')?.readyState >= 2", timeout=15000)
        page.evaluate("""() => {
          const words = [
            { text: 'Being', start: 0.1, end: 0.35, confidence: 0.96 },
            { text: 'a', start: 0.35, end: 0.5, confidence: 0.95 },
            { text: 'luxury', start: 0.5, end: 0.95, confidence: 0.98 },
            { text: 'agent', start: 0.95, end: 1.4, confidence: 0.97 },
            { text: 'for', start: 1.4, end: 1.6, confidence: 0.94 },
            { text: '$300K', start: 1.6, end: 2.3, confidence: 0.99 },
            { text: 'take', start: 2.4, end: 2.8, confidence: 0.96 },
            { text: 'that', start: 2.8, end: 3.1, confidence: 0.95 },
            { text: 'step', start: 3.1, end: 3.7, confidence: 0.98 }
          ];
          window.appStore.updateCurrentProject({
            alignedWords: words,
            captions: [{ id: 'tmp_depth_1', trackId: 'C1', start: 0.1, end: 3.7, text: words.map(w => w.text).join(' '), words }],
            textLayers: []
          }, false);
        }""")
        page.click('.quick-tpl-chip[data-tpl-id="KINETIC_DUAL_LAYER_REFERENCE_V1"]')
        page.evaluate("""() => {
          if (!window.appStore?.currentProject?.personMaskEnabled) {
            document.getElementById('hudPersonMaskBtn')?.click();
          }
        }""")
        page.wait_for_function("() => window.appStore?.currentProject?.personMaskEnabled === true && window.personMaskEngine?.isReady(document.querySelector('#mainVideoPlayer'))", timeout=15000)

        page.evaluate("() => { window.editorController.seek(0.85); window.editorController.renderCaptionOverlay(); window.editorController.renderPersonMaskFrame(); }")
        page.wait_for_function("""() => {
          const c = document.getElementById('personForegroundCanvas');
          if (!c || getComputedStyle(c).display === 'none' || !c.width) return false;
          const d = c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
          return d[3] > 180;
        }""", timeout=10000)
        depth_state = page.evaluate("""() => ({
          behind: document.getElementById('captionOverlayLayer')?.innerText || '',
          front: document.getElementById('captionFrontOverlayLayer')?.innerText || '',
          maskDisplay: getComputedStyle(document.getElementById('personForegroundCanvas')).display
        })""")
        assert "LUXURY AGENT" in depth_state["behind"], f"Expected behind-person emphasis in depth layer, got: {depth_state}"
        assert "BEING" in depth_state["front"].upper() or "Being" in depth_state["front"], f"Expected supporting speech in front layer, got: {depth_state}"
        page.screenshot(path=str(scratch_dir / "studio_creator_behind_person.png"), full_page=False)

        page.click('.sidebar-tab-btn[data-tab="tabTemplates"]')
        page.evaluate("() => { const d = document.getElementById('builtInTemplatesDisclosure'); if (d) d.open = true; }")
        page.wait_for_selector('#tabTemplates .studio-template-card.is-portrait-card', state="visible")
        page.wait_for_function("""() => {
          const imgs = Array.from(document.querySelectorAll('#tabTemplates .studio-template-card.is-portrait-card img'));
          return imgs.length === 2 && imgs.every(img => img.complete && img.naturalWidth > 0);
        }""")
        page.locator('#tabTemplates .studio-template-card.is-portrait-card').scroll_into_view_if_needed()
        page.screenshot(path=str(scratch_dir / "studio_templates_portrait.png"), full_page=False)
        page.click('.sidebar-tab-btn[data-tab="tabCaptions"]')

        page.evaluate("() => window.editorController.seek(0.1)")
        page.click("#testBurnIn5sBtn")
        page.wait_for_selector("#exportDownloadBtn", state="visible", timeout=35000)
        with page.expect_download() as cdl_info:
            page.click("#exportDownloadBtn")
        c_webm = scratch_dir / "creator_behind_demo.webm"
        c_mp4 = scratch_dir / "creator_behind_demo.mp4"
        cdl_info.value.save_as(str(c_webm))
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(c_webm), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", str(c_mp4)],
            capture_output=True, check=True
        )
        assert c_mp4.exists() and c_mp4.stat().st_size > 15000, "Rendered creator behind-person MP4 missing"
        subprocess.run(["ffmpeg", "-y", "-ss", "0.75", "-i", str(c_mp4), "-frames:v", "1", str(scratch_dir / "creator_behind_frame.png")], capture_output=True, check=True)
        subprocess.run(["ffmpeg", "-y", "-ss", "1.85", "-i", str(c_mp4), "-frames:v", "1", str(scratch_dir / "creator_behind_callout_frame.png")], capture_output=True, check=True)
        page.click("#closeExportModalBtn")

    assert not page_errors, f"{browser_name} page errors: {page_errors}"
    assert not console_errors, f"{browser_name} console errors: {console_errors}"
    assert not bad_responses, f"{browser_name} unexpected HTTP responses: {bad_responses}"
    print(f"PASSED {browser_name}: 3 simultaneous layers, split, reload persistence, custom templates, 5s burn-in ({exported_path.stat().st_size} bytes, streams={sorted(stream_types)}), workspaces.")
    browser.close()


def main():
    temp_dir = Path(tempfile.mkdtemp(prefix="gana-e2e-"))
    sample_video = temp_dir / "sample_source.mp4"
    create_sample_video(sample_video)

    port = find_free_port()
    env = os.environ.copy()
    env.update({
        "NODE_ENV": "test",
        "HOST": "127.0.0.1",
        "PORT": str(port),
        "STORAGE_MODE": "local-first",
        "ALLOWED_FRONTEND_ORIGINS": f"http://127.0.0.1:{port}",
        "SUPABASE_URL": "https://example.supabase.co",
        "SUPABASE_PUBLISHABLE_KEY": "sb_publishable_local_test",
        "MEDIA_STORAGE_ROOT": str(temp_dir / "media"),
        "UPLOAD_DIR": str(temp_dir / "uploads"),
    })

    server_proc = subprocess.Popen(
        ["node", "backend/src/server.js"],
        cwd=str(ROOT_DIR),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    try:
        # Wait for /health
        import urllib.request
        base_url = f"http://127.0.0.1:{port}"
        ready = False
        for _ in range(40):
            try:
                with urllib.request.urlopen(f"{base_url}/health", timeout=1) as r:
                    if r.status == 200:
                        ready = True
                        break
            except Exception:
                time.sleep(0.25)
        if not ready:
            raise RuntimeError("Local backend server did not become healthy in time.")

        with sync_playwright() as p:
            run_browser_e2e(p, "Chromium", None, base_url, sample_video, temp_dir)
            try:
                run_browser_e2e(p, "Microsoft Edge", "msedge", base_url, sample_video, temp_dir)
            except Exception as edge_err:
                if "executable doesn't exist" in str(edge_err).lower():
                    print(f"SKIP Edge: {edge_err}")
                else:
                    raise

    finally:
        server_proc.terminate()
        try:
            out, _ = server_proc.communicate(timeout=5)
        except subprocess.TimeoutExpired:
            server_proc.kill()
            out, _ = server_proc.communicate()
        shutil.rmtree(temp_dir, ignore_errors=True)

    assert "[object Object]" not in (out or ""), f"Server log contained [object Object]:\n{out}"
    print("Server logs verified clean (zero [object Object]).")


if __name__ == "__main__":
    main()
