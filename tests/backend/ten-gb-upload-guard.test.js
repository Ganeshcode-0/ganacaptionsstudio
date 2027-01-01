'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DriveRetentionService } = require('../../backend/src/drive/retention-cleanup');
const { createPlanCatalog } = require('../../backend/src/billing/plans');
const { QuotaExceededError } = require('../../backend/src/errors/app-errors');

const TEN_GB = 10 * 1024 * 1024 * 1024;

test('10 GB upload is rejected cleanly by both 8 GB app storage cap and per-plan limits', async () => {
  const planCatalog = createPlanCatalog();
  const retention = new DriveRetentionService({ planCatalog });

  await assert.rejects(
    () => retention.reserveUploadStorage({
      reservationId: 'res_10gb_free',
      customerId: 'user_free',
      planCode: 'free',
      bytes: TEN_GB
    }),
    (err) => err instanceof QuotaExceededError
  );

  await assert.rejects(
    () => retention.reserveUploadStorage({
      reservationId: 'res_10gb_agency',
      customerId: 'user_agency',
      planCode: 'pro_creator',
      bytes: TEN_GB
    }),
    (err) => err instanceof QuotaExceededError
  );
});
