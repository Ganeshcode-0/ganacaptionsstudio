/**
 * Standalone CLI runner for Gana Captions Studio Central Drive Retention Cleanup.
 * Can be triggered by an external cron scheduler (e.g., GitHub Actions / Render Cron Job)
 * when running on Render Free tier where in-process timers sleep.
 */

'use strict';

const { loadAndValidateEnv } = require('../config/env');
const { OwnerTokenVault } = require('./owner-token-vault');
const { OwnerDriveOAuth } = require('./owner-oauth');
const { CentralDriveService } = require('./central-drive-service');
const { DriveRetentionService } = require('./retention-cleanup');
const { DriveStateStore } = require('./drive-state-store');
const { createPgPool } = require('../database/pg-pool');

async function main() {
  const cfg = loadAndValidateEnv(process.env);
  if (!cfg.databaseUrl) {
    throw new Error('DATABASE_URL is required: retention must use the same durable PostgreSQL token vault and state store as the web service.');
  }

  const db = createPgPool({
    connectionString: cfg.databaseUrl,
    ssl: true,
    sslRejectUnauthorized: cfg.nodeEnv === 'production'
  });

  try {
    const vault = new OwnerTokenVault({
      storePath: cfg.ownerDrive.tokenStorePath,
      db,
      encryptionKey: cfg.ownerDrive.tokenEncryptionKey,
      durableDiskConfirmed: Boolean(process.env.RENDER_PERSISTENT_DISK === 'true')
    });
    const stateStore = new DriveStateStore({
      storePath: cfg.ownerDrive.tokenStorePath ? `${cfg.ownerDrive.tokenStorePath}.state.json` : '',
      db
    });
    const ownerOAuth = new OwnerDriveOAuth({ ...cfg.ownerDrive, vault });
    const driveService = new CentralDriveService({ ownerOAuth, stateStore });
    const retention = new DriveRetentionService({
      driveService,
      stateStore,
      schedulerConfigured: true
    });

    // Hydrate owner-configured retention settings and quota state before cleanup.
    await retention.getPolicy();
    await retention.reconcileWithDriveInventory();

    const dryRun = process.argv.includes('--dry-run');
    const result = await retention.runCleanup({ dryRun });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await db.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[RETENTION ERROR]', err.message);
    process.exit(1);
  });
}

module.exports = { main };
