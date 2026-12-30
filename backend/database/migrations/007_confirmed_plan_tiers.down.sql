-- Rollback Migration 007: Confirmed INR Plan Tiers & Workspace Rules

DELETE FROM subscription_plans WHERE plan_code IN ('starter', 'pro_plus');

ALTER TABLE subscription_plans
  DROP COLUMN IF EXISTS additional_usage_purchase_enabled,
  DROP COLUMN IF EXISTS shared_minutes_per_workspace,
  DROP COLUMN IF EXISTS workspace_members_limit,
  DROP COLUMN IF EXISTS chatgpt_mcp_enabled,
  DROP COLUMN IF EXISTS claude_mcp_enabled,
  DROP COLUMN IF EXISTS premiere_pro_integration,
  DROP COLUMN IF EXISTS rough_cut_enabled,
  DROP COLUMN IF EXISTS max_file_upload_bytes,
  DROP COLUMN IF EXISTS free_trial_minutes;

ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS subscription_plans_plan_code_check;
ALTER TABLE subscription_plans
  ADD CONSTRAINT subscription_plans_plan_code_check
  CHECK (plan_code IN ('free', 'creator', 'pro', 'pro_creator', 'studio'));
