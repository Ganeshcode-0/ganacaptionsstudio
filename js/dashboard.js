/**
 * Gana Captions Studio — User Project Dashboard Controller
 * Manages Create, Search, Filter (All / Local Drafts / Cloud Synced),
 * Rename, Duplicate, Delete with confirmation, Empty/Loading/Error states,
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
    }

    initEvents() {
      const searchInput = document.getElementById('dashboardSearchInput');
      searchInput?.addEventListener('input', (e) => {
        this.searchQuery = e.target.value || '';
        this.render();
      });

      document.querySelectorAll('[data-dashboard-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.activeFilter = btn.dataset.dashboardFilter || 'all';
          document.querySelectorAll('[data-dashboard-filter]').forEach(b => b.classList.toggle('active', b === btn));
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

      if (statusBanner) {
        if (this.isLoading) {
          statusBanner.style.display = 'flex';
          statusBanner.className = 'dashboard-banner dashboard-banner-info';
          statusBanner.innerHTML = '<span>Syncing cloud workspace...</span>';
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
            <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap; margin-top:12px;">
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
      filtered.forEach((p) => {
        const badge = this.syncManager ? this.syncManager.getProjectSyncBadge(p) : { status: 'local_draft', label: 'Local Draft' };
        const updatedDate = p.updatedAt
          ? new Date(p.updatedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
          : 'Just now';
        const durationSec = p.duration ? `${Math.round(p.duration)}s` : 'Draft';
        const capCount = Array.isArray(p.captions) ? p.captions.length : 0;

        const card = document.createElement('div');
        card.className = 'project-card';
        card.dataset.projectId = p.id;
        card.innerHTML = `
          <div class="project-thumbnail" data-project-id="${p.id}">
            <div class="project-thumbnail-placeholder">
              <span style="font-size:2rem;">▶</span>
              <span>${durationSec} • ${this.escapeHtml(p.videoFileName || 'Canvas Draft')}</span>
            </div>
            <span class="project-ratio-pill">${this.escapeHtml(p.aspectRatio || '9:16')}</span>
            <span class="project-sync-pill sync-${badge.status}">${this.escapeHtml(badge.label)}</span>
          </div>
          <div class="project-details">
            <div class="project-name-row">
              <h3 class="project-title" title="${this.escapeHtml(p.title)}">${this.escapeHtml(p.title)}</h3>
              <span class="badge badge-cyan">${this.escapeHtml(p.scriptMode || 'original')}</span>
            </div>
            <div class="project-meta">
              <span>Edited ${updatedDate}</span> • <span>${capCount} caption${capCount === 1 ? '' : 's'}</span>
            </div>
            <div class="project-card-actions">
              <button class="btn btn-primary btn-sm open-proj-btn" type="button">Open Studio</button>
              <button class="btn btn-ghost btn-sm rename-proj-btn" type="button" title="Rename Project">✏️</button>
              <button class="btn btn-ghost btn-sm dup-proj-btn" type="button" title="Duplicate Project">⧉</button>
              <button class="btn btn-ghost btn-sm delete-proj-btn" type="button" title="Delete Project">🗑</button>
            </div>
          </div>
        `;

        card.querySelectorAll('.open-proj-btn, .project-thumbnail').forEach((el) => {
          el.addEventListener('click', async () => {
            await this.store.setCurrentProject(p);
            await window.editorController?.loadProject(this.store.currentProject);
            window.switchView?.('editor');
          });
        });

        card.querySelector('.rename-proj-btn')?.addEventListener('click', (e) => {
          e.stopPropagation();
          const nextName = prompt('Rename project:', p.title || 'Untitled Project');
          if (nextName && nextName.trim()) {
            this.store.renameProject(p.id, nextName.trim());
            this.render();
            window.showToast?.(`Renamed to "${nextName.trim()}"`);
          }
        });

        card.querySelector('.dup-proj-btn')?.addEventListener('click', async (e) => {
          e.stopPropagation();
          const copy = await this.store.duplicateProject(p.id);
          this.render();
          window.showToast?.(`Duplicated "${copy?.title || p.title}"`);
        });

        card.querySelector('.delete-proj-btn')?.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (confirm(`Delete project "${p.title}" permanently? This removes local media from IndexedDB.`)) {
            await this.store.deleteProject(p.id);
            this.render();
            window.showToast?.('Project deleted');
          }
        });

        grid.appendChild(card);
      });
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
