/**
 * Gana Captions Studio — User Project Dashboard Controller
 * Manages Create, Search, Filter (All / Local Drafts / Cloud Synced),
 * Rename, Duplicate, Delete with confirmation, Empty/Loading/Error states,
 * accessible project-card dropdowns (outside-click & Escape dismissal),
 * and hybrid IndexedDB + Cloud project list rendering.
 */

(function initGanaDashboard(globalScope) {
  function filterProjectsList(projects, { query = '', filter = 'all', syncManager } = {}) {
    const q = String(query || '').trim().toLowerCase();
    return (projects || []).filter((p) => {
      const titleMatch = !q || String(p.title || '').toLowerCase().includes(q) || String(p.videoFileName || '').toLowerCase().includes(q);
      if (!titleMatch) return false;
      const badge = syncManager ? syncManager.getProjectSyncBadge(p) : { status: p.cloudSyncStatus || 'local_draft' };
      if (filter === 'cloud') return badge.status === 'cloud_synced';
      if (filter === 'local') return badge.status !== 'cloud_synced';
      return true;
    });
  }

  class DashboardController {
    constructor(options = {}) {
      this.store = options.store || globalScope.appStore;
      this.syncManager = options.syncManager || globalScope.ganaProjectSync;
      this.searchQuery = '';
      this.activeFilter = 'all';
      this.isLoading = false;
      this.syncError = null;
      this._docMenuCloserBound = false;
      this._activeMenuButton = null;
      this._onDocClick = null;
      this._onDocKeydown = null;
    }

    initEvents() {
      const searchInput = document.getElementById('dashboardSearchInput');
      searchInput?.addEventListener('input', (e) => {
        this.searchQuery = e.target.value || '';
        this.render();
      });
      searchInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && searchInput.value) {
          e.preventDefault();
          searchInput.value = '';
          this.searchQuery = '';
          this.render();
        }
      });

      document.querySelectorAll('[data-dashboard-filter]').forEach((btn) => {
        btn.setAttribute('aria-pressed', btn.classList.contains('active') ? 'true' : 'false');
        btn.addEventListener('click', () => {
          this.activeFilter = btn.dataset.dashboardFilter || 'all';
          document.querySelectorAll('[data-dashboard-filter]').forEach((b) => {
            const isActive = b === btn;
            b.classList.toggle('active', isActive);
            b.setAttribute('aria-pressed', isActive ? 'true' : 'false');
          });
          this.render();
        });
      });

      document.getElementById('dashboardNewProjectBtn')?.addEventListener('click', async () => {
        if (typeof window.openNewProjectModal === 'function') {
          window.openNewProjectModal();
        }
      });

      document.getElementById('dashboardBlankDraftBtn')?.addEventListener('click', async () => {
        const title = `Untitled Studio Draft ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        const created = await this.store.createProject({ title, aspectRatio: '9:16', duration: 15, captions: [] });
        if (window.editorController) await window.editorController.loadProject(created);
        if (typeof window.switchView === 'function') window.switchView('editor');
        window.showToast?.(`Created local draft "${title}"`);
      });

      document.getElementById('dashboardRetrySyncBtn')?.addEventListener('click', () => this.refreshFromCloud());
    }

    closeAllMenus({ restoreFocus = false } = {}) {
      if (typeof document === 'undefined') return;
      document.querySelectorAll('.project-card-menu').forEach((m) => {
        m.style.display = 'none';
      });
      document.querySelectorAll('.proj-kebab-btn').forEach((btn) => {
        btn.setAttribute('aria-expanded', 'false');
      });
      if (restoreFocus && this._activeMenuButton && typeof this._activeMenuButton.focus === 'function') {
        this._activeMenuButton.focus();
      }
      this._activeMenuButton = null;
    }

    bindGlobalMenuDismissal() {
      if (this._docMenuCloserBound || typeof document === 'undefined') return;
      this._docMenuCloserBound = true;

      this._onDocClick = (e) => {
        const target = e?.target;
        if (target && typeof target.closest === 'function' && target.closest('.project-kebab-wrap')) {
          return;
        }
        this.closeAllMenus();
      };

      this._onDocKeydown = (e) => {
        if (e.key === 'Escape' && this._activeMenuButton) {
          e.preventDefault();
          this.closeAllMenus({ restoreFocus: true });
        }
      };

      document.addEventListener('click', this._onDocClick);
      document.addEventListener('keydown', this._onDocKeydown);
    }

    destroy() {
      if (typeof document !== 'undefined') {
        if (this._onDocClick) document.removeEventListener('click', this._onDocClick);
        if (this._onDocKeydown) document.removeEventListener('keydown', this._onDocKeydown);
      }
      this._docMenuCloserBound = false;
      this._activeMenuButton = null;
      this._onDocClick = null;
      this._onDocKeydown = null;
    }

    async refreshFromCloud() {
      this.isLoading = true;
      this.syncError = null;
      this.render();
      try {
        if (!this.syncManager) return;
        const res = await this.syncManager.fetchCloudProjects();
        if (!res.synced && res.reason === 'signed_out') {
          this.syncError = 'Cloud sync is deferred while Gana account login is disabled. Showing local IndexedDB drafts.';
        } else if (!res.synced) {
          this.syncError = res.reason || 'Backend unavailable — showing local IndexedDB projects.';
        } else if (res.synced && this.store) {
          const merged = this.syncManager.mergeLocalAndCloud(this.store.getAllProjects(), res.projects);
          this.store.projects = merged;
          this.store.saveToStorage();
        }
      } finally {
        this.isLoading = false;
        this.render();
      }
    }

    render() {
      const grid = document.getElementById('projectsGrid');
      const countEl = document.getElementById('dashboardProjectCount');
      const statusBanner = document.getElementById('dashboardSyncBanner');
      if (!grid || !this.store) return;

      this._activeMenuButton = null;

      if (statusBanner) {
        if (this.isLoading) {
          statusBanner.style.display = 'flex';
          statusBanner.className = 'dashboard-banner dashboard-banner-info';
          statusBanner.innerHTML = '<div style="display:flex;align-items:center;gap:10px;"><img src="assets/gana-loading.gif" alt="Loading" style="width:28px;height:28px;border-radius:8px;background:#FFFFFF;object-fit:contain;flex-shrink:0;" /><span>Syncing cloud workspace...</span></div>';
        } else if (this.syncError) {
          statusBanner.style.display = 'flex';
          statusBanner.className = 'dashboard-banner dashboard-banner-warn';
          statusBanner.innerHTML = `<span>Backend sync unavailable (${this.escapeHtml(this.syncError)}). Showing offline IndexedDB drafts safely.</span> <button class="btn btn-ghost btn-sm" id="dashboardInlineRetryBtn">Retry</button>`;
          document.getElementById('dashboardInlineRetryBtn')?.addEventListener('click', () => this.refreshFromCloud());
        } else {
          statusBanner.style.display = 'none';
        }
      }

      const allProjects = this.store.getAllProjects();
      const filtered = filterProjectsList(allProjects, {
        query: this.searchQuery,
        filter: this.activeFilter,
        syncManager: this.syncManager
      });

      if (countEl) {
        countEl.textContent = `${filtered.length} project${filtered.length === 1 ? '' : 's'}`;
      }

      if (filtered.length === 0) {
        grid.innerHTML = `
          <div class="empty-state" style="grid-column: 1 / -1;">
            <div class="empty-icon">🎬</div>
            <h3>${allProjects.length === 0 ? 'No Projects Yet' : 'No Matching Projects'}</h3>
            <p>${allProjects.length === 0 ? 'Upload a video or start a local draft to begin captioning.' : 'Try clearing your search or switching project filters.'}</p>
            <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap; margin-top:14px;">
              <button class="btn btn-primary" id="emptyNewProjectBtn">+ Upload Video</button>
              <button class="btn btn-secondary" id="emptyBlankDraftBtn">Create Blank Draft</button>
            </div>
          </div>
        `;
        document.getElementById('emptyNewProjectBtn')?.addEventListener('click', () => window.openNewProjectModal?.());
        document.getElementById('emptyBlankDraftBtn')?.addEventListener('click', () => document.getElementById('dashboardBlankDraftBtn')?.click());
        return;
      }

      grid.innerHTML = '';
      const exportHistory = typeof globalScope.getExportHistory === 'function' ? globalScope.getExportHistory() : [];
      const exportedIds = new Set((exportHistory || []).map(e => e.projectId).filter(Boolean));

      const formatDurationMmSs = (secRaw) => {
        const total = Math.max(0, Math.round(Number(secRaw) || 0));
        if (!total) return 'Draft';
        const m = Math.floor(total / 60);
        const s = total % 60;
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      };

      filtered.forEach((p) => {
        const badge = this.syncManager ? this.syncManager.getProjectSyncBadge(p) : { status: 'local_draft', label: 'Local Draft' };
        const isExported = exportedIds.has(p.id);
        const statusLabel = isExported ? 'Exported' : (badge.status === 'cloud_synced' ? 'Synced' : 'Local Draft');
        const statusClass = isExported ? 'status-exported' : `sync-${badge.status}`;
        const updatedDate = p.updatedAt
          ? new Date(p.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
          : 'Just now';
        const durationLabel = formatDurationMmSs(p.duration);
        const capCount = Array.isArray(p.captions) ? p.captions.length : 0;

        const thumbHtml = p.thumbnailDataUrl
          ? `<img src="${this.escapeHtml(p.thumbnailDataUrl)}" alt="${this.escapeHtml(p.title)} thumbnail" loading="lazy">`
          : `<div class="project-thumbnail-placeholder">
              <span style="font-size:1.8rem;">▶</span>
              <span>${this.escapeHtml(p.videoFileName || 'Canvas Draft')}</span>
            </div>`;

        const card = document.createElement('div');
        card.className = 'project-card';
        card.dataset.projectId = p.id;
        card.innerHTML = `
          <div class="project-thumbnail" data-project-id="${p.id}" role="button" tabindex="0" aria-label="Open ${this.escapeHtml(p.title)} in Studio" title="Click to open in Studio">
            ${thumbHtml}
            <span class="project-sync-pill ${statusClass}">${this.escapeHtml(statusLabel)}</span>
            <span class="project-ratio-pill">${this.escapeHtml(p.aspectRatio || '9:16')}</span>
            <span class="project-duration-pill">${this.escapeHtml(durationLabel)}</span>
          </div>
          <div class="project-details compact">
            <div class="project-name-row" style="gap:10px; align-items:flex-start;">
              <div style="min-width:0; flex:1;">
                <h3 class="project-title" role="button" tabindex="0" title="${this.escapeHtml(p.title)}">${this.escapeHtml(p.title)}</h3>
                <div class="project-meta" style="margin-bottom:0; margin-top:4px; display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                  <span>${updatedDate}</span>
                  <span aria-hidden="true">•</span>
                  <span>${capCount} cue${capCount === 1 ? '' : 's'}</span>
                </div>
              </div>
              <div class="project-kebab-wrap">
                <button type="button" class="btn btn-ghost btn-sm proj-kebab-btn" aria-haspopup="menu" aria-expanded="false" aria-label="Project options for ${this.escapeHtml(p.title)}" title="Project actions">⋮</button>
                <div class="project-card-menu" role="menu" style="display:none;">
                  <button class="menu-item-btn open-proj-btn" role="menuitem" type="button">▶ Open Studio</button>
                  <button class="menu-item-btn rename-proj-btn" role="menuitem" type="button">✏️ Rename</button>
                  <button class="menu-item-btn dup-proj-btn" role="menuitem" type="button">⧉ Duplicate</button>
                  <button class="menu-item-btn danger delete-proj-btn" role="menuitem" type="button">🗑 Delete</button>
                </div>
              </div>
            </div>
          </div>
        `;

        const openProject = async () => {
          this.closeAllMenus();
          await this.store.setCurrentProject(p);
          await window.editorController?.loadProject(this.store.currentProject);
          window.switchView?.('editor');
        };

        card.querySelectorAll('.open-proj-btn, .project-thumbnail, .project-title').forEach((el) => {
          el.addEventListener('click', (e) => {
            e.stopPropagation();
            openProject();
          });
          if (!el.classList.contains('open-proj-btn')) {
            el.addEventListener('keydown', (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                openProject();
              }
            });
          }
        });

        const kebabBtn = card.querySelector('.proj-kebab-btn');
        const menuEl = card.querySelector('.project-card-menu');
        kebabBtn?.addEventListener('click', (e) => {
          e.stopPropagation();
          const willOpen = menuEl.style.display === 'none';
          this.closeAllMenus();
          if (willOpen) {
            menuEl.style.display = 'flex';
            kebabBtn.setAttribute('aria-expanded', 'true');
            this._activeMenuButton = kebabBtn;
          }
        });

        card.querySelector('.rename-proj-btn')?.addEventListener('click', async (e) => {
          e.stopPropagation();
          this.closeAllMenus();
          const nextName = prompt('Rename project:', p.title || 'Untitled Project');
          if (nextName && nextName.trim() && nextName.trim() !== p.title) {
            await this.store.renameProject(p.id, nextName.trim());
            this.render();
            window.showToast?.(`Renamed to "${nextName.trim()}"`);
          }
        });

        card.querySelector('.dup-proj-btn')?.addEventListener('click', async (e) => {
          e.stopPropagation();
          this.closeAllMenus();
          const copy = await this.store.duplicateProject(p.id);
          this.render();
          window.showToast?.(`Duplicated "${copy?.title || p.title}"`);
        });

        card.querySelector('.delete-proj-btn')?.addEventListener('click', async (e) => {
          e.stopPropagation();
          this.closeAllMenus();
          if (confirm(`Delete project "${p.title}" permanently? This removes local media from IndexedDB.`)) {
            await this.store.deleteProject(p.id);
            this.render();
            window.showToast?.('Project deleted');
          }
        });

        grid.appendChild(card);
      });

      this.bindGlobalMenuDismissal();
    }

    escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }
  }

  globalScope.DashboardController = DashboardController;
  globalScope.filterProjectsList = filterProjectsList;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { DashboardController, filterProjectsList };
  }
})(typeof window !== 'undefined' ? window : globalThis);
