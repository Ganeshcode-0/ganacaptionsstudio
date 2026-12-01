/**
 * Gana Captions Studio — Hybrid Local IndexedDB + Cloud Sync Coordinator
 * Preserves local IndexedDB offline drafts at all times and clearly marks sync state:
 * 'local_draft' | 'syncing' | 'cloud_synced' | 'sync_error' | 'waiting_for_backend'
 */

(function initGanaProjectSync(globalScope) {
  class ProjectSyncManager {
    constructor(options = {}) {
      this.apiClient = options.apiClient || globalScope.ganaApiClient;
      this.authManager = options.authManager || globalScope.ganaAuth;
      this.backendAvailable = false;
      this.lastError = null;
    }

    async probeBackend() {
      try {
        await this.apiClient.getHealth({ timeoutMs: 4000 });
        this.backendAvailable = true;
        this.lastError = null;
        return { reachable: true };
      } catch (err) {
        this.backendAvailable = false;
        this.lastError = err.message;
        return { reachable: false, error: err.message };
      }
    }

    getProjectSyncBadge(project) {
      if (!project) return { status: 'local_draft', label: 'Local Draft' };
      if (project.cloudSyncStatus === 'cloud_synced' && project.cloudId) {
        return { status: 'cloud_synced', label: 'Cloud Synced' };
      }
      if (project.cloudSyncStatus === 'sync_error') {
        return { status: 'sync_error', label: 'Sync Retry Needed' };
      }
      if (!this.authManager?.getState()?.isAuthenticated) {
        return { status: 'local_draft', label: 'Local Draft (Offline)' };
      }
      if (!this.backendAvailable) {
        return { status: 'waiting_for_backend', label: 'Waiting for Backend' };
      }
      return { status: 'local_draft', label: 'Local Draft' };
    }

    async fetchCloudProjects() {
      if (!this.authManager?.getState()?.isAuthenticated) {
        return { synced: false, reason: 'signed_out', projects: [] };
      }
      try {
        const res = await this.apiClient.request('/api/projects?limit=50&offset=0', {
          method: 'GET',
          auth: true
        });
        this.backendAvailable = true;
        return { synced: true, projects: res.projects || [] };
      } catch (err) {
        if (err.code === 'NETWORK_ERROR' || err.code === 'TIMEOUT') {
          this.backendAvailable = false;
        }
        return { synced: false, reason: err.message, projects: [] };
      }
    }

    async pushProjectMetadata(localProject) {
      if (!this.authManager?.getState()?.isAuthenticated) {
        return { ...localProject, cloudSyncStatus: 'local_draft' };
      }
      try {
        if (localProject.cloudId) {
          const res = await this.apiClient.request(`/api/projects/${encodeURIComponent(localProject.cloudId)}`, {
            method: 'PATCH',
            auth: true,
            body: { title: localProject.title, language: localProject.scriptMode || 'auto' }
          });
          return {
            ...localProject,
            cloudId: res.project?.id || localProject.cloudId,
            cloudSyncStatus: 'cloud_synced',
            lastSyncedAt: new Date().toISOString()
          };
        }
        const created = await this.apiClient.request('/api/projects', {
          method: 'POST',
          auth: true,
          body: { title: localProject.title, language: localProject.scriptMode || 'auto' }
        });
        return {
          ...localProject,
          cloudId: created.project?.id || null,
          cloudSyncStatus: created.project?.id ? 'cloud_synced' : 'local_draft',
          lastSyncedAt: new Date().toISOString()
        };
      } catch (err) {
        return {
          ...localProject,
          cloudSyncStatus: 'sync_error',
          cloudSyncError: err.message
        };
      }
    }

    mergeLocalAndCloud(localProjects = [], cloudProjects = []) {
      const merged = new Map();
      for (const local of localProjects) {
        merged.set(local.cloudId || local.id, {
          ...local,
          cloudSyncStatus: local.cloudSyncStatus || 'local_draft'
        });
      }
      for (const cloud of cloudProjects) {
        const existing = merged.get(cloud.id);
        merged.set(cloud.id, existing
          ? { ...existing, cloudId: cloud.id, cloudSyncStatus: 'cloud_synced' }
          : {
              id: cloud.id,
              cloudId: cloud.id,
              title: cloud.title,
              aspectRatio: '9:16',
              scriptMode: cloud.language || 'original',
              duration: 0,
              captions: [],
              createdAt: cloud.createdAt || cloud.created_at || new Date().toISOString(),
              updatedAt: cloud.updatedAt || cloud.updated_at || new Date().toISOString(),
              cloudSyncStatus: 'cloud_synced'
            });
      }
      return [...merged.values()].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    }
  }

  globalScope.ProjectSyncManager = ProjectSyncManager;
  globalScope.ganaProjectSync = new ProjectSyncManager();

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { ProjectSyncManager };
  }
})(typeof window !== 'undefined' ? window : globalThis);
