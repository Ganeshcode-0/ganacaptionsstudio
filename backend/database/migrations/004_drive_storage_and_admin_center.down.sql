-- Rollback for 004_drive_storage_and_admin_center.sql

DROP POLICY IF EXISTS admin_only_integrations ON admin_integrations;
DROP POLICY IF EXISTS admin_only_knowledge_docs ON admin_knowledge_docs;
DROP POLICY IF EXISTS admin_only_platform_settings ON platform_settings;

DROP TRIGGER IF EXISTS trg_admin_integrations_updated ON admin_integrations;
DROP TRIGGER IF EXISTS trg_admin_knowledge_updated ON admin_knowledge_docs;
DROP TRIGGER IF EXISTS trg_platform_settings_updated ON platform_settings;

DROP TABLE IF EXISTS admin_integrations;
DROP TABLE IF EXISTS admin_knowledge_docs;
DROP TABLE IF EXISTS platform_settings;

ALTER TABLE monthly_usage_counters DROP COLUMN IF EXISTS rough_cut_minutes_used;

ALTER TABLE usage_ledger DROP CONSTRAINT IF EXISTS usage_ledger_metric_type_check;
ALTER TABLE usage_ledger
  ADD CONSTRAINT usage_ledger_metric_type_check
  CHECK (metric_type IN ('ai_minutes', 'exports', 'storage_bytes'));

DROP INDEX IF EXISTS idx_media_assets_drive_file;
ALTER TABLE media_assets DROP COLUMN IF EXISTS drive_file_id;
ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS media_assets_storage_provider_check;
ALTER TABLE media_assets
  ADD CONSTRAINT media_assets_storage_provider_check
  CHECK (storage_provider IN ('local', 'supabase', 'r2'));

DROP INDEX IF EXISTS idx_projects_user_active;
DROP INDEX IF EXISTS idx_projects_drive_folder;
ALTER TABLE projects
  DROP COLUMN IF EXISTS archived_at,
  DROP COLUMN IF EXISTS last_synced_at,
  DROP COLUMN IF EXISTS sync_status,
  DROP COLUMN IF EXISTS manifest_drive_id,
  DROP COLUMN IF EXISTS source_video_drive_id,
  DROP COLUMN IF EXISTS drive_folder_id;
