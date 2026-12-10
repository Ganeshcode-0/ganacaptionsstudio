/**
 * Gana Captions Studio — Landing, Authentication Modal, Settings Tabs,
 * Export History, and Mobile Drawer UI Coordinator.
 */

(function initCloudUI(globalScope) {
  let authMode = 'signin';

  function setAuthMode(mode) {
    authMode = mode;
    const title = document.getElementById('authModalTitle');
    const nameGroup = document.getElementById('authDisplayNameGroup');
    const passGroup = document.getElementById('authPasswordGroup');
    const submitBtn = document.getElementById('authSubmitBtn');
    const banner = document.getElementById('authStatusBanner');

    if (banner) {
      banner.style.display = 'block';
      banner.style.background = 'rgba(56, 189, 248, 0.14)';
      banner.style.border = '1px solid rgba(56, 189, 248, 0.35)';
      banner.style.color = '#e0f2fe';
      banner.textContent = 'Gana user registration and cloud login are intentionally deferred (AUTH_DEFERRED). All Caption Studio, AI Rough Cut, and NLE Bridge workflows run offline in local-first mode.';
    }
    document.getElementById('authTabSignIn')?.classList.toggle('active', mode === 'signin');
    document.getElementById('authTabSignUp')?.classList.toggle('active', mode === 'signup');
    document.getElementById('authTabReset')?.classList.toggle('active', mode === 'reset');

    if (title) title.textContent = 'Gana Account — Coming Later (Deferred)';
    if (nameGroup) nameGroup.style.display = 'none';
    if (passGroup) passGroup.style.display = 'none';
    if (submitBtn) {
      submitBtn.textContent = 'Account Login Deferred';
      submitBtn.disabled = true;
    }
  }

  function showAuthBanner(msg, type = 'info') {
    const banner = document.getElementById('authStatusBanner');
    if (!banner) return;
    banner.style.display = 'block';
    banner.textContent = msg;
    if (type === 'error') {
      banner.style.background = 'rgba(239, 68, 68, 0.16)';
      banner.style.border = '1px solid rgba(239, 68, 68, 0.4)';
      banner.style.color = '#fecaca';
    } else {
      banner.style.background = 'rgba(56, 189, 248, 0.14)';
      banner.style.border = '1px solid rgba(56, 189, 248, 0.35)';
      banner.style.color = '#e0f2fe';
    }
  }

  function refreshAuthIndicators() {
    const state = window.ganaAuth?.getState() || { isAuthenticated: false, user: null };
    const headerBtn = document.getElementById('headerAccountBtn');
    const dashBtn = document.getElementById('dashboardAuthBtn');
    const landingBtn = document.getElementById('landingSignInBtn');
    const dashSub = document.getElementById('dashboardAccountSubtitle');
    const settingsSummary = document.getElementById('settingsAccountSummary');
    const profileEdit = document.getElementById('settingsProfileEditGroup');
    const signOutBtn = document.getElementById('settingsSignOutBtn');
    const saveStatusText = document.getElementById('saveStatusText');

    const label = state.isAuthenticated
      ? `👤 ${state.user?.displayName || state.user?.email || 'Signed In'}`
      : '👤 Offline Mode';

    if (headerBtn) headerBtn.textContent = label;
    if (dashBtn) dashBtn.textContent = label;
    if (landingBtn) landingBtn.textContent = state.isAuthenticated ? 'Go to Projects' : 'Offline Mode';

    if (dashSub) {
      dashSub.textContent = state.isAuthenticated
        ? `Signed in as ${state.user?.email || state.user?.id}. Projects sync alongside local drafts.`
        : 'Saved privately on this device. Works offline with zero signup wall.';
    }

    if (settingsSummary) {
      if (state.isAuthenticated) {
        settingsSummary.innerHTML = `<span>Signed in as <strong>${escapeText(state.user?.email || state.user?.id)}</strong></span><span class="badge badge-cyan">Authenticated</span>`;
      } else {
        settingsSummary.innerHTML = '<span>Local-First Mode (Gana Login Intentionally Deferred)</span><button type="button" class="btn btn-secondary btn-sm" id="settingsOpenAuthInlineBtn">Status</button>';
        document.getElementById('settingsOpenAuthInlineBtn')?.addEventListener('click', () => openAuthModal('signin'));
      }
    }

    if (profileEdit) profileEdit.style.display = state.isAuthenticated ? 'block' : 'none';
    if (signOutBtn) signOutBtn.style.display = state.isAuthenticated ? 'inline-flex' : 'none';

    if (saveStatusText && window.ganaProjectSync && window.appStore?.currentProject) {
      saveStatusText.textContent = window.ganaProjectSync.getProjectSyncBadge(window.appStore.currentProject).label;
    }
  }

  function openAuthModal(mode = 'signin') {
    setAuthMode(mode);
    document.getElementById('authModal')?.classList.add('active');
  }

  let selectedStarterTemplateId = 'clean_default';
  let activeLandingCategory = 'All';
  let activeScriptSample = 'english';
  let pendingLandingFile = null;
  let pendingLandingDuration = 15;
  let cyclingTimer = null;

  function startHeroWordCycle() {
    const wordEl = document.getElementById('heroCyclingWord');
    if (!wordEl || cyclingTimer) return;
    const states = [
      { text: 'POP.', bg: '#d9ff2f', color: '#090b10', rot: '-2deg' },
      { text: 'మాట్లాడనివ్వండి.', bg: '#06e2d8', color: '#041316', rot: '1.5deg' },
      { text: 'SHINE.', bg: '#ff4ff0', color: '#ffffff', rot: '-1.5deg' },
      { text: 'VIRAL.', bg: '#ffe500', color: '#090b10', rot: '2deg' }
    ];
    let idx = 0;
    cyclingTimer = setInterval(() => {
      if (!document.getElementById('viewLanding')?.classList.contains('active')) return;
      idx = (idx + 1) % states.length;
      const st = states[idx];
      wordEl.textContent = st.text;
      wordEl.style.backgroundColor = st.bg;
      wordEl.style.color = st.color;
      wordEl.style.transform = `rotate(${st.rot})`;
    }, 2200);
  }

  function updateStickyDockState() {
    const dock = document.getElementById('landingStickyDock');
    const dot = document.getElementById('stickyDockClipDot');
    const clipLbl = document.getElementById('stickyDockClipLabel');
    const styleLbl = document.getElementById('stickyDockStyleLabel');
    const starterNameEl = document.getElementById('landingStyleNameLabel');
    const starterThumbEl = document.getElementById('landingStyleMiniPreview');

    const tpl = window.templateManager?.getTemplateById(selectedStarterTemplateId);
    const tplName = tpl ? tpl.name : 'Clean Default';

    if (starterNameEl) starterNameEl.textContent = tplName;
    if (starterThumbEl && tpl?.style) {
      starterThumbEl.style.color = tpl.style.highlightColor || tpl.style.color || '#ffffff';
      starterThumbEl.style.textShadow = tpl.style.hasGlow ? `0 0 8px ${tpl.style.glowColor || '#06e2d8'}` : 'none';
    }
    if (styleLbl) styleLbl.textContent = `Style: ${tplName}`;

    if (pendingLandingFile) {
      if (dot) dot.classList.add('ready');
      if (clipLbl) clipLbl.textContent = `Clip ready: ${pendingLandingFile.name}`;
    } else {
      if (dot) dot.classList.remove('ready');
      if (clipLbl) clipLbl.textContent = 'No clip yet — try sample or drop video';
    }

    if (dock && typeof window !== 'undefined') {
      const showDock = window.scrollY > 360 || selectedStarterTemplateId !== 'clean_default' || Boolean(pendingLandingFile);
      dock.classList.toggle('visible', showDock && document.getElementById('viewLanding')?.classList.contains('active'));
      dock.setAttribute('aria-hidden', showDock ? 'false' : 'true');
    }
  }

  function buildLandingSwatchHtml(tpl, scriptSample) {
    const s = tpl.style || {};
    const phrases = {
      english: ['you are not', 'STOPPING'],
      telugu: ['మీ వీడియో', 'వైరల్'],
      tenglish: ['Ee video', 'VIRAL']
    };
    const [leadWord, keyWord] = phrases[scriptSample] || phrases.english;

    if (scriptSample === 'english' && tpl.previewHtml) {
      return tpl.previewHtml;
    }

    const color = s.color || '#ffffff';
    const highlight = s.highlightColor || '#ffe600';
    const weight = s.fontWeight || '800';
    const fontStyle = s.fontStyle || 'normal';
    const transform = s.textTransform || 'none';
    const strokeCss = (s.hasOutline !== false && Number(s.strokeWidth) > 0)
      ? `-webkit-text-stroke: ${Math.min(Number(s.strokeWidth), 2.5)}px ${s.strokeColor || '#000'}; paint-order: stroke fill;`
      : '';
    const shadows = [];
    if (s.chromaticSplit) {
      shadows.push(`${s.chromaticOffset || 2}px 0 0 ${s.chromaticRightColor || '#ff00c8'}`);
      shadows.push(`${-(s.chromaticOffset || 2)}px 0 0 ${s.chromaticLeftColor || '#00ffea'}`);
    }
    if (s.has3D) {
      const col = s.threeDColor || '#0b2e7a';
      shadows.push(`1px 1px 0 ${col}`, `2px 2px 0 ${col}`, `3px 3px 0 ${col}`);
    }
    if (s.hasGlow) {
      shadows.push(`0 0 12px ${s.glowColor || '#06e2d8'}`);
    }
    if (s.hasShadow && Number(s.shadowBlur) > 0) {
      shadows.push(`0 2px ${Math.min(Number(s.shadowBlur), 14)}px ${s.shadowColor || 'rgba(0,0,0,0.8)'}`);
    }
    const shadowCss = shadows.length ? `text-shadow: ${shadows.join(', ')};` : '';
    const boxCss = s.hasBubble
      ? `background: ${s.bubbleColor || 'rgba(0,0,0,0.85)'}; border-radius: ${s.bubbleRadius || 8}px; padding: 5px 12px; ${s.glassBorder ? `border: 1px solid ${s.glassBorder}; backdrop-filter: blur(10px);` : ''}`
      : '';

    return `
      <span style="display:inline-block; ${boxCss} font-family:${s.fontFamily || "'Plus Jakarta Sans', sans-serif"}; font-weight:${weight}; font-style:${fontStyle}; text-transform:${transform}; font-size:15px; color:${color}; ${strokeCss} ${shadowCss}">
        ${escapeText(leadWord)} <span style="color:${highlight};">${escapeText(keyWord)}</span>
      </span>
    `;
  }

  function renderLandingTemplates() {
    const grid = document.getElementById('landingTemplatesGrid');
    if (!grid || !window.templateManager) return;

    const cleanDef = window.templateManager.getCleanDefaultTemplate?.();
    const browserList = window.templateManager.getStyleBrowserTemplates
      ? window.templateManager.getStyleBrowserTemplates(activeLandingCategory)
      : window.templateManager.getAllTemplates();

    const templates = (activeLandingCategory === 'All' && cleanDef)
      ? [cleanDef, ...browserList]
      : browserList;

    grid.innerHTML = '';

    templates.forEach((tpl) => {
      const card = document.createElement('div');
      const isSelected = tpl.id === selectedStarterTemplateId;
      card.className = `landing-swatch-card ${isSelected ? 'selected' : ''}`;
      card.dataset.landingTplId = tpl.id;
      const catLabel = tpl.browserCategory || tpl.category || 'Creator';

      card.innerHTML = `
        <div class="landing-swatch-stage">
          <span class="landing-swatch-badge">${escapeText(catLabel)}</span>
          ${buildLandingSwatchHtml(tpl, activeScriptSample)}
        </div>
        <div class="landing-swatch-meta">
          <strong>${escapeText(tpl.name)}</strong>
          <span class="landing-swatch-use">${isSelected ? '✓ Selected' : 'Select →'}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        selectedStarterTemplateId = tpl.id;
        globalScope.__GANA_SELECTED_STARTER_TEMPLATE__ = tpl.id;
        renderLandingTemplates();
        updateStickyDockState();
        if (window.appStore?.currentProject && document.getElementById('viewEditor')?.classList.contains('active')) {
          document.querySelector(`[data-tpl-id="${tpl.id}"]`)?.click();
        }
      });
      grid.appendChild(card);
    });
    updateStickyDockState();
  }

  async function launchSampleReelIntoStudio(starterTplId = selectedStarterTemplateId) {
    try {
      window.showToast?.('Loading Sample Reel with Telugu + Tenglish captions...', 'info');
      const resp = await fetch('assets/sample_reel.mp4');
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const sampleFile = new File([blob], 'gana_sample_reel.mp4', { type: 'video/mp4' });
      const videoUrl = URL.createObjectURL(sampleFile);

      const tplObj = window.templateManager?.getTemplateById(starterTplId || 'clean_default');
      const baseStyle = tplObj?.style || {};

      const sampleCaptions = [
        {
          id: 'cap_sample_1',
          start: 0.2,
          end: 2.8,
          text: 'నమస్కారం క్రియేటర్స్',
          textTelugu: 'నమస్కారం క్రియేటర్స్',
          textTenglish: 'Namaskaram Creators',
          textEnglish: 'Hello Creators',
          words: [
            { text: 'నమస్కారం', textTenglish: 'Namaskaram', start: 0.2, end: 1.4 },
            { text: 'క్రియేటర్స్', textTenglish: 'Creators', start: 1.45, end: 2.8 }
          ],
          x: 50,
          y: 80,
          ...baseStyle
        },
        {
          id: 'cap_sample_2',
          start: 3.0,
          end: 6.2,
          text: 'మీ రీల్స్ ని నెక్స్ట్ లెవెల్ కి తీసుకెళ్ళండి',
          textTelugu: 'మీ రీల్స్ ని నెక్స్ట్ లెవెల్ కి తీసుకెళ్ళండి',
          textTenglish: 'Mee reels ni next level ki teesukellandi',
          textEnglish: 'Take your reels to the next level',
          words: [
            { text: 'మీ', textTenglish: 'Mee', start: 3.0, end: 3.5 },
            { text: 'రీల్స్', textTenglish: 'reels', start: 3.55, end: 4.3 },
            { text: 'నెక్స్ట్', textTenglish: 'next', start: 4.35, end: 5.2 },
            { text: 'లెవెల్', textTenglish: 'level', start: 5.25, end: 6.2 }
          ],
          x: 50,
          y: 80,
          ...baseStyle
        },
        {
          id: 'cap_sample_3',
          start: 6.4,
          end: 9.5,
          text: 'తెలుగు టెంగ్లిష్ లో ఫాస్ట్ ఎడిటింగ్',
          textTelugu: 'తెలుగు టెంగ్లిష్ లో ఫాస్ట్ ఎడిటింగ్',
          textTenglish: 'Telugu Tenglish lo fast editing',
          textEnglish: 'Fast editing in Telugu & Tenglish',
          words: [
            { text: 'తెలుగు', textTenglish: 'Telugu', start: 6.4, end: 7.4 },
            { text: 'ఫాస్ట్', textTenglish: 'fast', start: 7.45, end: 8.4 },
            { text: 'ఎడిటింగ్', textTenglish: 'editing', start: 8.45, end: 9.5 }
          ],
          x: 50,
          y: 80,
          ...baseStyle
        }
      ];

      const project = await window.appStore.createProject({
        title: 'Sample Reel — Telugu + Tenglish',
        aspectRatio: '9:16',
        language: 'telugu',
        scriptMode: 'tenglish',
        videoFile: sampleFile,
        videoSrc: videoUrl,
        duration: 10.0,
        captions: sampleCaptions
      });

      window.switchView?.('editor');
      window.editorController?.loadProject(project);
      window.timelineController?.render();
      window.showToast?.(`Loaded Sample Reel with "${tplObj?.name || 'Clean Default'}"! ▶`, 'success');
    } catch (err) {
      window.showToast?.(`Could not load sample reel: ${err.message}`, 'error');
    }
  }
  globalScope.launchGanaSampleReel = launchSampleReelIntoStudio;

  function renderExportHistory() {
    const el = document.getElementById('dashboardExportHistoryList');
    if (!el || typeof window.getExportHistory !== 'function') return;
    const history = window.getExportHistory();
    if (!history.length) {
      el.textContent = 'No exported videos recorded in this browser yet.';
      return;
    }
    el.innerHTML = history.slice(0, 5).map(item => (
      `<div style="padding:8px 10px; border:1px solid rgba(255,255,255,0.08); border-radius:8px; margin-bottom:6px; display:flex; justify-content:space-between;">
        <span><strong>${escapeText(item.title)}</strong> (${escapeText(item.format?.toUpperCase())} • ${escapeText(item.resolution)})</span>
        <span>${escapeText(item.sizeMB)} MB</span>
      </div>`
    )).join('');
  }

  function escapeText(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function openInfoDoc(docKey) {
    const docs = {
      privacy: {
        title: 'Privacy & Media Handling',
        body: 'Videos in local mode are stored privately inside your browser IndexedDB. When cloud features are connected, uploads transfer via private signed URLs and secrets remain exclusively on the backend.'
      },
      terms: {
        title: 'Terms & Usage Expectations',
        body: 'Gana Captions Studio renders local previews and browser-supported exports honestly. Word timestamps are marked as ASR-measured vs estimated where applicable.'
      },
      support: {
        title: 'Support & Diagnostics',
        body: 'Check backend connectivity via Settings → AI Providers. For bug reports, reference repository Ganeshcode-0/ganacaptionsstudio.'
      }
    };
    const item = docs[docKey] || docs.support;
    const titleEl = document.getElementById('infoDialogTitle');
    const bodyEl = document.getElementById('infoDialogBody');
    if (titleEl) titleEl.textContent = item.title;
    if (bodyEl) bodyEl.textContent = item.body;
    document.getElementById('infoDialogModal')?.classList.add('active');
  }

  function init() {
    renderLandingTemplates();
    startHeroWordCycle();
    renderExportHistory();
    refreshAuthIndicators();
    window.ganaAuth?.subscribe(refreshAuthIndicators);

    // Landing Interactive Dropzone + Starter Style + Category Tabs + Sticky Dock
    const landingDropzone = document.getElementById('landingDropzone');
    const landingFileInput = document.getElementById('landingFileInput');
    const landingChooseBtn = document.getElementById('landingChooseFileBtn');

    const handleLandingFile = (file) => {
      if (!file) return;
      if (!file.type.startsWith('video/') && !file.type.startsWith('audio/')) {
        window.showToast?.('Please select an MP4, MOV, WebM, MP3, or WAV file.', 'error');
        return;
      }
      pendingLandingFile = file;
      pendingLandingDuration = 15;
      landingDropzone?.classList.add('has-file');
      const titleEl = document.getElementById('landingDropTitle');
      const subEl = document.getElementById('landingDropSub');
      if (titleEl) titleEl.textContent = `Ready: ${file.name}`;
      if (subEl) subEl.textContent = `${(file.size / (1024 * 1024)).toFixed(1)} MB • Click "Create Captions →" to start`;

      const probeUrl = URL.createObjectURL(file);
      const probeEl = document.createElement(file.type.startsWith('audio/') ? 'audio' : 'video');
      probeEl.preload = 'metadata';
      probeEl.src = probeUrl;
      probeEl.onloadedmetadata = () => {
        if (Number.isFinite(probeEl.duration) && probeEl.duration > 0) {
          pendingLandingDuration = Math.round(probeEl.duration * 10) / 10;
          if (subEl) subEl.textContent = `${(file.size / (1024 * 1024)).toFixed(1)} MB • ${pendingLandingDuration.toFixed(1)}s • Ready`;
        }
        URL.revokeObjectURL(probeUrl);
      };
      probeEl.onerror = () => URL.revokeObjectURL(probeUrl);
      updateStickyDockState();
    };

    landingChooseBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      landingFileInput?.click();
    });
    landingDropzone?.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      landingFileInput?.click();
    });
    landingDropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      landingDropzone.classList.add('dragover');
    });
    landingDropzone?.addEventListener('dragleave', () => landingDropzone.classList.remove('dragover'));
    landingDropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      landingDropzone.classList.remove('dragover');
      if (e.dataTransfer.files?.[0]) handleLandingFile(e.dataTransfer.files[0]);
    });
    landingFileInput?.addEventListener('change', (e) => {
      if (e.target.files?.[0]) handleLandingFile(e.target.files[0]);
    });

    document.getElementById('landingTrySampleBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      launchSampleReelIntoStudio(selectedStarterTemplateId);
    });
    document.getElementById('stickyDockSampleBtn')?.addEventListener('click', () => {
      launchSampleReelIntoStudio(selectedStarterTemplateId);
    });
    document.getElementById('dashboardTrySampleBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      launchSampleReelIntoStudio(selectedStarterTemplateId);
    });

    document.querySelectorAll('#landingTemplateFilterPills .landing-tab-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#landingTemplateFilterPills .landing-tab-pill').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeLandingCategory = btn.dataset.filter || 'All';
        renderLandingTemplates();
      });
    });

    document.querySelectorAll('#landingScriptPreviewToggle .script-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('#landingScriptPreviewToggle .script-pill').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        activeScriptSample = btn.dataset.scriptSample || 'english';
        renderLandingTemplates();
      });
    });

    const handleLandingCreateAction = async () => {
      if (pendingLandingFile) {
        const lang = document.getElementById('landingLanguageSelect')?.value || 'telugu';
        const autoTrans = Boolean(document.getElementById('landingAutoTranscribeCheck')?.checked);
        const tplObj = window.templateManager?.getTemplateById(selectedStarterTemplateId);
        const url = URL.createObjectURL(pendingLandingFile);
        const project = await window.appStore.createProject({
          title: pendingLandingFile.name.replace(/\.[^/.]+$/, ''),
          aspectRatio: '9:16',
          language: lang,
          videoFile: pendingLandingFile,
          videoSrc: url,
          duration: pendingLandingDuration
        });
        window.switchView?.('editor');
        window.editorController?.loadProject(project);
        if (tplObj && selectedStarterTemplateId !== 'clean_default') {
          window.showToast?.(`Loaded clip with "${tplObj.name}" starter style ✨`);
        }
        if (autoTrans) {
          document.getElementById('generateAutoCaptionsBtn')?.click();
        }
        return;
      }
      window.switchView?.('editor');
      if (selectedStarterTemplateId && selectedStarterTemplateId !== 'clean_default') {
        document.querySelector(`[data-tpl-id="${selectedStarterTemplateId}"]`)?.click();
      }
    };

    document.getElementById('stickyDockCreateBtn')?.addEventListener('click', handleLandingCreateAction);
    if (typeof window !== 'undefined') {
      window.addEventListener('scroll', updateStickyDockState, { passive: true });
    }

    // Navigation bindings across Landing, Dashboard, and Studio
    document.getElementById('landingMobileMenuBtn')?.addEventListener('click', () => {
      document.getElementById('landingNav')?.classList.toggle('mobile-menu-open');
    });
    document.getElementById('landingOpenStudioBtn')?.addEventListener('click', () => window.switchView?.('editor'));
    document.getElementById('heroStartStudioBtn')?.addEventListener('click', handleLandingCreateAction);
    document.getElementById('heroDashboardBtn')?.addEventListener('click', () => {
      window.dashboardController?.render();
      renderExportHistory();
      window.switchView?.('dashboard');
    });
    document.getElementById('landingNavDashboardLink')?.addEventListener('click', (e) => {
      e.preventDefault();
      window.dashboardController?.render();
      renderExportHistory();
      window.switchView?.('dashboard');
    });
    document.getElementById('dashboardBrandBtn')?.addEventListener('click', (e) => {
      e.preventDefault();
      window.switchView?.('landing');
    });

    document.getElementById('landingSignInBtn')?.addEventListener('click', () => {
      if (window.ganaAuth?.getState()?.isAuthenticated) {
        window.dashboardController?.render();
        window.switchView?.('dashboard');
      } else {
        openAuthModal('signin');
      }
    });
    document.getElementById('heroGetStartedAuthBtn')?.addEventListener('click', () => openAuthModal('signup'));
    document.getElementById('headerAccountBtn')?.addEventListener('click', () => {
      if (window.ganaAuth?.getState()?.isAuthenticated) {
        document.getElementById('settingsModal')?.classList.add('active');
      } else {
        openAuthModal('signin');
      }
    });
    document.getElementById('dashboardAuthBtn')?.addEventListener('click', () => {
      if (window.ganaAuth?.getState()?.isAuthenticated) {
        document.getElementById('settingsModal')?.classList.add('active');
      } else {
        openAuthModal('signin');
      }
    });
    document.getElementById('dashboardSettingsBtn')?.addEventListener('click', () => {
      document.getElementById('settingsModal')?.classList.add('active');
    });

    // Auth Modal bindings
    document.getElementById('authTabSignIn')?.addEventListener('click', () => setAuthMode('signin'));
    document.getElementById('authTabSignUp')?.addEventListener('click', () => setAuthMode('signup'));
    document.getElementById('authTabReset')?.addEventListener('click', () => setAuthMode('reset'));
    document.getElementById('closeAuthModalBtn')?.addEventListener('click', () => document.getElementById('authModal')?.classList.remove('active'));
    document.getElementById('authContinueOfflineBtn')?.addEventListener('click', () => {
      document.getElementById('authModal')?.classList.remove('active');
      window.switchView?.('dashboard');
    });

    document.getElementById('authForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      // Registration and login are intentionally deferred; never invoke 501 endpoints or store fake sessions.
      showAuthBanner('Gana user login and registration are intentionally deferred (AUTH_DEFERRED). Click Continue Offline to work in Local Studio.');
    });

    // Settings Modal tabs & actions
    document.querySelectorAll('.settings-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.settings-tab-btn').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.settings-tab-panel').forEach(p => {
          p.style.display = p.id === btn.dataset.settingsTab ? 'block' : 'none';
        });
      });
    });

    document.getElementById('settingsSaveProfileBtn')?.addEventListener('click', async () => {
      const displayName = document.getElementById('settingsDisplayNameInput')?.value.trim() || '';
      try {
        await window.ganaAuth.updateProfile({ displayName });
        window.showToast?.('Profile updated!');
      } catch (err) {
        window.showToast?.(err.message, 'error');
      }
    });

    document.getElementById('settingsSignOutBtn')?.addEventListener('click', async () => {
      await window.ganaAuth.signOut();
      window.showToast?.('Signed out cleanly');
    });

    // Info Footer dialogs & Mobile Backdrop
    document.querySelectorAll('[data-info-doc]').forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        openInfoDoc(link.dataset.infoDoc);
      });
    });
    document.getElementById('closeInfoDialogBtn')?.addEventListener('click', () => {
      document.getElementById('infoDialogModal')?.classList.remove('active');
    });
    document.getElementById('mobileDrawerBackdrop')?.addEventListener('click', () => {
      window.uiStateManager?.closeMobilePanels();
    });
  }

  globalScope.cloudUI = { init, renderLandingTemplates, renderExportHistory, openAuthModal, refreshAuthIndicators };
})(typeof window !== 'undefined' ? window : globalThis);
