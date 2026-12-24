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
    const passInput = document.getElementById('authPasswordInput');
    const submitBtn = document.getElementById('authSubmitBtn');
    const banner = document.getElementById('authStatusBanner');

    if (banner) {
      banner.style.display = 'none';
      banner.textContent = '';
    }
    document.getElementById('authTabSignIn')?.classList.toggle('active', mode === 'signin');
    document.getElementById('authTabSignUp')?.classList.toggle('active', mode === 'signup');
    document.getElementById('authTabReset')?.classList.toggle('active', mode === 'reset');

    if (mode === 'signup') {
      if (title) title.textContent = 'Create your Gana Studio account';
      if (nameGroup) nameGroup.style.display = 'block';
      if (passGroup) passGroup.style.display = 'block';
      if (passInput) passInput.required = true;
      if (submitBtn) {
        submitBtn.textContent = 'Create Account';
        submitBtn.disabled = false;
      }
    } else if (mode === 'reset') {
      if (title) title.textContent = 'Reset Password';
      if (nameGroup) nameGroup.style.display = 'none';
      if (passGroup) passGroup.style.display = 'none';
      if (passInput) passInput.required = false;
      if (submitBtn) {
        submitBtn.textContent = 'Send Recovery Link';
        submitBtn.disabled = false;
      }
    } else {
      if (title) title.textContent = 'Sign in to Gana Studio';
      if (nameGroup) nameGroup.style.display = 'none';
      if (passGroup) passGroup.style.display = 'block';
      if (passInput) passInput.required = true;
      if (submitBtn) {
        submitBtn.textContent = 'Sign In with Email';
        submitBtn.disabled = false;
      }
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

    const displayLabel = state.user?.user_metadata?.full_name || state.user?.displayName || state.user?.email || 'Signed In';
    const label = state.isAuthenticated
      ? `👤 ${displayLabel}`
      : '👤 Sign In / Offline';

    if (headerBtn) headerBtn.textContent = label;
    if (dashBtn) dashBtn.textContent = label;
    if (landingBtn) landingBtn.textContent = state.isAuthenticated ? 'My Projects' : 'Sign In';

    if (dashSub) {
      dashSub.textContent = state.isAuthenticated
        ? `Signed in as ${state.user?.email || state.user?.id}. Projects sync alongside local drafts.`
        : 'Saved privately on this device. Works offline with optional Google Sign-In.';
    }

    if (settingsSummary) {
      if (state.isAuthenticated) {
        settingsSummary.innerHTML = `<span>Signed in via Supabase as <strong>${escapeText(state.user?.email || displayLabel)}</strong></span><span class="badge badge-cyan">Connected</span>`;
      } else {
        settingsSummary.innerHTML = '<span>Local-First Mode (Sign in with Google or Email anytime)</span><button type="button" class="btn btn-secondary btn-sm" id="settingsOpenAuthInlineBtn">Sign In</button>';
        document.getElementById('settingsOpenAuthInlineBtn')?.addEventListener('click', () => openAuthModal('signin'));
      }
    }

    if (profileEdit) profileEdit.style.display = state.isAuthenticated ? 'block' : 'none';
    if (signOutBtn) signOutBtn.style.display = state.isAuthenticated ? 'inline-flex' : 'none';

    if (saveStatusText && window.ganaProjectSync && window.appStore?.currentProject) {
      saveStatusText.textContent = window.ganaProjectSync.getProjectSyncBadge(window.appStore.currentProject).label;
    }

    const driveStatusEl = document.getElementById('settingsDriveStatusText');
    const driveConnectBtn = document.getElementById('settingsDriveConnectBtn');
    const driveSummary = window.ganaDriveBYOS?.getStatusSummary?.();
    if (driveStatusEl && driveSummary) {
      driveStatusEl.textContent = driveSummary.message;
      driveStatusEl.style.color = driveSummary.connected ? '#34d399' : '';
    }
    if (driveConnectBtn && driveSummary) {
      driveConnectBtn.textContent = driveSummary.connected ? '✓ connected storage Connected' : '🔗 Authorize connected storage';
    }
  }

  function openAuthModal(mode = 'signin') {
    setAuthMode(mode);
    const driveChk = document.getElementById('googleDriveSyncConsentChk');
    if (driveChk && driveChk.dataset.userToggled !== '1') {
      driveChk.checked = true;
    }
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
      if (clipLbl) clipLbl.textContent = 'Drop or choose a video clip to begin';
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

    if (tpl.isKineticDualLayer) {
      const depthWords = {
        english: ['being a', '$1M'],
        telugu: ['మీ వీడియో', 'వైరల్'],
        tenglish: ['ee video', 'VIRAL']
      };
      const [frontSub, behindWord] = depthWords[scriptSample] || depthWords.english;
      return `
        <div class="kinetic-portrait-depth-card">
          <img class="kpd-bg" src="assets/gana_creator_portrait.jpg" alt="Gana Creator Portrait" loading="lazy" />
          <span class="kpd-behind-word">${escapeText(behindWord)}</span>
          <img class="kpd-fg" src="assets/gana_creator_fg.png" alt="" aria-hidden="true" loading="lazy" />
          <span class="kpd-front-sub">${escapeText(frontSub)}</span>
        </div>
      `;
    }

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

    const animName = s.animation || 'word_spring';
    return `
      <span class="landing-swatch-animated gana-anim-${escapeText(animName)}" data-anim="${escapeText(animName)}" style="display:inline-block; ${boxCss} font-family:${s.fontFamily || "'Plus Jakarta Sans', sans-serif"}; font-weight:${weight}; font-style:${fontStyle}; text-transform:${transform}; font-size:15px; color:${color}; ${strokeCss} ${shadowCss}">
        ${escapeText(leadWord)} <span class="landing-swatch-kw" style="display:inline-block; color:${highlight};">${escapeText(keyWord)}</span>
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
      const isPortrait = !!tpl.isKineticDualLayer;
      card.className = `landing-swatch-card ${isSelected ? 'selected' : ''} ${isPortrait ? 'is-portrait-depth' : ''}`;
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
        body: 'Videos in local mode stay privately inside your browser IndexedDB. When you sign in with Google with account storage enabled (account-storage permission), Gana Captions Studio saves your projects, captions, and media exclusively inside a dedicated "Gana Captions Studio" folder in your own connected storage — Gana cannot access unrelated files in your storage account and never archives your source videos on Gana-owned servers.'
      },
      terms: {
        title: 'Terms & Conditions',
        body: '1. Bring Your Own Storage (connected storage): By signing in with Google, Gana Captions Studio automatically selects personal connected storage storage (https://www.googleapis.com/auth/account-storage permission) to store your drafts, project backups, and exported clips in your own "Gana Captions Studio" folder. You retain 100% ownership of your media and may uncheck storage sync before signing in or revoke access anytime in your account settings.\n\n2. Local & Cloud Metadata: Project metadata syncs privately to your authenticated account while video binaries remain local or in your personal Drive.\n\n3. Honest Captions & Exports: Word timestamps report ASR-measured vs estimated sources honestly, and exports render locally in browser-supported codecs.'
      },
      support: {
        title: 'Support & Diagnostics',
        body: 'Check backend connectivity via Settings → App Status. For bug reports, reference repository Ganeshcode-0/ganacaptionsstudio.'
      }
    };
    const item = docs[docKey] || docs.support;
    const titleEl = document.getElementById('infoDialogTitle');
    const bodyEl = document.getElementById('infoDialogBody');
    if (titleEl) titleEl.textContent = item.title;
    if (bodyEl) {
      bodyEl.innerHTML = '';
      String(item.body).split('\n\n').forEach((para) => {
        const p = document.createElement('p');
        p.style.margin = '0 0 10px 0';
        p.textContent = para;
        bodyEl.appendChild(p);
      });
    }
    document.getElementById('infoDialogModal')?.classList.add('active');
  }

  function refreshResumeButtons() {
    const candidate = window.appStore?.getResumeCandidate?.();
    const btns = [
      document.getElementById('landingResumeDraftBtn'),
      document.getElementById('dashboardResumeDraftBtn')
    ];
    if (!candidate) {
      btns.forEach(b => { if (b) b.style.display = 'none'; });
      return;
    }
    const sec = Math.max(0, Number(candidate.lastPlayheadTime || 0));
    const mins = Math.floor(sec / 60).toString().padStart(2, '0');
    const secs = (sec % 60).toFixed(1).padStart(4, '0');
    const shortTitle = (candidate.title || 'Draft').slice(0, 18);
    const label = sec > 0.05
      ? `⏯ Resume: ${shortTitle} (${mins}:${secs})`
      : `⏯ Resume: ${shortTitle}`;
    btns.forEach(b => {
      if (!b) return;
      b.style.display = 'inline-flex';
      b.textContent = label;
    });
  }

  async function resumeLastDraft() {
    const candidate = window.appStore?.getResumeCandidate?.();
    if (!candidate) return;
    const proj = await window.appStore.setCurrentProject(candidate.id);
    window.switchView?.('editor');
    window.editorController?.loadProject(proj || candidate);
    window.timelineController?.render();
    window.showToast?.(`Resumed "${(proj || candidate).title}" right where you left off! ⏯`, 'success');
  }

  function init() {
    renderLandingTemplates();
    startHeroWordCycle();
    renderExportHistory();
    refreshAuthIndicators();
    refreshResumeButtons();
    let wasAuthed = Boolean(window.ganaAuth?.getState?.()?.isAuthenticated);
    window.ganaAuth?.subscribe((nextState) => {
      refreshAuthIndicators();
      const nowAuthed = Boolean(nextState?.isAuthenticated);
      if (nowAuthed && !wasAuthed && window.uiStateManager?.currentView === 'landing') {
        window.dashboardController?.render();
        renderExportHistory();
        window.switchView?.('dashboard');
      }
      wasAuthed = nowAuthed;
    });
    window.appStore?.subscribe(refreshResumeButtons);

    document.getElementById('landingResumeDraftBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      resumeLastDraft();
    });
    document.getElementById('dashboardResumeDraftBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      resumeLastDraft();
    });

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

    window.ganaAuth?.handleAuthCallbackFromUrl?.()
      .then((res) => {
        if (res?.isAuthenticated) {
          refreshAuthIndicators();
          window.showToast?.(`Signed in as ${res.user?.email || 'Creator'}!`, 'success');
        }
      })
      .catch((authErr) => {
        showAuthBanner(authErr.message || 'Google sign-in could not be completed.', 'error');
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

    document.getElementById('googleDriveSyncConsentChk')?.addEventListener('change', (e) => {
      e.target.dataset.userToggled = '1';
    });
    document.getElementById('authDriveTermsLink')?.addEventListener('click', (e) => {
      e.preventDefault();
      openInfoDoc('terms');
    });

    document.getElementById('authGoogleSignInBtn')?.addEventListener('click', async () => {
      try {
        await window.ganaAuth.signInWithGoogle();
      } catch (err) {
        showAuthBanner(err.message || 'Could not start Google Sign-In.', 'error');
      }
    });

    document.getElementById('authForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('authEmailInput')?.value.trim() || '';
      const password = document.getElementById('authPasswordInput')?.value || '';
      const displayName = document.getElementById('authDisplayNameInput')?.value.trim() || '';
      const submitBtn = document.getElementById('authSubmitBtn');
      if (submitBtn) submitBtn.disabled = true;
      try {
        if (authMode === 'signup') {
          const out = await window.ganaAuth.signUp({ email, password, displayName });
          if (out.verificationRequired) {
            showAuthBanner('Account created! Check your email inbox to confirm before signing in.', 'info');
          } else {
            document.getElementById('authModal')?.classList.remove('active');
            window.showToast?.('Signed up and connected!', 'success');
          }
        } else if (authMode === 'reset') {
          await window.ganaAuth.requestPasswordReset(email);
          showAuthBanner('Password reset email sent! Check your inbox.', 'info');
        } else {
          await window.ganaAuth.signIn({ email, password });
          document.getElementById('authModal')?.classList.remove('active');
          window.showToast?.('Signed in cleanly!', 'success');
        }
      } catch (err) {
        showAuthBanner(err.message || 'Authentication failed.', 'error');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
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
      refreshAuthIndicators();
      document.getElementById('settingsModal')?.classList.remove('active');
      window.switchView?.('landing');
      window.showToast?.('Signed out cleanly');
    });

    // Central online storage Storage Controls (Customers sign in with Google; owner Drive holds cloud storage)
    document.getElementById('settingsDriveConnectBtn')?.addEventListener('click', async () => {
      try {
        await window.ganaAuth?.signInWithGoogle?.();
      } catch (err) {
        window.showToast?.(err.message || 'Could not start Google Sign-In.', 'error');
      }
    });

    document.getElementById('settingsDriveBackupBtn')?.addEventListener('click', async () => {
      const project = window.appStore?.currentProject;
      if (!project) return;
      if (!window.ganaAuth?.getState?.()?.isAuthenticated) {
        window.showToast?.('Sign in with Google first to sync your projects to online storage.', 'info');
        return;
      }
      try {
        if (window.ganaIdbSync) {
          await window.ganaIdbSync.saveEditLocallyAndQueue(project);
          await window.ganaIdbSync.flushProject(project.id);
          window.showToast?.(`Synced "${project.name || 'project'}" to online storage! ☁️`);
        }
      } catch (err) {
        window.showToast?.(err.message || 'Cloud sync failed.', 'error');
      }
    });

    document.getElementById('settingsDriveListBtn')?.addEventListener('click', async () => {
      const drive = window.ganaDriveBYOS;
      const listEl = document.getElementById('settingsDriveFilesList');
      if (!drive || !listEl) return;
      if (!drive.isAuthorized()) {
        window.showToast?.('Sign in with Google + storage access first to browse your saved Drive projects.', 'info');
        return;
      }
      listEl.style.display = 'block';
      listEl.textContent = 'Loading files from your connected storage...';
      try {
        const files = await drive.listAppFiles();
        if (files.length === 0) {
          listEl.textContent = 'No Gana Studio backups found in your storage account folder yet.';
          return;
        }
        listEl.innerHTML = '';
        files.forEach((f) => {
          const row = document.createElement('div');
          row.style.cssText = 'display:flex; align-items:center; justify-content:space-between; padding:5px 0; border-bottom:1px solid rgba(255,255,255,0.06); gap:8px;';
          const nameSpan = document.createElement('span');
          nameSpan.textContent = f.name;
          nameSpan.style.cssText = 'overflow:hidden; text-overflow:ellipsis; white-space:nowrap;';
          row.appendChild(nameSpan);
          if (String(f.name || '').endsWith('.gana.json')) {
            const loadBtn = document.createElement('button');
            loadBtn.type = 'button';
            loadBtn.className = 'btn btn-secondary btn-sm';
            loadBtn.style.cssText = 'padding:2px 8px; font-size:0.72rem;';
            loadBtn.textContent = 'Restore';
            loadBtn.addEventListener('click', async () => {
              try {
                const projData = await drive.downloadProjectJson(f.id);
                if (projData && projData.id) {
                  await window.appStore.setCurrentProject(projData);
                  window.editorController?.loadProject(projData);
                  document.getElementById('settingsModal')?.classList.remove('active');
                  window.showToast?.(`Restored "${projData.title || f.name}" from connected storage!`);
                }
              } catch (dlErr) {
                window.showToast?.(dlErr.message || 'Could not load project from your account.', 'error');
              }
            });
            row.appendChild(loadBtn);
          }
          listEl.appendChild(row);
        });
      } catch (err) {
        listEl.textContent = err.message || 'Could not list Drive files.';
      }
    });

    document.getElementById('exportSaveToDriveBtn')?.addEventListener('click', async () => {
      const drive = window.ganaDriveBYOS;
      const exporter = window.videoExporter;
      if (!drive || !exporter?.lastExportBlob) {
        window.showToast?.('Render/export a video first before saving to connected storage.', 'info');
        return;
      }
      if (!drive.isAuthorized()) {
        window.showToast?.('Authorize connected storage in Sign In first to save videos directly to your storage account.', 'info');
        openAuthModal('signin');
        return;
      }
      try {
        const res = await drive.uploadFile({
          name: exporter.lastExportFileName || 'gana_captioned_video.webm',
          blob: exporter.lastExportBlob,
          mimeType: exporter.lastExportMime || 'video/webm'
        });
        window.showToast?.(`Saved "${res?.name || 'video'}" directly to your connected storage! ☁️`);
      } catch (err) {
        window.showToast?.(err.message || 'connected storage upload failed.', 'error');
      }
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
