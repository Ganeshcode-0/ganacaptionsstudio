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

async function main() {
  const cfg = loadAndValidateEnv(process.env);
  const vault = new OwnerTokenVault({
    storePath: cfg.ownerDrive.tokenStorePath,
    encryptionKey: cfg.ownerDrive.tokenEncryptionKey
  });
  const ownerOAuth = new OwnerDriveOAuth({ ...cfg.ownerDrive, vault });
  const driveService = new CentralDriveService({ ownerOAuth });
  const retention = new DriveRetentionService({ driveService, schedulerConfigured: true });
  const dryRun = process.argv.includes('--dry-run');
  const result = await retention.runCleanup({ dryRun });
  console.log(JSON.stringify(result, null, 2));
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[RETENTION ERROR]', err.message);
    process.exit(1);
  });
}

module.exports = { main };
