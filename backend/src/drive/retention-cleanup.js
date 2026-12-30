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

const { QuotaExceededError } = require('../errors/app-errors');

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const FREE_STORAGE_LIMIT_BYTES = 200 * 1024 * 1024; // 200 MB per Free customer
const APP_STORAGE_CAP_BYTES = 8 * 1024 * 1024 * 1024; // 8 GB application-wide cap
const APP_ALERT_THRESHOLDS = Object.freeze([
  { label: '6GB', bytes: 6 * 1024 * 1024 * 1024 },
  { label: '7GB', bytes: 7 * 1024 * 1024 * 1024 },
  { label: '7.5GB', bytes: 7.5 * 1024 * 1024 * 1024 }
]);
const RESERVATION_TTL_MS = 2 * 60 * 60 * 1000;

const DEFAULT_RETENTION_POLICY = Object.freeze({
  enabled: true,
  freeRetentionDays: 7,
  proRetentionMode: 'days', // Approved paid-plan retention is 98 days.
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
    this.planCatalog = options.planCatalog || null;
    this.policy = { ...DEFAULT_RETENTION_POLICY, ...(options.policy || {}) };
    this.lastRunAt = null;
    this.nextRunAt = null;
    this.history = [];
    this.schedulerConfigured = Boolean(options.schedulerConfigured);
    this.appUsedBytes = 0;
    this.customerUsedBytes = {}; // { [customerId]: bytes }
    this.reservations = {}; // { [reservationId]: { customerId, planCode, bytes, expiresAtMs } }
    this.deletionLedger = {}; // { [fileId]: { customerId, bytes, deletedAt } }
    this.committedReservations = {}; // idempotency ledger for completed uploads
    this.inventoryReconciledAt = null;
    this.reservationTtlMs = options.reservationTtlMs || RESERVATION_TTL_MS;
    this.freeStorageLimitBytes = options.freeStorageLimitBytes || FREE_STORAGE_LIMIT_BYTES;
    this.appStorageCapBytes = options.appStorageCapBytes || APP_STORAGE_CAP_BYTES;
    this._lockChain = Promise.resolve();
  }

  _withLock(fn) {
    const next = this._lockChain.then(fn, fn);
    this._lockChain = next.catch(() => {});
    return next;
  }

  async _hydrate() {
    if (!this.stateStore) return;
    const saved = await this.stateStore.load();
    if (saved.retentionPolicy) this.policy = { ...DEFAULT_RETENTION_POLICY, ...saved.retentionPolicy };
    if (Array.isArray(saved.retentionHistory)) this.history = saved.retentionHistory;
    if (saved.lastCleanupRunAt) this.lastRunAt = saved.lastCleanupRunAt;
    if (typeof saved.appUsedBytes === 'number') this.appUsedBytes = saved.appUsedBytes;
    if (saved.customerUsedBytes && typeof saved.customerUsedBytes === 'object') this.customerUsedBytes = { ...saved.customerUsedBytes };
    if (saved.reservations && typeof saved.reservations === 'object') this.reservations = { ...saved.reservations };
    if (saved.deletionLedger && typeof saved.deletionLedger === 'object') this.deletionLedger = { ...saved.deletionLedger };
    if (saved.committedReservations && typeof saved.committedReservations === 'object') this.committedReservations = { ...saved.committedReservations };
    if (saved.quotaInventoryReconciledAt) this.inventoryReconciledAt = saved.quotaInventoryReconciledAt;
  }

  async _persist() {
    if (!this.stateStore) return;
    await this.stateStore.save({
      retentionPolicy: this.policy,
      retentionHistory: this.history,
      lastCleanupRunAt: this.lastRunAt,
      appUsedBytes: this.appUsedBytes,
      customerUsedBytes: this.customerUsedBytes,
      reservations: this.reservations,
      deletionLedger: this.deletionLedger,
      committedReservations: this.committedReservations,
      quotaInventoryReconciledAt: this.inventoryReconciledAt
    });
  }

  async _mutateAtomic(fn) {
    if (this.stateStore && typeof this.stateStore.mutate === 'function') {
      return this.stateStore.mutate(async (saved) => {
        if (saved.retentionPolicy) this.policy = { ...DEFAULT_RETENTION_POLICY, ...saved.retentionPolicy };
        if (Array.isArray(saved.retentionHistory)) this.history = saved.retentionHistory;
        if (saved.lastCleanupRunAt) this.lastRunAt = saved.lastCleanupRunAt;
        this.appUsedBytes = typeof saved.appUsedBytes === 'number' ? saved.appUsedBytes : 0;
        this.customerUsedBytes = saved.customerUsedBytes && typeof saved.customerUsedBytes === 'object' ? { ...saved.customerUsedBytes } : {};
        this.reservations = saved.reservations && typeof saved.reservations === 'object' ? { ...saved.reservations } : {};
        this.deletionLedger = saved.deletionLedger && typeof saved.deletionLedger === 'object' ? { ...saved.deletionLedger } : {};
        this.committedReservations = saved.committedReservations && typeof saved.committedReservations === 'object' ? { ...saved.committedReservations } : {};
        this.inventoryReconciledAt = saved.quotaInventoryReconciledAt || this.inventoryReconciledAt;
        await fn();
        return {
          ...saved,
          retentionPolicy: this.policy,
          retentionHistory: this.history,
          lastCleanupRunAt: this.lastRunAt,
          appUsedBytes: this.appUsedBytes,
          customerUsedBytes: this.customerUsedBytes,
          reservations: this.reservations,
          deletionLedger: this.deletionLedger,
          committedReservations: this.committedReservations,
          quotaInventoryReconciledAt: this.inventoryReconciledAt
        };
      });
    }
    await this._hydrate();
    await fn();
    await this._persist();
    return null;
  }

  _pruneExpiredReservations(nowMs = Date.now()) {
    for (const [id, r] of Object.entries(this.reservations)) {
      if (r.expiresAtMs <= nowMs) delete this.reservations[id];
    }
  }

  _totalReservedBytes(customerId = null) {
    let total = 0;
    for (const r of Object.values(this.reservations)) {
      if (!customerId || r.customerId === customerId) total += Number(r.bytes || 0);
    }
    return total;
  }

  getQuotaSummary() {
    this._pruneExpiredReservations();
    const appReserved = this._totalReservedBytes();
    const effectiveAppBytes = this.appUsedBytes + appReserved;
    const alerts = APP_ALERT_THRESHOLDS.filter(t => effectiveAppBytes >= t.bytes).map(t => t.label);
    return {
      freeLimitBytes: this.freeStorageLimitBytes,
      appCapBytes: this.appStorageCapBytes,
      appUsedBytes: this.appUsedBytes,
      appReservedBytes: appReserved,
      effectiveAppBytes,
      uploadBlocked: effectiveAppBytes >= this.appStorageCapBytes,
      activeAlerts: alerts
    };
  }

  async reserveUploadStorage({ reservationId, customerId, planCode = 'free', bytes, nowMs = Date.now() }) {
    // Bootstrap existing Gana-owned media usage before admitting the first upload
    // after a fresh deployment or when the persisted quota baseline is absent.
    if (this.stateStore && this.driveService && typeof this.driveService._driveJson === 'function') {
      await this.ensureInventoryReconciled();
    }
    return this._withLock(async () => {
      let result = null;
      await this._mutateAtomic(async () => {
        this._pruneExpiredReservations(nowMs);
        const reqBytes = Number(bytes || 0);
        const appEffective = this.appUsedBytes + this._totalReservedBytes();
        if (appEffective + reqBytes > this.appStorageCapBytes) {
          throw new QuotaExceededError('Application-wide 8 GB storage cap reached. Uploads are blocked until storage is freed.', {
            capBytes: this.appStorageCapBytes,
            usedBytes: appEffective,
            requestedBytes: reqBytes
          });
        }

        const normalizedPlanCode = String(planCode || 'free').toLowerCase();
        const plan = this.planCatalog?.getPlan?.(normalizedPlanCode) || null;
        const isFree = normalizedPlanCode === 'free' || plan?.planCode === 'free';
        const customerLimitBytes = plan
          ? plan.maxStorageBytes
          : (isFree ? this.freeStorageLimitBytes : null);
        const fileLimitBytes = plan?.maxFileUploadBytes ?? null;
        const isTeamPlan = normalizedPlanCode === 'studio' || normalizedPlanCode === 'team';
        const teamLimitsNeedApproval = isTeamPlan && (
          plan?.teamStorageUploadStatus === 'BLOCKED_NEEDS_OWNER_CONFIRMATION' ||
          customerLimitBytes == null ||
          fileLimitBytes == null
        );
        if (teamLimitsNeedApproval) {
          throw new QuotaExceededError('Team storage and per-file upload limits are not configured. Uploads are disabled until the owner approves them.', {
            planCode: normalizedPlanCode,
            teamStorageUploadStatus: plan?.teamStorageUploadStatus || 'BLOCKED_NEEDS_OWNER_CONFIRMATION'
          });
        }
        if (fileLimitBytes != null && reqBytes > Number(fileLimitBytes)) {
          throw new QuotaExceededError('This upload exceeds the per-file limit for your current plan.', {
            planCode: normalizedPlanCode,
            fileLimitBytes: Number(fileLimitBytes),
            requestedBytes: reqBytes
          });
        }
        if (customerLimitBytes != null) {
          const custUsed = Number(this.customerUsedBytes[customerId] || 0) + this._totalReservedBytes(customerId);
          if (custUsed + reqBytes > Number(customerLimitBytes)) {
            throw new QuotaExceededError(isFree
              ? 'Free account 200 MB storage allowance exceeded.'
              : 'Your plan storage quota has been reached.', {
              planCode: normalizedPlanCode,
              limitBytes: Number(customerLimitBytes),
              usedBytes: custUsed,
              requestedBytes: reqBytes
            });
          }
        }

        this.reservations[reservationId] = {
          customerId,
          planCode,
          bytes: reqBytes,
          expiresAtMs: nowMs + this.reservationTtlMs
        };
        result = { reserved: true, reservationId, quota: this.getQuotaSummary() };
      });
      return result;
    });
  }

  async commitReservation(reservationId, actualBytes = null) {
    return this._withLock(async () => {
      let result = { committed: false };
      await this._mutateAtomic(async () => {
        if (this.committedReservations[reservationId]) {
          result = { committed: true, alreadyCommitted: true, quota: this.getQuotaSummary() };
          return;
        }
        const rec = this.reservations[reservationId];
        if (!rec) return;
        const finalBytes = actualBytes !== undefined && actualBytes !== null
          ? Number(actualBytes)
          : Number(rec.bytes || 0);
        if (!Number.isFinite(finalBytes) || finalBytes < 0 || finalBytes > Number(rec.bytes || 0)) {
          throw new QuotaExceededError('Uploaded size does not match its reserved storage capacity.', {
            reservedBytes: Number(rec.bytes || 0),
            actualBytes: finalBytes
          });
        }
        delete this.reservations[reservationId];
        this.appUsedBytes += finalBytes;
        this.customerUsedBytes[rec.customerId] = Number(this.customerUsedBytes[rec.customerId] || 0) + finalBytes;
        this.committedReservations[reservationId] = {
          customerId: rec.customerId,
          bytes: finalBytes,
          committedAt: new Date().toISOString()
        };
        // Bound this idempotency ledger; recent upload receipts remain retryable.
        const entries = Object.entries(this.committedReservations)
          .sort((a, b) => String(b[1]?.committedAt || '').localeCompare(String(a[1]?.committedAt || '')));
        this.committedReservations = Object.fromEntries(entries.slice(0, 10000));
        result = { committed: true, quota: this.getQuotaSummary() };
      });
      return result;
    });
  }

  /**
   * Recover quota accounting when a previously completed Drive upload has no
   * surviving reservation (for example, an older in-flight session). The file
   * must still exist and carry the exact customer/project tags before the
   * application-wide Drive inventory is reconciled and an idempotent receipt
   * is stored.
   */
  async recoverCompletedUploadReservation({ reservationId, customerId, projectId, fileId, actualBytes = null }) {
    if (!reservationId || !customerId || !projectId || !fileId) {
      return { committed: false, reason: 'missing_identity' };
    }

    const firstAttempt = await this.commitReservation(reservationId, actualBytes);
    if (firstAttempt.committed) return firstAttempt;

    if (!this.driveService || typeof this.driveService._driveJson !== 'function') {
      return { committed: false, reason: 'drive_inventory_unavailable' };
    }

    const file = await this.driveService._driveJson(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,size,appProperties,trashed`
    );
    const properties = file?.appProperties || {};
    if (!file?.id || file.id !== fileId || file.trashed ||
        properties.customerId !== customerId ||
        properties.projectId !== projectId ||
        !properties.assetRole || properties.assetRole === 'manifest') {
      return { committed: false, reason: 'drive_file_ownership_not_verified' };
    }

    const verifiedBytes = Number(file.size ?? actualBytes);
    if (!Number.isFinite(verifiedBytes) || verifiedBytes < 0 ||
        (actualBytes !== undefined && actualBytes !== null &&
         Number.isFinite(Number(actualBytes)) && verifiedBytes !== Number(actualBytes))) {
      return { committed: false, reason: 'drive_file_size_mismatch' };
    }

    // Rebuild the aggregate from the source of truth, not from a guessed delta.
    // This also counts the verified file exactly once and includes concurrent
    // completed uploads that may have occurred while the reservation was lost.
    await this.reconcileWithDriveInventory();

    let result = { committed: false };
    await this._mutateAtomic(async () => {
      if (this.committedReservations[reservationId]) {
        result = { committed: true, alreadyCommitted: true, quota: this.getQuotaSummary() };
        return;
      }
      // If a retried initiation recreated the reservation while inventory was
      // being read, remove it because Drive inventory already includes the file.
      delete this.reservations[reservationId];
      this.committedReservations[reservationId] = {
        customerId,
        bytes: verifiedBytes,
        fileId,
        recoveredFromDriveInventory: true,
        committedAt: new Date().toISOString()
      };
      const entries = Object.entries(this.committedReservations)
        .sort((a, b) => String(b[1]?.committedAt || '').localeCompare(String(a[1]?.committedAt || '')));
      this.committedReservations = Object.fromEntries(entries.slice(0, 10000));
      result = { committed: true, reconciled: true, quota: this.getQuotaSummary() };
    });
    return result;
  }

  async releaseReservation(reservationId) {
    return this._withLock(async () => {
      let result = { released: false };
      await this._mutateAtomic(async () => {
        if (this.reservations[reservationId]) {
          delete this.reservations[reservationId];
          result = { released: true };
        }
      });
      return result;
    });
  }

  async recordMediaDeletion({ fileId, customerId, bytes }) {
    return this._withLock(async () => {
      let result = { recorded: false };
      await this._mutateAtomic(async () => {
        if (!fileId || this.deletionLedger[fileId]) {
          result = { recorded: false, alreadyRecorded: Boolean(fileId && this.deletionLedger[fileId]) };
          return;
        }
        const dec = Math.max(0, Number(bytes || 0));
        this.deletionLedger[fileId] = {
          customerId: customerId || null,
          bytes: dec,
          deletedAt: new Date().toISOString()
        };
        this.appUsedBytes = Math.max(0, this.appUsedBytes - dec);
        if (customerId) {
          this.customerUsedBytes[customerId] = Math.max(0, Number(this.customerUsedBytes[customerId] || 0) - dec);
        }
        result = { recorded: true, decrementedBytes: dec, quota: this.getQuotaSummary() };
      });
      return result;
    });
  }

  async ensureInventoryReconciled() {
    await this._hydrate();
    if (this.inventoryReconciledAt) return this.getQuotaSummary();
    return this.reconcileWithDriveInventory();
  }

  async reconcileWithDriveInventory() {
    return this._withLock(async () => {
      let pageToken = null;
      let totalBytes = 0;
      const byCustomer = {};
      do {
        const q = encodeURIComponent(`trashed = false and mimeType != 'application/vnd.google-apps.folder'`);
        const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
        const res = await this.driveService._driveJson(
          `${DRIVE_API}/files?q=${q}&fields=nextPageToken,files(id,size,appProperties)&pageSize=200${pageParam}`
        );
        for (const f of (res?.files || [])) {
          const props = f.appProperties || {};
          // Count only files explicitly tagged as Gana customer-project media.
          // Exclude manifests and unrelated files visible through the Drive API.
          if (!props.customerId || !props.projectId || !props.assetRole || props.assetRole === 'manifest') continue;
          const sz = Math.max(0, Number(f.size || 0));
          totalBytes += sz;
          byCustomer[props.customerId] = (byCustomer[props.customerId] || 0) + sz;
        }
        pageToken = res?.nextPageToken || null;
      } while (pageToken);

      await this._mutateAtomic(async () => {
        this.appUsedBytes = totalBytes;
        this.customerUsedBytes = byCustomer;
        this.inventoryReconciledAt = new Date().toISOString();
      });
      return this.getQuotaSummary();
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
    if (patch.proRetentionMode !== undefined && ['days', 'calendar_month_end'].includes(patch.proRetentionMode)) {
      next.proRetentionMode = patch.proRetentionMode;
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

  async computeExpiresAtAsync({ planCode = 'free', uploadedAt = new Date() } = {}) {
    await this._hydrate();
    return this.computeExpiresAt({ planCode, uploadedAt });
  }

  computeExpiresAt({ planCode = 'free', uploadedAt = new Date() } = {}) {
    const normalizedPlanCode = String(planCode || 'free').toLowerCase();
    const isPaid = new Set([
      'creator', 'starter', 'creator_249',
      'pro', 'pro_creator', 'agency',
      'pro_plus', 'agency_plus',
      'studio', 'team', 'owner_admin'
    ]).has(normalizedPlanCode);
    const base = new Date(uploadedAt);
    if (isPaid && this.policy.proRetentionMode === 'calendar_month_end') {
      return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0, 23, 59, 59, 999)).toISOString();
    }
    const days = isPaid ? this.policy.proRetentionDays : this.policy.freeRetentionDays;
    return new Date(base.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
  }

  _effectiveRoles() {
    const set = new Set(this.policy.coveredRoles);
    if (this.policy.deleteAudioWithSource) set.add('audio');
    return set;
  }

  async runCleanup({ now = new Date(), dryRun = false, actor = null } = {}) {
    await this._hydrate();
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
        `${DRIVE_API}/files?q=${q}&fields=nextPageToken,files(id,name,size,appProperties,createdTime)${pageParam}&pageSize=100`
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
            const freedBytes = Number(f.size || 0);
            await this.recordMediaDeletion({ fileId: f.id, customerId: props.customerId, bytes: freedBytes });
            deletedCount += 1;
            deletedFiles.push({ fileId: f.id, role, customerId: props.customerId, projectId: props.projectId, bytes: freedBytes });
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
