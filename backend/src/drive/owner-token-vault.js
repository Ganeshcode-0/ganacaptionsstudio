/**
 * Encrypted Durable Token Vault for Central Owner Google Drive OAuth.
 * Uses AES-256-GCM authenticated encryption. Never logs or returns raw tokens.
 *
 * Durability honesty:
 * - On Render Free plan, container filesystem is ephemeral unless a persistent
 *   disk is mounted and GOOGLE_DRIVE_TOKEN_STORE_PATH points to it.
 * - Reports `durablePersistenceConfigured` truthfully based on configuration.
 */

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

function deriveAes256Key(rawKey) {
  if (!rawKey || typeof rawKey !== 'string' || !rawKey.trim()) {
    return null;
  }
  const trimmed = rawKey.trim();
  if (/^[0-9a-f]{64}$/i.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  return crypto.createHash('sha256').update(trimmed, 'utf8').digest();
}

function encryptJson(payload, keyBuffer) {
  if (!keyBuffer || keyBuffer.length !== 32) {
    throw new Error('GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY is required for encrypted token storage.');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuffer, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptJson(envelope, keyBuffer) {
  if (!keyBuffer || keyBuffer.length !== 32) {
    throw new Error('GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY is required to decrypt stored tokens.');
  }
  if (typeof envelope !== 'string' || !envelope.startsWith('v1:')) {
    throw new Error('Unsupported encrypted token format.');
  }
  const parts = envelope.split(':');
  if (parts.length !== 4) {
    throw new Error('Malformed encrypted token payload.');
  }
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuffer, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

class OwnerTokenVault {
  constructor(options = {}) {
    this.storePath = options.storePath ? path.resolve(options.storePath) : '';
    this.rawStorePath = String(options.storePath || '').replace(/\\/g, '/');
    this.db = options.db || null;
    this.keyBuffer = deriveAes256Key(options.encryptionKey || '');
    this.memoryCiphertext = null;
    this.durableDiskConfirmed = Boolean(options.durableDiskConfirmed && this.storePath && !this._isEphemeralPath(this.rawStorePath));
  }

  _isEphemeralPath(rawPath) {
    if (!rawPath) return true;
    const norm = String(rawPath).replace(/\\/g, '/').toLowerCase();
    return norm === '/tmp' || norm.startsWith('/tmp/');
  }

  hasEncryptionKey() {
    return Boolean(this.keyBuffer);
  }

  getDurabilityReport() {
    const dbBacked = Boolean(
      this.db &&
      typeof this.db.query === 'function' &&
      this.db.isConfigured !== false
    );
    const diskDurable = Boolean(this.storePath && this.durableDiskConfirmed && !this._isEphemeralPath(this.rawStorePath));
    const durablePersistenceAvailable = Boolean(this.keyBuffer && (dbBacked || diskDurable));
    let mode = 'in_memory_only_ephemeral';
    if (this.keyBuffer) {
      if (dbBacked) mode = 'encrypted_postgresql_vault';
      else if (diskDurable) mode = 'encrypted_persistent_disk';
      else if (this.storePath) mode = 'encrypted_file_unverified_ephemeral';
    }
    return {
      encryptionKeyConfigured: this.hasEncryptionKey(),
      storePathConfigured: Boolean(this.storePath),
      databaseBacked: dbBacked,
      durablePersistenceAvailable,
      mode
    };
  }

  async saveTokens(tokenData) {
    const clean = {
      refreshToken: String(tokenData.refreshToken || ''),
      accessToken: String(tokenData.accessToken || ''),
      expiresAt: Number(tokenData.expiresAt || 0),
      ownerEmail: String(tokenData.ownerEmail || '').toLowerCase(),
      scope: String(tokenData.scope || ''),
      updatedAt: new Date().toISOString()
    };
    const envelope = encryptJson(clean, this.keyBuffer);
    const dbBacked = Boolean(
      this.db &&
      typeof this.db.query === 'function' &&
      this.db.isConfigured !== false
    );

    if (dbBacked) {
      // PostgreSQL is the authoritative store when configured. Do not create a
      // second durable copy on disk that could survive a later database revoke.
      await this.db.query(
        `INSERT INTO platform_settings (key, value_json, description, updated_at)
         VALUES ('owner_drive_token_vault_v1', $1::jsonb, 'AES-256-GCM encrypted owner Google Drive OAuth token envelope', NOW())
         ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = NOW()`,
        [JSON.stringify({ envelope, updatedAt: clean.updatedAt })]
      );
      this.memoryCiphertext = envelope;
    } else {
      this.memoryCiphertext = envelope;
      if (this.storePath) {
        const dir = path.dirname(this.storePath);
        await fsp.mkdir(dir, { recursive: true });
        const tmp = `${this.storePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
        await fsp.writeFile(tmp, envelope, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
        try { await fsp.chmod(tmp, 0o600); } catch (_) {}
        await fsp.rename(tmp, this.storePath);
      }
    }
    return { saved: true, updatedAt: clean.updatedAt, durability: this.getDurabilityReport() };
  }

  async loadTokens() {
    if (!this.keyBuffer) return null;
    const dbBacked = Boolean(
      this.db &&
      typeof this.db.query === 'function' &&
      this.db.isConfigured !== false
    );
    let envelope = null;

    if (dbBacked) {
      // Never fall back to memory or disk when PostgreSQL is authoritative.
      // A deleted DB record must remain disconnected even if an old file copy
      // could not be removed during a previous deployment.
      const res = await this.db.query(
        `SELECT value_json FROM platform_settings WHERE key = 'owner_drive_token_vault_v1'`
      );
      envelope = res.rows?.[0]?.value_json?.envelope
        ? String(res.rows[0].value_json.envelope).trim()
        : null;
      this.memoryCiphertext = envelope;
    } else {
      envelope = this.memoryCiphertext;
      if (!envelope && this.storePath) {
        try {
          envelope = (await fsp.readFile(this.storePath, 'utf8')).trim();
          this.memoryCiphertext = envelope;
        } catch (err) {
          if (err && err.code === 'ENOENT') return null;
          throw err;
        }
      }
    }

    if (!envelope) return null;
    return decryptJson(envelope, this.keyBuffer);
  }

  async clearTokens() {
    const dbBacked = Boolean(
      this.db &&
      typeof this.db.query === 'function' &&
      this.db.isConfigured !== false
    );
    // Delete the authoritative DB row before clearing memory. If file cleanup
    // fails, loadTokens() still never reads that stale file while DB-backed.
    if (dbBacked) {
      await this.db.query(
        `DELETE FROM platform_settings WHERE key = $1`,
        ['owner_drive_token_vault_v1']
      );
    }
    this.memoryCiphertext = null;

    if (this.storePath) {
      try {
        await fsp.unlink(this.storePath);
      } catch (err) {
        if (!err || err.code !== 'ENOENT') {
          if (!dbBacked) throw err;
          // The DB tombstone is authoritative; report the stale disk cleanup
          // failure without allowing the file to re-enable Drive access.
          return { cleared: true, staleFileCleanupFailed: true };
        }
      }
    }
    return { cleared: true };
  }
}

module.exports = {
  OwnerTokenVault,
  deriveAes256Key,
  encryptJson,
  decryptJson
};
