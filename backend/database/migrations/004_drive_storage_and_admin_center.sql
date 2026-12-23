-- Gana Captions Studio - Stage 1 Migration: Google Drive Primary Storage & Admin Control Center
-- Reversible via 004_drive_storage_and_admin_center.down.sql
-- No secrets are stored in this migration. Preserves active transcription provider as 'groq'.

-- 1. Google Drive primary storage reference columns on projects
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS drive_folder_id TEXT,
  ADD COLUMN IF NOT EXISTS source_video_drive_id TEXT,
  ADD COLUMN IF NOT EXISTS manifest_drive_id TEXT,
  ADD COLUMN IF NOT EXISTS sync_status TEXT NOT NULL DEFAULT 'local'
    CHECK (sync_status IN ('local', 'uploading', 'saving', 'synced', 'failed')),
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_projects_drive_folder ON projects(drive_folder_id) WHERE drive_folder_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_projects_user_active ON projects(user_id, updated_at DESC) WHERE archived_at IS NULL;

-- 2. Google Drive storage reference on media_assets
ALTER TABLE media_assets
  ADD COLUMN IF NOT EXISTS drive_file_id TEXT;

ALTER TABLE media_assets DROP CONSTRAINT IF EXISTS media_assets_storage_provider_check;
ALTER TABLE media_assets
  ADD CONSTRAINT media_assets_storage_provider_check
  CHECK (storage_provider IN ('local', 'supabase', 'r2', 'gdrive'));

CREATE INDEX IF NOT EXISTS idx_media_assets_drive_file ON media_assets(drive_file_id) WHERE drive_file_id IS NOT NULL;

-- 3. Track AI Rough Cut minutes separately alongside caption transcription minutes
ALTER TABLE usage_ledger DROP CONSTRAINT IF EXISTS usage_ledger_metric_type_check;
ALTER TABLE usage_ledger
  ADD CONSTRAINT usage_ledger_metric_type_check
  CHECK (metric_type IN ('ai_minutes', 'rough_cut_minutes', 'exports', 'storage_bytes'));

ALTER TABLE monthly_usage_counters
  ADD COLUMN IF NOT EXISTS rough_cut_minutes_used INTEGER NOT NULL DEFAULT 0
    CHECK (rough_cut_minutes_used >= 0);

-- 4. Platform Settings (non-secret runtime configuration & provider preferences)
CREATE TABLE IF NOT EXISTS platform_settings (
  key TEXT PRIMARY KEY,
  value_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  description TEXT NOT NULL DEFAULT '',
  updated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Preserve 'groq' as the active transcription provider without routing changes
INSERT INTO platform_settings (key, value_json, description)
VALUES
  ('active_transcription_provider', '"groq"'::jsonb, 'Active default transcription provider (preserved without routing changes)'),
  ('transcription_fallback_enabled', 'false'::jsonb, 'Whether automatic fallback between configured providers is enabled'),
  ('gdrive_primary_storage_enabled', 'true'::jsonb, 'Use central owner-managed Google Drive with per-customer project folders as primary cloud media storage')
ON CONFLICT (key) DO NOTHING;

-- 5. Architecture Knowledge Base (editable owner/admin documentation)
CREATE TABLE IF NOT EXISTS admin_knowledge_docs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'architecture',
  content_md TEXT NOT NULL DEFAULT '',
  tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_knowledge_category ON admin_knowledge_docs(category, updated_at DESC);

-- 6. Integrations & External Tools Directory (env var NAMES only — never secret values)
CREATE TABLE IF NOT EXISTS admin_integrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_key TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'infrastructure',
  purpose TEXT NOT NULL DEFAULT '',
  env_var_names_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  docs_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'configured'
    CHECK (status IN ('active', 'configured', 'planned', 'disabled')),
  notes TEXT NOT NULL DEFAULT '',
  updated_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO admin_integrations (service_key, display_name, category, purpose, env_var_names_json, docs_url, status, notes)
VALUES
  ('groq', 'Groq Whisper Large-v3', 'transcription', 'Primary active speech-to-text provider with 24 MB WAV overlap chunking', '["GROQ_API_KEY"]'::jsonb, 'https://console.groq.com/docs', 'active', 'Preserved as active default provider'),
  ('deepgram', 'Deepgram Nova-3', 'transcription', 'Configured alternative multilingual speech-to-text provider', '["DEEPGRAM_API_KEY"]'::jsonb, 'https://developers.deepgram.com/docs', 'configured', 'Available in backend adapter; routing preserved'),
  ('sarvam', 'Sarvam Saaras v4', 'transcription', 'Configured Indic speech-to-text & transliteration provider', '["SARVAM_API_KEY"]'::jsonb, 'https://docs.sarvam.ai/api/getting-started/welcome', 'configured', 'Available in backend adapter; routing preserved'),
  ('supabase', 'Supabase Auth & PostgreSQL', 'database', 'User authentication (Google OAuth), relational indexes, RLS, usage ledger, and admin data', '["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_JWKS_URL"]'::jsonb, 'https://supabase.com/docs', 'active', 'Primary identity and metadata database'),
  ('google_drive', 'Central Owner Google Drive (drive.file)', 'storage', 'Central owner-managed 5 TB Google Drive storage for customer projects, manifests, captions, templates, and exports', '["GOOGLE_DRIVE_CLIENT_ID", "GOOGLE_DRIVE_CLIENT_SECRET", "GOOGLE_DRIVE_REDIRECT_URI", "GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY", "OWNER_ADMIN_EMAIL"]'::jsonb, 'https://developers.google.com/drive/api/guides/about-sdk', 'active', 'Single owner OAuth drive.file scope with resumable uploads and customer folder isolation'),
  ('cloudflare_pages', 'Cloudflare Pages', 'hosting', 'Frontend static hosting for ganacaptionsstudio.pages.dev', '[]'::jsonb, 'https://developers.cloudflare.com/pages/', 'active', 'Serves frontend separately from Render backend'),
  ('render', 'Render Backend API', 'hosting', 'Node.js API server hosting for ganacaptionsstudio.onrender.com', '["ALLOWED_FRONTEND_ORIGINS", "OWNER_ADMIN_EMAIL"]'::jsonb, 'https://docs.render.com/', 'active', 'Backend API & transcription pipeline'),
  ('razorpay', 'Razorpay Billing', 'payments', 'Subscription orders, webhooks, and refund reconciliation (INR)', '["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"]'::jsonb, 'https://razorpay.com/docs/api/', 'planned', 'Schema ready; live billing activation pending')
ON CONFLICT (service_key) DO NOTHING;

-- 7. Updated-at triggers
DROP TRIGGER IF EXISTS trg_platform_settings_updated ON platform_settings;
CREATE TRIGGER trg_platform_settings_updated
  BEFORE UPDATE ON platform_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_admin_knowledge_updated ON admin_knowledge_docs;
CREATE TRIGGER trg_admin_knowledge_updated
  BEFORE UPDATE ON admin_knowledge_docs FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_admin_integrations_updated ON admin_integrations;
CREATE TRIGGER trg_admin_integrations_updated
  BEFORE UPDATE ON admin_integrations FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 8. Row Level Security (strictly admin-only for admin tables)
ALTER TABLE platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_knowledge_docs ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_integrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admin_only_platform_settings ON platform_settings;
CREATE POLICY admin_only_platform_settings ON platform_settings
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'));

DROP POLICY IF EXISTS admin_only_knowledge_docs ON admin_knowledge_docs;
CREATE POLICY admin_only_knowledge_docs ON admin_knowledge_docs
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'));

DROP POLICY IF EXISTS admin_only_integrations ON admin_integrations;
CREATE POLICY admin_only_integrations ON admin_integrations
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'));
