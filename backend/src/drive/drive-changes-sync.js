/**
 * Bidirectional Google Drive Changes API Sync, Webhook Verification & Conflict Resolver.
 * - Obtains & persists Drive startPageToken.
 * - Validates incoming changes.watch webhook signals (channelId + X-Goog-Channel-Token).
 * - Polls changes.list across all pages, updating nextPageToken ONLY after processing.
 * - Ignores self-originated echoes (matching saveSequence/contentHash) to prevent save loops.
 * - Preserves conflicting versions (never overwrites newer external Drive edits with stale local state).
 */

'use strict';

const crypto = require('crypto');
const { ForbiddenError, ValidationError } = require('../errors/app-errors');

const DRIVE_API = 'https://www.googleapis.com/drive/v3';

class DriveChangesSync {
  constructor(options = {}) {
    this.driveService = options.driveService;
    this.webhookToken = options.webhookToken || '';
    this.webhookUrl = options.webhookUrl || 'https://ganacaptionsstudio.onrender.com/api/webhooks/google-drive/changes';
    this.pageToken = options.initialPageToken || null;
    this.channel = null; // { id, resourceId, expirationMs }
    this.processedChangeKeys = new Set();
    this.pendingExternalUpdates = new Map(); // customerId -> Map<projectId, update>
    this.lastCheckedAt = null;
    this.lastError = null;
  }

  async ensureStartPageToken() {
    if (this.pageToken) return this.pageToken;
    const res = await this.driveService._driveJson(`${DRIVE_API}/changes/startPageToken`);
    this.pageToken = res?.startPageToken || '1';
    return this.pageToken;
  }

  async registerWatchChannel({ ttlMs = 6 * 24 * 60 * 60 * 1000 } = {}) {
    if (!this.webhookToken) {
      throw new ValidationError('GOOGLE_DRIVE_WEBHOOK_TOKEN is required to register a Drive watch channel.');
    }
    const startToken = await this.ensureStartPageToken();
    const channelId = `gana_ch_${crypto.randomUUID()}`;
    const expiration = Date.now() + ttlMs;
    const res = await this.driveService._driveJson(
      `${DRIVE_API}/changes/watch?pageToken=${encodeURIComponent(startToken)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: channelId,
          type: 'web_hook',
          address: this.webhookUrl,
          token: this.webhookToken,
          expiration: String(expiration)
        })
      }
    );
    this.channel = {
      id: res?.id || channelId,
      resourceId: res?.resourceId || null,
      expirationMs: Number(res?.expiration || expiration)
    };
    return this.channel;
  }

  isChannelExpiringSoon(thresholdMs = 12 * 60 * 60 * 1000) {
    if (!this.channel?.expirationMs) return true;
    return this.channel.expirationMs - Date.now() <= thresholdMs;
  }

  async renewWatchChannelIfNeeded() {
    if (!this.webhookToken) return null;
    if (this.isChannelExpiringSoon()) {
      return await this.registerWatchChannel();
    }
    return this.channel;
  }

  verifyWebhookHeaders(headers = {}) {
    const token = headers['x-goog-channel-token'] || headers['X-Goog-Channel-Token'] || '';
    const channelId = headers['x-goog-channel-id'] || headers['X-Goog-Channel-Id'] || '';
    const resourceState = headers['x-goog-resource-state'] || headers['X-Goog-Resource-State'] || '';

    if (!this.webhookToken || token !== this.webhookToken) {
      throw new ForbiddenError('Invalid Google Drive webhook channel token.');
    }
    if (this.channel?.id && channelId && channelId !== this.channel.id) {
      throw new ForbiddenError('Unknown Google Drive webhook channel ID.');
    }
    return { channelId, resourceState };
  }

  /**
   * Deterministic conflict detection between local/customer manifest and Drive manifest.
   * Preserves both versions if local unsynced edits collide with a newer external Drive change.
   */
  resolveConflict(localManifest, driveManifest) {
    if (!localManifest) return { action: 'accept_drive', manifest: driveManifest };
    if (!driveManifest) return { action: 'keep_local', manifest: localManifest };

    if (localManifest.contentHash && driveManifest.contentHash && localManifest.contentHash === driveManifest.contentHash) {
      return { action: 'noop_echo', manifest: driveManifest };
    }

    const localSeq = Number(localManifest.saveSequence || 0);
    const driveSeq = Number(driveManifest.saveSequence || 0);
    const localDirty = Boolean(localManifest.pendingCloudSync);

    if (!localDirty && driveSeq >= localSeq) {
      return { action: 'accept_drive', manifest: driveManifest };
    }
    if (localDirty && driveSeq > localSeq) {
      return {
        action: 'conflict_preserved',
        manifest: driveManifest,
        conflictCopy: {
          ...localManifest,
          conflictDetectedAt: new Date().toISOString(),
          conflictReason: 'External Google Drive update conflicted with unsynced local edits.'
        }
      };
    }
    return { action: 'keep_local', manifest: localManifest };
  }

  async pollChanges() {
    let cursor = await this.ensureStartPageToken();
    const collected = [];
    let nextToken = cursor;

    try {
      while (cursor) {
        const res = await this.driveService._driveJson(
          `${DRIVE_API}/changes?pageToken=${encodeURIComponent(cursor)}&includeRemoved=true&fields=nextPageToken,newStartPageToken,changes(fileId,removed,time,file(id,name,trashed,modifiedTime,parents,appProperties))`
        );
        const changes = Array.isArray(res?.changes) ? res.changes : [];
        for (const ch of changes) {
          const dedupeKey = `${ch.fileId}:${ch.time || ''}:${Boolean(ch.removed)}`;
          if (this.processedChangeKeys.has(dedupeKey)) continue;
          this.processedChangeKeys.add(dedupeKey);
          if (this.processedChangeKeys.size > 5000) {
            const first = this.processedChangeKeys.values().next().value;
            this.processedChangeKeys.delete(first);
          }

          const cid = ch.file?.appProperties?.customerId;
          const pid = ch.file?.appProperties?.projectId;
          if (cid && pid) {
            if (!this.pendingExternalUpdates.has(cid)) {
              this.pendingExternalUpdates.set(cid, new Map());
            }
            this.pendingExternalUpdates.get(cid).set(pid, {
              fileId: ch.fileId,
              name: ch.file?.name || null,
              removed: Boolean(ch.removed || ch.file?.trashed),
              modifiedTime: ch.file?.modifiedTime || ch.time || new Date().toISOString()
            });
          }
          collected.push(ch);
        }

        if (res?.nextPageToken) {
          cursor = res.nextPageToken;
        } else {
          nextToken = res?.newStartPageToken || cursor;
          cursor = null;
        }
      }

      // Persist nextPageToken ONLY after processing succeeds
      this.pageToken = nextToken;
      this.lastCheckedAt = new Date().toISOString();
      this.lastError = null;
      return { processedCount: collected.length, pageToken: this.pageToken, changes: collected };
    } catch (err) {
      this.lastError = err.message;
      throw err;
    }
  }

  getCustomerUpdates(customerId) {
    const map = this.pendingExternalUpdates.get(customerId);
    if (!map) return [];
    return Array.from(map.entries()).map(([projectId, info]) => ({ projectId, ...info }));
  }

  acknowledgeCustomerUpdate(customerId, projectId) {
    this.pendingExternalUpdates.get(customerId)?.delete(projectId);
  }

  getStatus() {
    return {
      pageToken: this.pageToken,
      lastCheckedAt: this.lastCheckedAt,
      lastError: this.lastError,
      webhookConfigured: Boolean(this.webhookToken),
      channel: this.channel ? { ...this.channel } : null
    };
  }
}

module.exports = { DriveChangesSync };
