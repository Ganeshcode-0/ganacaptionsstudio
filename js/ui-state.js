/**
 * Gana Captions Studio — View Navigation, Responsive Mobile Drawers, and UI State Manager
 */

(function initGanaUIState(globalScope) {
  const VIEWS = {
    landing: 'viewLanding',
    dashboard: 'viewDashboard',
    editor: 'viewEditor'
  };

  class UIStateManager {
    constructor() {
      this.currentView = 'landing';
      this.activeMobilePanel = null;
      this.listeners = new Set();
    }

    onChange(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    _emit() {
      for (const fn of this.listeners) {
        try { fn(this.currentView); } catch (_) {}
      }
    }

    switchView(viewName, { updateHash = true } = {}) {
      const normalized = VIEWS[viewName] ? viewName : 'editor';
      this.currentView = normalized;

      if (typeof document !== 'undefined') {
        const header = document.getElementById('studioHeader');
        Object.entries(VIEWS).forEach(([name, id]) => {
          const el = document.getElementById(id);
          if (!el) return;
          const isActive = name === normalized;
          el.classList.toggle('active', isActive);
          el.style.display = isActive ? 'block' : 'none';
        });

        if (header) {
          header.style.display = normalized === 'editor' ? 'flex' : 'none';
        }
        document.body.classList.toggle('in-studio', normalized === 'editor');

        if (normalized !== 'editor') {
          this.closeMobilePanels();
          if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
            window.scrollTo({ top: 0, behavior: 'auto' });
          }
        }
      }

      if (updateHash && typeof window !== 'undefined' && window.location) {
        const targetHash = normalized === 'landing' ? '#home' : (normalized === 'dashboard' ? '#projects' : '#studio');
        if (window.location.hash !== targetHash && window.history?.replaceState) {
          try { window.history.replaceState(null, '', targetHash); } catch (_) {}
        }
      }

      this._emit();
      return normalized;
    }

    openMobilePanel(panelSelector) {
      if (typeof document === 'undefined') return;
      this.closeMobilePanels();
      const target = document.querySelector(panelSelector);
      const backdrop = document.getElementById('mobileDrawerBackdrop');
      if (target) {
        target.classList.add('mobile-panel-open');
        this.activeMobilePanel = target;
      }
      if (backdrop) backdrop.classList.add('active');
    }

    closeMobilePanels() {
      if (typeof document === 'undefined') return;
      document.querySelectorAll('.mobile-panel-open').forEach(el => el.classList.remove('mobile-panel-open'));
      const capcutDrawer = document.getElementById('capcutMobileDrawer');
      if (capcutDrawer) capcutDrawer.classList.remove('active', 'open');
      const backdrop = document.getElementById('mobileDrawerBackdrop');
      if (backdrop) backdrop.classList.remove('active');
      this.activeMobilePanel = null;
    }
  }

  const uiState = new UIStateManager();
  globalScope.uiStateManager = uiState;
  globalScope.switchView = (viewName, opts) => uiState.switchView(viewName, opts);

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { UIStateManager, VIEWS };
  }
})(typeof window !== 'undefined' ? window : globalThis);
