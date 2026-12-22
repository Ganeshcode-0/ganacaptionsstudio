/**
 * Durable State Store for Central Google Drive Sync & Retention Policy.
 * Persists:
 *   - changesPageToken
 *   - watchChannel ({ id, resourceId, expirationMs })
 *   - pendingExternalUpdates ({ [customerId]: { [projectId]: update } })
 *   - retentionPolicy & retentionHistory & lastCleanupRunAt
 *
 * Backs onto an atomic JSON file (when storePath is configured) and/or
 * PostgreSQL `platform_settings` (`central_drive_state`) when `db` is configured.
 */

'use strict';

const crypto = require('crypto');
const fsp = require('fs/promises');
const path = require('path');

class DriveStateStore {
  constructor(options = {}) {
    this.storePath = options.storePath ? path.resolve(options.storePath) : '';
    this.db = options.db || null;
    this.state = {
      changesPageToken: null,
      watchChannel: null,
      pendingExternalUpdates: {},
      retentionPolicy: null,
      retentionHistory: [],
      lastCleanupRunAt: null
    };
    this.loaded = false;
  }

  async load() {
    if (this.loaded) return this.state;
    if (this.db && typeof this.db.query === 'function') {
      try {
        const res = await this.db.query(`SELECT value_json FROM platform_settings WHERE key = 'central_drive_state'`);
        if (res.rows?.[0]?.value_json && typeof res.rows[0].value_json === 'object') {
          this.state = { ...this.state, ...res.rows[0].value_json };
          this.loaded = true;
          return this.state;
        }
      } catch (_) {}
    }
    if (this.storePath) {
      try {
        const raw = await fsp.readFile(this.storePath, 'utf8');
        if (raw) this.state = { ...this.state, ...JSON.parse(raw) };
      } catch (err) {
        if (!err || err.code !== 'ENOENT') throw err;
      }
    }
    this.loaded = true;
    return this.state;
  }

  async save(patch = {}) {
    await this.load();
    this.state = { ...this.state, ...patch };

    if (this.db && typeof this.db.query === 'function') {
      await this.db.query(
        `INSERT INTO platform_settings (key, value_json, description, updated_at)
         VALUES ('central_drive_state', $1::jsonb, 'Persisted Drive Changes API cursors, retention policy, and cleanup history', NOW())
         ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
        [JSON.stringify(this.state)]
      ).catch(() => {});
    }

    if (this.storePath) {
      const dir = path.dirname(this.storePath);
      await fsp.mkdir(dir, { recursive: true });
      const tmp = `${this.storePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
      await fsp.writeFile(tmp, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
      try { await fsp.chmod(tmp, 0o600); } catch (_) {}
      await fsp.rename(tmp, this.storePath);
    }
    return this.state;
  }

  getSnapshot() {
    return this.state;
  }
}

module.exports = { DriveStateStore };
