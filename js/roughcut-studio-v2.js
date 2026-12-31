/**
 * Gana Rough Cut — dedicated footage-first workspace entry.
 *
 * The route owns its setup and editor presentation. Caption Studio remains isolated.
 * Existing transcript/timeline controllers are loaded only after the native shell mounts.
 */
(async function mountNativeRoughCutWorkspace() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('workspace') !== 'rough-cut') return;

  const auth = window.ganaAuth;
  if (!auth?.getState?.()?.isAuthenticated) {
    const home = document.getElementById('homeView');
    if (home) {
      const notice = document.createElement('div');
      notice.className = 'mx-4 my-4 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900';
      notice.textContent = 'Sign in with Google before opening AI Rough Cut.';
      home.prepend(notice);
    }
    return;
  }

  const editorView = document.getElementById('editorView');
  const editorBody = document.getElementById('editorBody');
  const homeView = document.getElementById('homeView');
  if (!editorView || !editorBody || !homeView) return;

  const loadScript = (src) => new Promise((resolve, reject) => {
    if ([...document.scripts].some(script => script.src && script.src.includes(src))) return resolve();
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Could not load ' + src));
    document.body.appendChild(script);
  });

  try {
    const response = await fetch('legacy-studio.html', { credentials: 'same-origin' });
    if (!response.ok) throw new Error('Could not load Rough Cut editing tools.');
    const parsed = new DOMParser().parseFromString(await response.text(), 'text/html');
    const roughCutRoot = parsed.getElementById('workspaceRoughCut');
    if (!roughCutRoot) throw new Error('Rough Cut editing tools were not found.');

    // Move the independent Rough Cut workspace into Studio V2's editor frame.
    // It does not mount the legacy page header, caption workspace, or caption controls.
    let captionWorkspace = document.getElementById('workspaceCaptionStudio');
    if (!captionWorkspace) {
      captionWorkspace = document.createElement('div');
      captionWorkspace.id = 'workspaceCaptionStudio';
      captionWorkspace.style.cssText = 'display:block;min-height:0;flex:1;overflow:hidden;';
      editorBody.parentNode.insertBefore(captionWorkspace, editorBody);
      captionWorkspace.appendChild(editorBody);
    }

    const root = document.createElement('section');
    root.id = 'workspaceRoughCut';
    root.className = 'gana-roughcut-app';
    root.style.display = 'flex';
    root.innerHTML = roughCutRoot.innerHTML;
    editorView.insertBefore(root, editorBody.parentNode.nextSibling);

    homeView.classList.add('hidden');
    editorView.classList.remove('hidden');
    editorView.style.display = 'flex';
    editorBody.style.display = 'none';

    const title = document.getElementById('editorProjectTitle');
    if (title) title.value = 'AI Rough Cut';
    document.getElementById('btnOpenExport')?.setAttribute('style', 'display:none!important');
    document.getElementById('qualitySelect')?.setAttribute('style', 'display:none!important');

    const style = document.createElement('style');
    style.id = 'ganaNativeRoughCutStyles';
    style.textContent = `
      #editorView:has(.gana-roughcut-app) { background:#080b12!important; }
      #editorView:has(.gana-roughcut-app) > header { background:#0d1422!important; }
      #workspaceRoughCut.gana-roughcut-app {
        display:flex!important; flex:1 1 auto; min-height:0; width:100%; overflow:auto;
        box-sizing:border-box; padding:18px clamp(12px,2vw,28px) 24px;
        color:#e7edf8; background:radial-gradient(ellipse at 50% -20%,rgba(37,99,235,.16),transparent 48%),#080b12;
        font:13px/1.45 Inter,system-ui,sans-serif;
      }
      #workspaceRoughCut.gana-roughcut-app > .container { width:100%; max-width:1760px!important; margin:0 auto; }
      #workspaceRoughCut .container > div:first-child { align-items:center!important; padding:4px 0 14px; border-bottom:1px solid rgba(148,163,184,.13); }
      #workspaceRoughCut h2 { font-size:clamp(20px,2vw,27px)!important; letter-spacing:-.04em; color:#f8fbff; }
      #workspaceRoughCut .container > div:first-child p { max-width:650px; color:#93a4bd!important; }
      #workspaceRoughCut .badge { background:rgba(37,99,235,.14)!important; border:1px solid rgba(96,165,250,.25); color:#93c5fd!important; }
      #workspaceRoughCut .container > div[style*="grid-template-columns: 1.05fr 1fr"] {
        display:grid!important; grid-template-columns:minmax(0,1.15fr) minmax(330px,.85fr)!important; gap:14px!important;
        align-items:stretch;
      }
      #workspaceRoughCut .container > div[style*="grid-template-columns: 1.05fr 1fr"] > div,
      #workspaceRoughCut .container > div[style*="grid-template-columns: 1.05fr 1fr"] > div > div {
        min-width:0; background:#101827!important; border:1px solid rgba(148,163,184,.14)!important;
        border-radius:14px!important; box-shadow:0 12px 36px rgba(0,0,0,.14);
      }
      #workspaceRoughCut #rcVideoPlayer,#workspaceRoughCut #rcCompositeCanvas {
        width:100%; max-height:min(52vh,520px)!important; min-height:240px; object-fit:contain; background:#03060c;
      }
      #workspaceRoughCut #rcMultiTrackContainer { min-height:190px!important; background:#080e19!important; border-color:rgba(148,163,184,.16)!important; }
      #workspaceRoughCut #rcRightWorkbenchTabs { gap:5px!important; }
      #workspaceRoughCut button { transition:background .16s ease,border-color .16s ease,transform .16s ease; }
      #workspaceRoughCut button:focus-visible,#workspaceRoughCut input:focus-visible,#workspaceRoughCut textarea:focus-visible,#workspaceRoughCut select:focus-visible {
        outline:2px solid #60a5fa; outline-offset:2px;
      }
      #workspaceRoughCut .form-input,#workspaceRoughCut .form-select {
        background:#0a1220!important; color:#e5edf9!important; border-color:rgba(148,163,184,.22)!important;
      }
      #workspaceRoughCut textarea { resize:vertical; }
      #workspaceRoughCut #rcBackendStatusNotice { background:rgba(37,99,235,.09)!important; border-color:rgba(96,165,250,.2)!important; color:#bfdbfe!important; }
      #workspaceRoughCut #rcPrimaryMediaStatus { color:#9fb0c8!important; }
      #workspaceRoughCut #rcProjectSummary { background:#0d1523!important; border-color:rgba(148,163,184,.14)!important; }
      #workspaceRoughCut #rcTranscriptPanel,#workspaceRoughCut #rcCutsList,#workspaceRoughCut #rcScriptMatchPanel { color:#d5deed; }
      #workspaceRoughCut #rcTimelineVisualBar { background:#0a1220!important; }
      #workspaceRoughCut #rcEdlPreview { width:100%; }
      @media(max-width:1050px) {
        #workspaceRoughCut.gana-roughcut-app { padding:12px 10px 18px; }
        #workspaceRoughCut .container > div[style*="grid-template-columns: 1.05fr 1fr"] { grid-template-columns:1fr!important; }
        #workspaceRoughCut #rcVideoPlayer,#workspaceRoughCut #rcCompositeCanvas { max-height:42vh!important; }
      }
      @media(max-width:600px) {
        #workspaceRoughCut .container > div:first-child { align-items:flex-start!important; }
        #workspaceRoughCut .container > div:first-child > div:last-child { width:100%; }
        #workspaceRoughCut .container > div:first-child > div:last-child > * { flex:1 1 auto; }
        #workspaceRoughCut #rcMultiTrackContainer { min-height:150px!important; }
      }
    `;
    document.head.appendChild(style);

    await loadScript('js/audio-extractor.js');
    await loadScript('js/transcription.js');
    await loadScript('js/roughcut-studio-engine.js');
    await loadScript('js/workflows-ui.js');

    // Setup is the first thing creators see. It routes the selected files through
    // the existing multi-clip importer and attaches script text before analysis.
    const container = root.querySelector('.container');
    const setup = document.createElement('section');
    setup.id = 'rcProjectSetup';
    setup.className = 'rc-project-setup';
    setup.innerHTML = `
      <div class="rc-setup-card">
        <div class="rc-setup-kicker">GANA STUDIO / ROUGH CUT</div>
        <h2>Start a new Rough Cut</h2>
        <p>Bring in your recording clips and optional script. Gana will prepare the footage for transcript analysis and take matching.</p>
        <label class="rc-dropzone" for="rcSetupFiles">
          <span class="rc-drop-icon">＋</span>
          <strong>Select multiple video clips</strong>
          <span>MP4, MOV, WebM · You can add more footage inside the editor</span>
        </label>
        <input id="rcSetupFiles" type="file" accept="video/*,.mp4,.mov,.webm" multiple>
        <div id="rcSetupFileList" class="rc-setup-file-list">No clips selected yet</div>
        <label class="rc-script-label" for="rcSetupScript">Script (optional)</label>
        <textarea id="rcSetupScript" rows="5" placeholder="Paste the planned script here, or attach a .txt / .md file…"></textarea>
        <div class="rc-setup-actions">
          <label class="rc-script-file" for="rcSetupScriptFile">Attach script file</label>
          <input id="rcSetupScriptFile" type="file" accept=".txt,.md,.srt">
          <button id="rcSetupContinue" type="button" disabled>Prepare Rough Cut <span>→</span></button>
        </div>
        <p class="rc-setup-note">Your selected media is processed in this browser by the current importer. Cloud persistence is not claimed until the existing Gana storage upload is connected and verified.</p>
      </div>`;
    container.insertBefore(setup, container.children[1] || null);

    const setupStyle = document.createElement('style');
    setupStyle.textContent = `
      #rcProjectSetup { display:block; margin:18px 0 22px; }
      #rcProjectSetup .rc-setup-card { max-width:920px; margin:0 auto; padding:clamp(18px,3vw,34px); border:1px solid rgba(96,165,250,.22); border-radius:20px; background:linear-gradient(145deg,rgba(20,35,59,.96),rgba(12,19,32,.98)); box-shadow:0 24px 80px rgba(0,0,0,.28); }
      #rcProjectSetup .rc-setup-kicker { color:#93c5fd; font-size:10px; font-weight:800; letter-spacing:.18em; }
      #rcProjectSetup h2 { margin:8px 0 4px; font-size:clamp(24px,3vw,34px)!important; }
      #rcProjectSetup p { color:#9fb0c8!important; }
      #rcProjectSetup .rc-dropzone { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:7px; min-height:170px; margin:22px 0 12px; border:1px dashed rgba(96,165,250,.55); border-radius:15px; background:rgba(37,99,235,.08); cursor:pointer; text-align:center; }
      #rcProjectSetup .rc-dropzone:hover { background:rgba(37,99,235,.14); border-color:#60a5fa; }
      #rcProjectSetup .rc-drop-icon { display:grid; place-items:center; width:38px; height:38px; border-radius:12px; background:#2563eb; color:white; font-size:25px; }
      #rcProjectSetup .rc-dropzone strong { color:#f8fbff; font-size:15px; }
      #rcProjectSetup .rc-dropzone span:last-child { color:#8fa2be; font-size:11px; }
      #rcProjectSetup #rcSetupFiles,#rcProjectSetup #rcSetupScriptFile { position:absolute; width:1px; height:1px; opacity:0; pointer-events:none; }
      #rcProjectSetup .rc-setup-file-list { padding:10px 12px; min-height:40px; border-radius:9px; background:rgba(2,6,23,.42); color:#a9bad1; font-size:12px; }
      #rcProjectSetup .rc-script-label { display:block; margin:18px 0 7px; color:#dbeafe; font-weight:700; }
      #rcProjectSetup textarea { width:100%; padding:12px; border:1px solid rgba(148,163,184,.24); border-radius:10px; background:#080f1b; color:#f8fafc; }
      #rcProjectSetup .rc-setup-actions { display:flex; align-items:center; justify-content:space-between; gap:12px; margin-top:12px; flex-wrap:wrap; }
      #rcProjectSetup .rc-script-file { color:#93c5fd; font-size:12px; cursor:pointer; }
      #rcProjectSetup #rcSetupContinue { padding:11px 18px; border:0; border-radius:10px; background:#2563eb; color:white; font-weight:800; cursor:pointer; }
      #rcProjectSetup #rcSetupContinue:disabled { opacity:.45; cursor:not-allowed; }
      #rcProjectSetup .rc-setup-note { margin-top:14px; font-size:11px; line-height:1.5; }
    `;
    document.head.appendChild(setupStyle);

    const fileInput = root.querySelector('#rcLocalAnalyzeFileInput');
    const setupFiles = setup.querySelector('#rcSetupFiles');
    const fileList = setup.querySelector('#rcSetupFileList');
    const continueBtn = setup.querySelector('#rcSetupContinue');
    const scriptArea = setup.querySelector('#rcSetupScript');
    const scriptFile = setup.querySelector('#rcSetupScriptFile');
    setupFiles.addEventListener('change', () => {
      const files = [...(setupFiles.files || [])];
      fileList.textContent = files.length ? files.map((file, i) => `${i + 1}. ${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB`).join('\n') : 'No clips selected yet';
      fileList.style.whiteSpace = 'pre-line';
      continueBtn.disabled = files.length === 0;
    });
    scriptFile.addEventListener('change', async () => {
      const file = scriptFile.files?.[0];
      if (file) scriptArea.value = await file.text();
    });
    continueBtn.addEventListener('click', () => {
      if (!setupFiles.files?.length || !fileInput) return;
      const transfer = new DataTransfer();
      [...setupFiles.files].forEach(file => transfer.items.add(file));
      fileInput.files = transfer.files;
      const legacyScript = root.querySelector('#rcScriptTextarea');
      if (legacyScript) legacyScript.value = scriptArea.value;
      setup.style.display = 'none';
      root.querySelector('#rcPrimaryMediaStatus').textContent = 'Preparing selected footage…';
      fileInput.dispatchEvent(new Event('change', { bubbles:true }));
      root.querySelector('#rcTranscribeAnalyzeBtn')?.scrollIntoView({ block:'nearest', behavior:'smooth' });
    });

    const addMediaButton = root.querySelector('label:has(#rcLocalAnalyzeFileInput)');
    if (addMediaButton) addMediaButton.innerHTML = '＋ Add Recording Clips<input type="file" id="rcLocalAnalyzeFileInput" accept="video/*,.mp4,.webm,.mov" multiple style="display:none;">';
    // Existing workflow binding was attached to the original input. Keep the bound
    // node intact and expose it through a new button instead of replacing the node.
    window.switchSuiteWorkspace?.('rough-cut');
  } catch (error) {
    console.error('[Gana Rough Cut]', error);
    editorBody.style.display = 'block';
    const message = document.createElement('div');
    message.className = 'm-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200';
    message.textContent = 'AI Rough Cut could not be opened: ' + (error.message || 'Unknown error');
    editorBody.parentNode.insertBefore(message, editorBody);
  }
})();
