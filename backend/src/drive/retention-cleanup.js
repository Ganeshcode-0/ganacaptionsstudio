/**
 * Configurable Retention Policy & Automatic Expired Media Cleanup Runner.
 * Defaults:
 *   - Free Creator: 7 days
 *   - Pro Creator: 14 weeks (98 days)
 *
 * Deletes ONLY expired media files (source video, proxy, temporary renders, exports;
 * audio separately configurable). NEVER deletes project.json or project folders.
 * Updates project.json so the UI honestly shows that expired media requires re-upload.
 */

'use strict';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';

const DEFAULT_RETENTION_POLICY = Object.freeze({
  enabled: true,
  freeRetentionDays: 7,
  proRetentionDays: 98,
  applyToExistingAssets: false,
  deleteAudioWithSource: false,
  coveredRoles: ['source', 'proxy', 'render_temp', 'export']
});

class DriveRetentionService {
  constructor(options = {}) {
    this.driveService = options.driveService;
    this.adminService = options.adminService || null;
    this.stateStore = options.stateStore || null;
    this.policy = { ...DEFAULT_RETENTION_POLICY, ...(options.policy || {}) };
    this.lastRunAt = null;
    this.nextRunAt = null;
    this.history = [];
    this.schedulerConfigured = Boolean(options.schedulerConfigured);
  }

  async _hydrate() {
    if (!this.stateStore) return;
    const saved = await this.stateStore.load();
    if (saved.retentionPolicy) this.policy = { ...DEFAULT_RETENTION_POLICY, ...saved.retentionPolicy };
    if (Array.isArray(saved.retentionHistory)) this.history = saved.retentionHistory;
    if (saved.lastCleanupRunAt) this.lastRunAt = saved.lastCleanupRunAt;
  }

  async _persist() {
    if (!this.stateStore) return;
    await this.stateStore.save({
      retentionPolicy: this.policy,
      retentionHistory: this.history,
      lastCleanupRunAt: this.lastRunAt
    });
  }

  async getPolicy() {
    await this._hydrate();
    return {
      ...this.policy,
      coveredRoles: [...this.policy.coveredRoles],
      lastRunAt: this.lastRunAt,
      nextRunAt: this.nextRunAt,
      schedulerConfigured: this.schedulerConfigured,
      schedulerNote: this.schedulerConfigured
        ? 'External scheduled cleanup trigger configured.'
        : 'Render Free plan sleeps when idle and has no built-in guaranteed cron; configure an external cron/GitHub Action or upgrade to run daily cleanup.'
    };
  }

  async updatePolicy(actor, patch = {}) {
    await this._hydrate();
    const next = { ...this.policy };
    if (patch.enabled !== undefined) next.enabled = Boolean(patch.enabled);
    if (patch.freeRetentionDays !== undefined) {
      const d = Number(patch.freeRetentionDays);
      if (Number.isInteger(d) && d >= 1 && d <= 3650) next.freeRetentionDays = d;
    }
    if (patch.proRetentionDays !== undefined) {
      const d = Number(patch.proRetentionDays);
      if (Number.isInteger(d) && d >= 1 && d <= 3650) next.proRetentionDays = d;
    }
    if (patch.applyToExistingAssets !== undefined) next.applyToExistingAssets = Boolean(patch.applyToExistingAssets);
    if (patch.deleteAudioWithSource !== undefined) next.deleteAudioWithSource = Boolean(patch.deleteAudioWithSource);
    if (Array.isArray(patch.coveredRoles)) {
      next.coveredRoles = patch.coveredRoles.map(r => String(r).trim()).filter(Boolean);
    }
    this.policy = next;
    await this._persist();
    this.adminService?.recordAudit?.({
      actor,
      action: 'drive_retention_policy.updated',
      targetType: 'drive_retention',
      targetId: 'policy',
      metadata: { policy: this.policy }
    });
    return this.getPolicy();
  }

  computeExpiresAt({ planCode = 'free', uploadedAt = new Date() } = {}) {
    const isPro = ['pro', 'pro_creator', 'studio', 'owner_admin'].includes(String(planCode).toLowerCase());
    const days = isPro ? this.policy.proRetentionDays : this.policy.freeRetentionDays;
    const baseMs = new Date(uploadedAt).getTime();
    return new Date(baseMs + days * 24 * 60 * 60 * 1000).toISOString();
  }

  _effectiveRoles() {
    const set = new Set(this.policy.coveredRoles);
    if (this.policy.deleteAudioWithSource) set.add('audio');
    return set;
  }

  async runCleanup({ now = new Date(), dryRun = false, actor = null } = {}) {
    if (!this.policy.enabled && !dryRun) {
      return { skipped: true, reason: 'retention_disabled', deletedCount: 0, failures: [] };
    }

    const nowMs = new Date(now).getTime();
    const roles = this._effectiveRoles();
    let pageToken = null;
    let scannedCount = 0;
    let deletedCount = 0;
    const deletedFiles = [];
    const failures = [];
    const touchedProjects = new Map();

    do {
      const q = encodeURIComponent(`trashed = false and mimeType != 'application/vnd.google-apps.folder'`);
      const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const res = await this.driveService._driveJson(
        `${DRIVE_API}/files?q=${q}&fields=nextPageToken,files(id,name,appProperties,createdTime)${pageParam}&pageSize=100`
      );
      const files = Array.isArray(res?.files) ? res.files : [];
      for (const f of files) {
        scannedCount += 1;
        const props = f.appProperties || {};
        const role = props.assetRole || '';
        // NEVER delete project.json or non-covered asset roles
        if (role === 'manifest' || !roles.has(role)) continue;

        let expiresMs = props.expiresAt ? Date.parse(props.expiresAt) : NaN;
        if (Number.isNaN(expiresMs) && this.policy.applyToExistingAssets && f.createdTime) {
          expiresMs = Date.parse(this.computeExpiresAt({ planCode: props.planAtUpload || 'free', uploadedAt: f.createdTime }));
        }
        if (Number.isNaN(expiresMs) || expiresMs > nowMs) continue;

        if (!dryRun) {
          try {
            await this.driveService.permanentlyDeleteFile(f.id);
            deletedCount += 1;
            deletedFiles.push({ fileId: f.id, role, customerId: props.customerId, projectId: props.projectId });
            if (props.customerId && props.projectId) {
              const key = `${props.customerId}::${props.projectId}`;
              if (!touchedProjects.has(key)) touchedProjects.set(key, []);
              touchedProjects.get(key).push({ fileId: f.id, role });
            }
          } catch (err) {
            failures.push({ fileId: f.id, error: err.message });
          }
        } else {
          deletedFiles.push({ fileId: f.id, role, customerId: props.customerId, projectId: props.projectId, dryRun: true });
        }
      }
      pageToken = res?.nextPageToken || null;
    } while (pageToken);

    // Update project.json manifests so UI reflects expired media honestly while preserving all captions/timings/styles
    for (const [key, expiredItems] of touchedProjects.entries()) {
      const [cid, pid] = key.split('::');
      try {
        const proj = await this.driveService.getOwnedProject(cid, pid);
        const manifest = { ...proj.manifest };
        manifest.assets = { ...(manifest.assets || {}) };
        for (const item of expiredItems) {
          manifest.assets[item.role] = {
            ...(manifest.assets[item.role] || {}),
            status: 'expired_media',
            requiresReupload: true,
            expiredAt: new Date(nowMs).toISOString(),
            deletedFileId: item.fileId
          };
        }
        manifest.mediaExpired = true;
        await this.driveService.saveOwnedProjectManifest(cid, pid, manifest);
      } catch (err) {
        failures.push({ projectId: pid, error: `Manifest update failed: ${err.message}` });
      }
    }

    const summary = {
      runAt: new Date(nowMs).toISOString(),
      dryRun,
      scannedCount,
      deletedCount,
      deletedFiles,
      failures
    };
    if (!dryRun) {
      this.lastRunAt = summary.runAt;
      this.history.unshift(summary);
      if (this.history.length > 50) this.history.length = 50;
      await this._persist();
      await this.adminService?.recordAudit?.({
        actor,
        action: 'drive_retention.cleanup_run',
        targetType: 'drive_retention',
        targetId: 'cleanup',
        metadata: { scannedCount, deletedCount, failureCount: failures.length }
      });
    }
    return summary;
  }

  async getHistory() {
    await this._hydrate();
    return [...this.history];
  }
}

module.exports = {
  DEFAULT_RETENTION_POLICY,
  DriveRetentionService
};
