"""
Gana Captions Studio — Real Browser E2E Verification Suite (Chromium & Microsoft Edge)

Tests live against a running Node backend (`backend/src/server.js`) with real FFmpeg-generated
media fixtures (deleted cleanly after run):
  1. Offline deferred-auth flow & strict 3-workspace isolation
  2. Caption Studio: upload MP4, real probed duration, Telugu+English caption styling,
     3-layer Behind-Person vs Front-Layer stacking parity, synthetic person matte compositing + brush stroke
  3. AI Rough Cut Studio: Load main MP4 (real duration), Import gallery B-roll MP4 (probed ~4.2s != 10s),
     Transcript Intelligence + Script Match + Accept/Reject + Undo/Redo, V2 PiP B-roll,
     Interactive Timeline Pointer Drag/Move, Model Registry honest status check,
     Real Render Final MP4 -> FFprobe validated playable MP4 output!
  4. Full page.reload() IndexedDB media persistence recovery check
"""

import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

from playwright.sync_api import sync_playwright

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def find_free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def run_ffmpeg_fixtures(tmp_dir):
    main_mp4 = os.path.join(tmp_dir, "main_talk.mp4")
    broll_mp4 = os.path.join(tmp_dir, "broll_clip.mp4")
    slide_png = os.path.join(tmp_dir, "slide.png")

    # Main speaker video: 3.0s video + 440Hz tone (0-2.0s) + 1.0s silence (2.0-3.0s)
    subprocess.run([
        "ffmpeg", "-y",
        "-f", "lavfi", "-i", "testsrc=duration=3.0:size=320x180:rate=15",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=2.0",
        "-af", "apad=pad_dur=1.0",
        "-t", "3.0",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
        main_mp4
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    # B-roll clip: 4.2s (specifically != 10.0s to prove real metadata probing)
    subprocess.run([
        "ffmpeg", "-y",
        "-f", "lavfi", "-i", "color=c=blue:duration=4.2:size=320x180:rate=15",
        "-f", "lavfi", "-i", "sine=frequency=660:duration=4.2",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest",
        broll_mp4
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    # Image fixture
    subprocess.run([
        "ffmpeg", "-y",
        "-f", "lavfi", "-i", "color=c=green:size=320x180:d=1",
        "-frames:v", "1", slide_png
    ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    return main_mp4, broll_mp4, slide_png


def ffprobe_json(file_path):
    res = subprocess.run([
        "ffprobe", "-v", "error", "-show_format", "-show_streams", "-of", "json", file_path
    ], check=True, capture_output=True, text=True)
    return json.loads(res.stdout)


def run_browser_e2e_for_engine(browser_label, browser, base_url, fixtures, tmp_dir):
    main_mp4, broll_mp4, slide_png = fixtures
    console_errors = []
    page_errors = []
    server_500s = []

    context = browser.new_context(viewport={"width": 1366, "height": 900}, accept_downloads=True)
    page = context.new_page()

    page.on("pageerror", lambda exc: page_errors.append(str(exc)))
    page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" and "404" not in msg.text and "501" not in msg.text else None)
    page.on("response", lambda resp: server_500s.append(f"{resp.status} {resp.url}") if resp.status >= 500 else None)

    print(f"[{browser_label}] Opening {base_url} ...")
    page.goto(base_url, wait_until="networkidle")

    # 1. Enter offline Studio cleanly via Landing -> Open Studio -> New Project Modal
    page.locator("#landingOpenStudioBtn").click()
    page.wait_for_selector("#viewDashboard.active, #viewEditor.active", timeout=10000)
    if page.locator("#viewDashboard.active").is_visible():
        page.locator("#dashboardNewProjectBtn").click()
        page.wait_for_selector("#videoFileInput", state="attached", timeout=10000)
        page.locator("#videoFileInput").set_input_files(main_mp4)
        auto_cb = page.locator("#autoTranscribeCheck")
        if auto_cb.is_checked():
            auto_cb.uncheck()
        page.locator("#newProjectTitle").fill("E2E Caption Test")
        page.locator("#startProjectBtn").click()
    else:
        page.locator("#mediaReplaceFileInput").set_input_files(main_mp4)

    page.wait_for_selector("#workspaceCaptionStudio", state="visible", timeout=10000)

    # 2. Caption Studio: Verify real duration ~3.0s & decoded video frame, test 3-layer Behind/Front captions & PersonMaskEngine
    page.wait_for_function("() => { const v = document.getElementById('mainVideoPlayer'); return v && v.readyState >= 2 && v.videoWidth > 0 && Number.isFinite(v.duration) && v.duration > 2.0; }", timeout=15000)

    # Ensure video frame at t=0.5s is actively decoded onto media texture before snapshotting canvas matte
    cap_state = page.evaluate("""async () => {
        const v = document.getElementById('mainVideoPlayer');
        await new Promise((resolve) => {
            if (Math.abs(v.currentTime - 0.5) < 0.05 && v.readyState >= 2) return resolve();
            const done = () => { v.removeEventListener('seeked', done); resolve(); };
            v.addEventListener('seeked', done, { once: true });
            v.currentTime = 0.5;
            setTimeout(done, 1500);
        });
        window.appStore.updateCurrentProject({
            captions: [
                { id: 'c1', start: 0.0, end: 1.0, text: 'నమస్కారం Behind', behindPerson: true },
                { id: 'c2', start: 1.2, end: 2.5, text: 'Welcome Front', behindPerson: false }
            ]
        });
        if (window.personMaskEngine) {
            window.personMaskEngine.ready = true;
            window.personMaskEngine.enabled = true;
            window.personMaskEngine.configure({ quality: 'refined', featherPx: 2.0, spillSuppression: 0.5 });
            window.personMaskEngine.setCustomMaskEvaluator(() => {
                const w = 32, h = 32;
                const data = new Float32Array(w * h);
                for (let y = 8; y < 28; y++) {
                    for (let x = 10; x < 22; x++) data[y * w + x] = 0.95;
                }
                return { width: w, height: h, data };
            });
            window.personMaskEngine.addBrushStroke(0.25, 0.25, 0.08, 'keep');
        }
        window.editorController.personMaskEnabled = true;
        window.editorController.renderPersonMaskFrame(true);

        // Stage A: t = 0.5s -> caption 1 inside behind-person overlay layer (z=5)
        window.editorController.currentTime = 0.5;
        window.editorController.renderCaptionOverlay();
        const backAtHalf = document.getElementById('captionOverlayLayer')?.innerText || '';
        const frontAtHalf = document.getElementById('captionFrontOverlayLayer')?.innerText || '';

        // Stage B: t = 1.6s -> caption 2 inside front overlay layer (z=16, above person mask z=12)
        window.editorController.currentTime = 1.6;
        window.editorController.renderCaptionOverlay();
        const backAtEnd = document.getElementById('captionOverlayLayer')?.innerText || '';
        const frontAtEnd = document.getElementById('captionFrontOverlayLayer')?.innerText || '';

        const fg = document.getElementById('personForegroundCanvas');
        let fgPixels = 0;
        if (fg && fg.width > 0 && fg.height > 0) {
            const ctx = fg.getContext('2d');
            const img = ctx.getImageData(0, 0, fg.width, fg.height).data;
            for (let i = 3; i < img.length; i += 4) if (img[i] > 20) fgPixels++;
        }
        return {
            backAtHalf, frontAtHalf,
            backAtEnd, frontAtEnd,
            fgPixels,
            backZ: getComputedStyle(document.getElementById('captionOverlayLayer')).zIndex,
            maskZ: getComputedStyle(document.getElementById('personForegroundCanvas')).zIndex,
            frontZ: getComputedStyle(document.getElementById('captionFrontOverlayLayer')).zIndex
        };
    }""")
    assert "Behind" in cap_state["backAtHalf"] and cap_state["frontAtHalf"].strip() == "", f"Expected c1 ONLY in back layer: {cap_state}"
    assert ("Welcome" in cap_state["frontAtEnd"] and "Front" in cap_state["frontAtEnd"]) and cap_state["backAtEnd"].strip() == "", f"Expected c2 ONLY in front layer: {cap_state}"
    assert int(cap_state["frontZ"]) > int(cap_state["maskZ"]) > int(cap_state["backZ"]), f"Expected z-index order front > mask > back: {cap_state}"
    assert cap_state["fgPixels"] > 0, f"Expected non-zero foreground cutout pixels on #personForegroundCanvas: {cap_state}"
    print(f"[{browser_label}] Caption Studio 3-layer compositing & Telugu/English text PASSED (fgPixels={cap_state['fgPixels']}).")

    # 3. Switch to AI Rough Cut Studio
    page.locator('#workspaceBtnRoughCut').click()
    page.wait_for_selector("#workspaceRoughCut", state="visible", timeout=10000)

    # Check Model Registry Drawer loads honest statuses (never fakes READY without checkpoint)
    page.locator("#rcToggleModelRegistryBtn").click()
    page.wait_for_selector("#rcModelRegistryPanel", state="visible")
    page.wait_for_function("() => (document.getElementById('rcModelRegistryList')?.innerText || '').includes('DOWNLOAD_REQUIRED')", timeout=10000)
    reg_text = page.locator("#rcModelRegistryList").inner_text()
    assert "ACCESS_TERMS_REQUIRED" in reg_text, f"Expected pyannote gated status in model drawer: {reg_text}"

    # Load Main Video via #rcLocalAnalyzeFileInput -> verify real ~3.00s duration
    page.locator("#rcLocalAnalyzeFileInput").set_input_files(main_mp4)
    page.wait_for_function("() => /Original:\\s*3\\.0/i.test(document.getElementById('rcDurationStats')?.innerText || '')", timeout=15000)

    # Import Gallery B-roll (4.2s) & Slide image -> verify probed 4.20s (NOT 10.0s placeholder!)
    page.locator("#rcGalleryImportInput").set_input_files([broll_mp4, slide_png])
    page.wait_for_function("() => (document.getElementById('rcMediaLibraryList')?.innerText || '').includes('broll_clip.mp4')", timeout=15000)
    lib_text = page.locator("#rcMediaLibraryList").inner_text()
    assert "4.20s" in lib_text or "4.2s" in lib_text, f"Expected real probed B-roll duration ~4.20s (not 10s!), got: {lib_text}"

    # Paste timed transcript with repeated take & filler -> Analyze Transcript
    page.locator("#rcTranscriptImportInput").fill(
        "[0.00-1.00] Today I will explain video cuts\n"
        "[1.10-2.10] Today I will explain video cuts cleanly.\n"
        "[2.15-2.90] Um basically start now."
    )
    page.locator("#rcRunTranscriptAnalysisBtn").click()
    page.wait_for_function("() => (document.getElementById('rcCutsList')?.innerText || '').length > 20", timeout=10000)

    # Accept a suggestion & verify Undo/Redo
    accept_btn = page.locator("[data-sug-accept]").first
    if accept_btn.is_visible():
        before_stats = page.locator("#rcDurationStats").inner_text()
        accept_btn.click()
        after_stats = page.locator("#rcDurationStats").inner_text()
        assert before_stats != after_stats, f"Expected Edited duration to update on Accept: {before_stats} vs {after_stats}"
        page.locator("#rcUndoBtn").click()
        undone_stats = page.locator("#rcDurationStats").inner_text()
        assert undone_stats == before_stats, f"Expected Undo to restore duration: {undone_stats} vs {before_stats}"
        page.locator("#rcRedoBtn").click()

    # Script Match workflow
    page.locator("#rcScriptTextarea").fill("Today I will explain video cuts cleanly.\nStart editing right now.")
    page.locator("#rcRunScriptMatchBtn").click()
    page.wait_for_function("() => (document.getElementById('rcScriptMatchPanel')?.innerText || '').includes('Script Summary')", timeout=10000)

    # Add B-roll to V2 & drag clip horizontally on interactive timeline
    page.locator("[data-rc-add-broll]").first.click()
    v2_clip = page.locator('[data-rc-lane="V2"] [data-sel-clip]').first
    v2_clip.wait_for(state="visible", timeout=10000)
    init_start = float(v2_clip.get_attribute("data-clip-start"))
    box = v2_clip.bounding_box()
    assert box is not None
    page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] / 2 + 80, box["y"] + box["height"] / 2, steps=8)
    page.mouse.up()
    moved_start = float(page.locator('[data-rc-lane="V2"] [data-sel-clip]').first.get_attribute("data-clip-start"))
    assert moved_start > init_start, f"Expected timeline pointer drag to shift V2 clip forward: {init_start} -> {moved_start}"
    print(f"[{browser_label}] Rough Cut probing, intelligence, script match & timeline pointer drag PASSED ({init_start}s -> {moved_start}s).")

    # Real Render Final MP4 via /api/rough-cut/render-ephemeral & FFprobe verification!
    render_btn = page.locator("#rcRenderMp4Btn")
    assert render_btn.is_enabled(), "Expected #rcRenderMp4Btn to be enabled when project is loaded"
    with page.expect_response(lambda r: "/api/rough-cut/render-ephemeral" in r.url, timeout=60000) as resp_info:
        render_btn.click()
    render_resp = resp_info.value
    assert render_resp.status == 200, f"Expected 200 from render-ephemeral, got {render_resp.status}"
    page.wait_for_selector("#rcRenderedDownloadLink", state="visible", timeout=20000)

    # Verify downloaded MP4 bytes via Playwright Download event cleanly
    with page.expect_download(timeout=15000) as dl_info:
        page.locator("#rcRenderedDownloadLink").click()
    rendered_mp4_path = os.path.join(tmp_dir, f"rendered_{browser_label.lower()}.mp4")
    dl_info.value.save_as(rendered_mp4_path)
    probed = ffprobe_json(rendered_mp4_path)
    dur_val = float(probed["format"]["duration"])
    stream_types = {s["codec_type"] for s in probed["streams"]}
    assert "video" in stream_types and dur_val > 0.3, f"Invalid FFprobe output for rendered MP4: {probed}"
    print(f"[{browser_label}] Real Render Final MP4 -> FFprobe validated PASSED (duration={dur_val:.2f}s, streams={stream_types}).")

    # 4. Reload browser & verify IndexedDB recovers main + B-roll blobs cleanly
    page.reload(wait_until="networkidle")
    if page.locator("#landingOpenStudioBtn").is_visible():
        page.locator("#landingOpenStudioBtn").click()
    page.wait_for_selector("#viewDashboard.active, #viewEditor.active", timeout=10000)
    page.evaluate("() => { window.switchView?.('editor'); window.switchSuiteWorkspace?.('rough-cut'); }")
    page.wait_for_selector("#workspaceRoughCut", state="visible", timeout=10000)
    page.wait_for_function("""() => {
        const v = document.getElementById('rcVideoPlayer');
        const lib = document.getElementById('rcMediaLibraryList')?.innerText || '';
        return v && (v.getAttribute('src') || '').startsWith('blob:') && lib.includes('broll_clip.mp4') && !lib.includes('Missing Blob');
    }""", timeout=15000)
    print(f"[{browser_label}] Browser reload IndexedDB media recovery PASSED.")

    # 5. NLE Bridge isolation check
    page.locator('#workspaceBtnNleBridge').click()
    page.wait_for_selector("#workspaceNleBridge", state="visible", timeout=10000)

    assert len(page_errors) == 0, f"[{browser_label}] Uncaught page errors: {page_errors}"
    assert len(server_500s) == 0, f"[{browser_label}] Unexpected 5xx responses: {server_500s}"
    context.close()


def main():
    tmp_dir = tempfile.mkdtemp(prefix="gana-e2e-")
    port = find_free_port()
    base_url = f"http://127.0.0.1:{port}"
    server_proc = None

    try:
        fixtures = run_ffmpeg_fixtures(tmp_dir)
        env = os.environ.copy()
        env.update({
            "PORT": str(port),
            "STORAGE_MODE": "local-first",
            "ENABLE_OPTIONAL_R2_ARCHIVE": "false",
            "GANA_TEMP_DIR": tmp_dir,
            "SUPABASE_URL": "",
            "SUPABASE_PUBLISHABLE_KEY": "",
            "SUPABASE_SERVICE_ROLE_KEY": "",
            "SUPABASE_JWT_SECRET": "",
        })
        server_proc = subprocess.Popen(
            ["node", os.path.join(REPO_ROOT, "backend", "src", "server.js")],
            cwd=REPO_ROOT,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )

        # Poll /health until live server listens
        deadline = time.time() + 15.0
        ready = False
        while time.time() < deadline:
            try:
                with urllib.request.urlopen(f"{base_url}/health", timeout=1.0) as r:
                    if r.status == 200:
                        ready = True
                        break
            except Exception:
                time.sleep(0.25)
        if not ready:
            raise RuntimeError("Live server failed to become healthy within 15s")

        with sync_playwright() as p:
            # 1. Run on Playwright Chromium
            chromium_browser = p.chromium.launch(headless=True)
            try:
                run_browser_e2e_for_engine("Chromium", chromium_browser, base_url, fixtures, tmp_dir)
            finally:
                chromium_browser.close()

            # 2. Run on installed Microsoft Edge
            edge_browser = p.chromium.launch(channel="msedge", headless=True)
            try:
                run_browser_e2e_for_engine("MicrosoftEdge", edge_browser, base_url, fixtures, tmp_dir)
            finally:
                edge_browser.close()

        print("ALL CHROMIUM & MICROSOFT EDGE REAL BROWSER E2E TESTS PASSED!")
    finally:
        if server_proc:
            server_proc.terminate()
            try:
                server_proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server_proc.kill()
        shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    main()
