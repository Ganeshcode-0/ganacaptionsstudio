-- Gana Captions Studio - Migration 007: Confirmed INR Plan Tiers & Workspace Rules
-- Reversible via 007_confirmed_plan_tiers.down.sql
-- Preserves existing ₹199 'creator' plan without migrating existing customers.
-- Adds 'starter' (₹249) and 'pro_plus' (₹549), updates 'pro_creator' (₹499) and 'studio' (₹1,499).

ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS subscription_plans_plan_code_check;
ALTER TABLE subscription_plans
  ADD CONSTRAINT subscription_plans_plan_code_check
  CHECK (plan_code IN ('free', 'creator', 'starter', 'pro', 'pro_creator', 'pro_plus', 'studio'));

ALTER TABLE subscription_plans
  ADD COLUMN IF NOT EXISTS free_trial_minutes INTEGER NOT NULL DEFAULT 2 CHECK (free_trial_minutes >= 0),
  ADD COLUMN IF NOT EXISTS max_file_upload_bytes BIGINT CHECK (max_file_upload_bytes IS NULL OR max_file_upload_bytes >= 0),
  ADD COLUMN IF NOT EXISTS rough_cut_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS premiere_pro_integration BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS claude_mcp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS chatgpt_mcp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS workspace_members_limit INTEGER NOT NULL DEFAULT 1 CHECK (workspace_members_limit >= 1),
  ADD COLUMN IF NOT EXISTS shared_minutes_per_workspace INTEGER CHECK (shared_minutes_per_workspace IS NULL OR shared_minutes_per_workspace >= 0),
  ADD COLUMN IF NOT EXISTS additional_usage_purchase_enabled BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO subscription_plans (
  plan_code, display_name, amount_paise, annual_amount_paise, currency,
  usd_checkout_enabled, ai_minutes_limit, free_trial_minutes, max_projects, retention_days,
  max_brand_kits, max_file_upload_bytes, export_tier, rough_cut_enabled,
  behind_person_masking, premiere_pro_integration, claude_mcp_enabled, chatgpt_mcp_enabled,
  workspace_members_limit, shared_minutes_per_workspace, additional_usage_purchase_enabled, processing_priority, is_active
) VALUES
  ('starter',     'Creator',     24900,  0,       'INR', FALSE, 30,  2, 25,  30, 5,  NULL,       'full_hd', FALSE, FALSE, FALSE, FALSE, FALSE, 1, NULL, FALSE, 20, TRUE),
  ('pro_creator', 'Agency',      49900,  499000,  'INR', FALSE, 60,  2, 100, 30, 20, 2147483648, 'premium', TRUE,  TRUE,  FALSE, FALSE, FALSE, 1, NULL, FALSE, 30, TRUE),
  ('pro_plus',    'Agency Plus', 54900,  0,       'INR', FALSE, 60,  2, 100, 30, 20, 2147483648, 'premium', TRUE,  TRUE,  TRUE,  TRUE,  TRUE,  1, NULL, FALSE, 35, TRUE),
  ('studio',      'Team',        149900, 1499000, 'INR', FALSE, 240, 2, 250, 90, 50, NULL,       'premium', TRUE,  TRUE,  TRUE,  TRUE,  TRUE,  4, 240,  TRUE,  40, TRUE)
ON CONFLICT (plan_code) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  amount_paise = EXCLUDED.amount_paise,
  annual_amount_paise = EXCLUDED.annual_amount_paise,
  ai_minutes_limit = EXCLUDED.ai_minutes_limit,
  free_trial_minutes = EXCLUDED.free_trial_minutes,
  max_file_upload_bytes = EXCLUDED.max_file_upload_bytes,
  rough_cut_enabled = EXCLUDED.rough_cut_enabled,
  behind_person_masking = EXCLUDED.behind_person_masking,
  premiere_pro_integration = EXCLUDED.premiere_pro_integration,
  claude_mcp_enabled = EXCLUDED.claude_mcp_enabled,
  chatgpt_mcp_enabled = EXCLUDED.chatgpt_mcp_enabled,
  workspace_members_limit = EXCLUDED.workspace_members_limit,
  shared_minutes_per_workspace = EXCLUDED.shared_minutes_per_workspace,
  additional_usage_purchase_enabled = EXCLUDED.additional_usage_purchase_enabled,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();
