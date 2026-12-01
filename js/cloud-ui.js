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
    if (landingBtn) landingBtn.textContent = state.isAuthenticated ? 'Go to Projects' : 'Account (Later)';

    if (dashSub) {
      dashSub.textContent = state.isAuthenticated
        ? `Signed in as ${state.user?.email || state.user?.id}. Projects merge local IndexedDB + cloud.`
        : 'Local-first mode active in IndexedDB. Gana user login & cloud sync are intentionally deferred.';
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

  function renderLandingTemplates() {
    const grid = document.getElementById('landingTemplatesGrid');
    if (!grid || !window.templateManager) return;
    const templates = window.templateManager.getAllTemplates().slice(0, 6);
    grid.innerHTML = '';

    templates.forEach((tpl) => {
      const card = document.createElement('div');
      card.className = 'landing-feature-card';
      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <strong>${escapeText(tpl.name)}</strong>
          <span class="badge badge-cyan">${escapeText(tpl.category)}</span>
        </div>
        <p>${escapeText(tpl.desc || 'Creator typography preset.')}</p>
        <button type="button" class="btn btn-secondary btn-sm">Try in Studio →</button>
      `;
      card.querySelector('button')?.addEventListener('click', () => {
        window.switchView?.('editor');
        document.querySelector(`[data-tpl-id="${tpl.id}"]`)?.click();
      });
      grid.appendChild(card);
    });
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
    renderExportHistory();
    refreshAuthIndicators();
    window.ganaAuth?.subscribe(refreshAuthIndicators);

    // Navigation bindings across Landing, Dashboard, and Studio
    document.getElementById('landingMobileMenuBtn')?.addEventListener('click', () => {
      document.getElementById('landingNav')?.classList.toggle('mobile-menu-open');
    });
    document.getElementById('landingOpenStudioBtn')?.addEventListener('click', () => window.switchView?.('editor'));
    document.getElementById('heroStartStudioBtn')?.addEventListener('click', () => window.switchView?.('editor'));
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
