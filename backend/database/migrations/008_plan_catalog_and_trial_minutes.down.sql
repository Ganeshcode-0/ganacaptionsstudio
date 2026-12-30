-- Rollback for 008_plan_catalog_and_trial_minutes.sql.
-- Refuse destructive plan rollback if any subscription or payment references a new tier.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.customer_subscriptions cs
    JOIN public.subscription_plans sp ON sp.id = cs.plan_id
    WHERE sp.plan_code IN ('starter', 'pro_creator', 'pro_plus', 'studio')
  ) OR EXISTS (
    SELECT 1 FROM public.payment_orders po
    JOIN public.subscription_plans sp ON sp.id = po.plan_id
    WHERE sp.plan_code IN ('starter', 'pro_creator', 'pro_plus', 'studio')
  ) THEN
    RAISE EXCEPTION 'Cannot roll back migration 008: a subscription or payment references a new plan tier.';
  END IF;
END;
$$;

DROP FUNCTION IF EXISTS public.release_transcription_trial_minutes(UUID);
DROP FUNCTION IF EXISTS public.commit_transcription_trial_minutes(UUID);
DROP FUNCTION IF EXISTS public.reserve_transcription_trial_minutes(UUID, UUID, INTEGER, INTEGER);
DROP TABLE IF EXISTS public.transcription_trial_ledger;
DROP TABLE IF EXISTS public.transcription_trial_usage;

DELETE FROM public.subscription_plans WHERE plan_code IN ('starter', 'pro_creator', 'pro_plus', 'studio');
UPDATE public.subscription_plans
SET plan_code = plan_code,
    updated_at = NOW()
WHERE plan_code IN ('free', 'creator', 'pro');

ALTER TABLE public.subscription_plans
  DROP CONSTRAINT IF EXISTS subscription_plans_plan_code_check;
ALTER TABLE public.subscription_plans
  ADD CONSTRAINT subscription_plans_plan_code_check
  CHECK (plan_code IN ('free', 'creator', 'pro'));

ALTER TABLE public.subscription_plans
  DROP COLUMN IF EXISTS annual_amount_paise,
  DROP COLUMN IF EXISTS amount_usd_cents,
  DROP COLUMN IF EXISTS annual_amount_usd_cents,
  DROP COLUMN IF EXISTS usd_checkout_enabled,
  DROP COLUMN IF EXISTS behind_person_masking,
  DROP COLUMN IF EXISTS free_trial_minutes,
  DROP COLUMN IF EXISTS first_two_minutes_free,
  DROP COLUMN IF EXISTS max_storage_bytes,
  DROP COLUMN IF EXISTS max_file_upload_bytes,
  DROP COLUMN IF EXISTS max_exports_per_month,
  DROP COLUMN IF EXISTS templates_tier,
  DROP COLUMN IF EXISTS word_masking_enabled,
  DROP COLUMN IF EXISTS rough_cut_enabled,
  DROP COLUMN IF EXISTS premiere_pro_integration,
  DROP COLUMN IF EXISTS claude_mcp_enabled,
  DROP COLUMN IF EXISTS chatgpt_mcp_enabled,
  DROP COLUMN IF EXISTS workspace_members_limit,
  DROP COLUMN IF EXISTS shared_minutes_per_workspace,
  DROP COLUMN IF EXISTS additional_usage_purchase_enabled,
  DROP COLUMN IF EXISTS team_storage_upload_status;
