-- Rollback for 005_atomic_usage_and_admin_rpcs.sql

DROP FUNCTION IF EXISTS public.refund_usage_quota(UUID, TEXT);
DROP FUNCTION IF EXISTS public.consume_usage_quota(UUID, UUID, TEXT, BIGINT, DATE, BIGINT, BOOLEAN, TEXT, TEXT, NUMERIC, NUMERIC);

DROP INDEX IF EXISTS idx_audit_logs_created_at;
DROP INDEX IF EXISTS idx_usage_ledger_metric;
DROP INDEX IF EXISTS idx_customer_subs_status;
DROP INDEX IF EXISTS idx_profiles_created_at;

ALTER TABLE usage_ledger
  DROP COLUMN IF EXISTS processing_duration_sec,
  DROP COLUMN IF EXISTS video_duration_sec,
  DROP COLUMN IF EXISTS job_status,
  DROP COLUMN IF EXISTS model,
  DROP COLUMN IF EXISTS provider;
