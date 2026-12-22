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
      lastCleanupRunAt: null,
      appUsedBytes: 0,
      customerUsedBytes: {},
      reservations: {},
      uploadSessions: {},
      deletionLedger: {}
    };
    this.loaded = false;
    this._lockChain = Promise.resolve();
  }

  _withLock(fn) {
    const next = this._lockChain.then(fn, fn);
    this._lockChain = next.catch(() => {});
    return next;
  }

  async load(forceReload = false) {
    if (this.loaded && !forceReload) return this.state;
    if (this.db && typeof this.db.query === 'function') {
      const res = await this.db.query(`SELECT value_json FROM platform_settings WHERE key = 'central_drive_state'`);
      if (res.rows?.[0]?.value_json && typeof res.rows[0].value_json === 'object') {
        this.state = { ...this.state, ...res.rows[0].value_json };
        this.loaded = true;
        return this.state;
      }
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
    // Route every state write through the same transactional mutation path.
    // A read/merge/write outside the DB row lock can overwrite concurrent
    // upload reservations, session checkpoints, or retention changes.
    return this.mutate(async (current) => ({ ...current, ...patch }));
  }

  async mutate(mutatorFn) {
    return this._withLock(async () => {
      if (this.db && typeof this.db.connect === 'function') {
        const client = await this.db.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            `INSERT INTO platform_settings (key, value_json, description, updated_at)
             VALUES ('central_drive_state', $1::jsonb, 'Persisted Drive Changes API cursors, retention policy, quotas, and upload sessions', NOW())
             ON CONFLICT (key) DO NOTHING`,
            [JSON.stringify(this.state)]
          );
          const locked = await client.query(
            `SELECT value_json FROM platform_settings WHERE key = 'central_drive_state' FOR UPDATE`
          );
          if (locked.rows?.[0]?.value_json && typeof locked.rows[0].value_json === 'object') {
            this.state = { ...this.state, ...locked.rows[0].value_json };
          }
          this.loaded = true;
          const nextState = await mutatorFn({ ...this.state });
          if (nextState && typeof nextState === 'object') {
            this.state = nextState;
          }
          await client.query(
            `UPDATE platform_settings SET value_json = $1::jsonb, updated_at = NOW() WHERE key = 'central_drive_state'`,
            [JSON.stringify(this.state)]
          );
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
        if (this.storePath) await this._writeAtomicFile();
        return this.state;
      }

      await this.load();
      const nextState = await mutatorFn({ ...this.state });
      if (nextState && typeof nextState === 'object') {
        this.state = nextState;
      }
      await this._persistCurrentState();
      return this.state;
    });
  }

  async _persistCurrentState() {
    if (this.db && typeof this.db.query === 'function') {
      await this.db.query(
        `INSERT INTO platform_settings (key, value_json, description, updated_at)
         VALUES ('central_drive_state', $1::jsonb, 'Persisted Drive Changes API cursors, retention policy, quotas, and upload sessions', NOW())
         ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
        [JSON.stringify(this.state)]
      );
    }
    if (this.storePath) {
      await this._writeAtomicFile();
    }
  }

  async _writeAtomicFile() {
    const dir = path.dirname(this.storePath);
    await fsp.mkdir(dir, { recursive: true });
    const tmp = `${this.storePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
    await fsp.writeFile(tmp, JSON.stringify(this.state, null, 2), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    try { await fsp.chmod(tmp, 0o600); } catch (_) {}
    await fsp.rename(tmp, this.storePath);
  }

  getSnapshot() {
    return this.state;
  }
}

module.exports = { DriveStateStore };
