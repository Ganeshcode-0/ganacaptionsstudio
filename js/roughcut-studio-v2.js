/**
 * Mounts the existing Rough Cut workflow inside the Studio V2 editor shell.
 * Caption Studio and Rough Cut share the same top editor frame; their editing
 * workspaces remain isolated so caption templates/fonts never leak into Rough Cut.
 */
(async function mountRoughCutInsideStudioV2() {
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

  try {
    const response = await fetch('legacy-studio.html', { credentials: 'same-origin' });
    if (!response.ok) throw new Error('Could not load the Rough Cut workspace markup.');
    const legacyHtml = await response.text();
    const parsed = new DOMParser().parseFromString(legacyHtml, 'text/html');
    const roughCutRoot = parsed.getElementById('workspaceRoughCut');
    if (!roughCutRoot) throw new Error('The existing Rough Cut workspace was not found.');

    let captionWorkspace = document.getElementById('workspaceCaptionStudio');
    if (!captionWorkspace) {
      captionWorkspace = document.createElement('div');
      captionWorkspace.id = 'workspaceCaptionStudio';
      captionWorkspace.style.cssText = 'display:block;min-height:0;flex:1;overflow:hidden;';
      editorBody.parentNode.insertBefore(captionWorkspace, editorBody);
      captionWorkspace.appendChild(editorBody);
    }
    editorBody.style.display = 'block';

    roughCutRoot.style.display = 'none';
    roughCutRoot.style.height = 'auto';
    roughCutRoot.style.minHeight = '0';
    roughCutRoot.style.flex = '1';
    roughCutRoot.style.overflowY = 'auto';
    roughCutRoot.style.padding = '12px';
    roughCutRoot.style.background = '#07090F';
    roughCutRoot.style.color = '#e5e7eb';
    const container = roughCutRoot.querySelector('.container');
    if (container) {
      container.style.maxWidth = 'none';
      container.style.width = '100%';
    }

    const headingRow = roughCutRoot.querySelector('.container > div');
    if (headingRow) {
      const back = document.createElement('button');
      back.type = 'button';
      back.className = 'btn btn-secondary btn-sm';
      back.textContent = '← Caption Editor';
      back.addEventListener('click', () => {
        window.switchSuiteWorkspace?.('captions');
        document.getElementById('editorProjectTitle').value = 'Caption Editor';
        window.history.replaceState({}, '', '/studio-v2');
      });
      headingRow.appendChild(back);
    }

    editorView.insertBefore(roughCutRoot, editorBody.parentNode.nextSibling);
    homeView.classList.add('hidden');
    editorView.classList.remove('hidden');
    editorView.style.display = 'flex';
    const title = document.getElementById('editorProjectTitle');
    if (title) title.value = 'AI Rough Cut';
    const exportButton = document.getElementById('btnOpenExport');
    if (exportButton) exportButton.style.display = 'none';
    const quality = document.getElementById('qualitySelect');
    if (quality) quality.style.display = 'none';

    const style = document.createElement('style');
    style.id = 'roughCutStudioV2Overrides';
    style.textContent = [
      '#workspaceRoughCut { box-sizing:border-box; width:100%; flex:1 1 auto; }',
      '#workspaceRoughCut > .container { box-sizing:border-box; width:100%; max-width:none!important; }',
      '#workspaceRoughCut .container > div:first-child { align-items:center; }',
      '#workspaceRoughCut #rcMultiTrackContainer { min-height:190px; }',
      '@media(max-width:900px) { #workspaceRoughCut { padding:8px!important; } #workspaceRoughCut .container > div[style*="grid-template-columns: 1.05fr 1fr"] { grid-template-columns:1fr!important; } }'
    ].join('\n');
    document.head.appendChild(style);

    const loadScript = (src) => new Promise((resolve, reject) => {
      if ([...document.scripts].some(script => script.src && script.src.includes(src))) return resolve();
      const script = document.createElement('script');
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error('Could not load ' + src));
      document.body.appendChild(script);
    });

    await loadScript('js/audio-extractor.js');
    await loadScript('js/transcription.js');
    await loadScript('js/roughcut-studio-engine.js');
    await loadScript('js/workflows-ui.js');
    window.switchSuiteWorkspace?.('rough-cut');
  } catch (error) {
    console.error('[Gana Rough Cut]', error);
    const body = document.getElementById('editorBody');
    if (body) {
      const message = document.createElement('div');
      message.className = 'm-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200';
      message.textContent = 'AI Rough Cut could not be opened: ' + (error.message || 'Unknown error');
      body.parentNode.insertBefore(message, body);
    }
  }
})();
