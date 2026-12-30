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
SET display_name = CASE plan_code WHEN 'free' THEN 'Free' WHEN 'creator' THEN 'Creator' WHEN 'pro' THEN 'Pro' ELSE display_name END,
    amount_paise = CASE plan_code WHEN 'free' THEN 0 ELSE 0 END,
    ai_minutes_limit = CASE plan_code WHEN 'free' THEN 30 WHEN 'creator' THEN 300 WHEN 'pro' THEN 1000 ELSE ai_minutes_limit END,
    max_projects = CASE plan_code WHEN 'free' THEN 3 WHEN 'creator' THEN 25 WHEN 'pro' THEN 100 ELSE max_projects END,
    retention_days = CASE plan_code WHEN 'free' THEN 7 ELSE 30 END,
    max_brand_kits = CASE plan_code WHEN 'free' THEN 1 WHEN 'creator' THEN 5 WHEN 'pro' THEN 20 ELSE max_brand_kits END,
    export_tier = CASE plan_code WHEN 'free' THEN 'limited' WHEN 'creator' THEN 'full_hd' ELSE 'premium' END,
    processing_priority = CASE plan_code WHEN 'free' THEN 10 WHEN 'creator' THEN 20 ELSE 30 END,
    is_active = CASE plan_code WHEN 'free' THEN TRUE ELSE FALSE END,
    updated_at = NOW()
WHERE plan_code IN ('free', 'creator', 'pro');

CREATE OR REPLACE FUNCTION public.consume_usage_quota(
  p_user_id UUID,
  p_job_id UUID,
  p_metric_type TEXT,
  p_units BIGINT,
  p_period_start DATE,
  p_limit BIGINT,
  p_is_owner_admin BOOLEAN DEFAULT FALSE,
  p_provider TEXT DEFAULT NULL,
  p_model TEXT DEFAULT NULL,
  p_video_duration_sec NUMERIC DEFAULT NULL,
  p_processing_duration_sec NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_idem_key TEXT;
  v_existing usage_ledger%ROWTYPE;
  v_counter monthly_usage_counters%ROWTYPE;
  v_period_end DATE;
  v_current BIGINT := 0;
BEGIN
  IF p_user_id IS NULL OR p_job_id IS NULL OR p_units IS NULL OR p_units <= 0 THEN
    RAISE EXCEPTION 'INVALID_USAGE_REQUEST';
  END IF;

  IF p_is_owner_admin THEN
    RETURN jsonb_build_object('deduplicated', FALSE, 'deducted', FALSE, 'ownerBypass', TRUE);
  END IF;

  v_idem_key := p_job_id::TEXT || ':' || p_metric_type;
  SELECT * INTO v_existing FROM usage_ledger WHERE idempotency_key = v_idem_key;
  IF FOUND THEN
    RETURN jsonb_build_object('deduplicated', TRUE, 'deducted', FALSE, 'entryId', v_existing.id);
  END IF;

  v_period_end := (date_trunc('month', p_period_start)::DATE + INTERVAL '1 month - 1 day')::DATE;
  INSERT INTO monthly_usage_counters (user_id, period_start, period_end)
  VALUES (p_user_id, p_period_start, v_period_end)
  ON CONFLICT (user_id, period_start) DO NOTHING;

  SELECT * INTO v_counter
  FROM monthly_usage_counters
  WHERE user_id = p_user_id AND period_start = p_period_start
  FOR UPDATE;

  IF p_metric_type = 'ai_minutes' THEN
    v_current := v_counter.ai_minutes_used;
    IF p_limit IS NOT NULL AND v_current + p_units > p_limit THEN
      RETURN jsonb_build_object('exceeded', TRUE, 'used', v_current, 'limit', p_limit, 'requested', p_units);
    END IF;
    UPDATE monthly_usage_counters SET ai_minutes_used = ai_minutes_used + p_units::INTEGER, updated_at = NOW()
    WHERE id = v_counter.id;
  ELSIF p_metric_type = 'rough_cut_minutes' THEN
    v_current := v_counter.rough_cut_minutes_used;
    IF p_limit IS NOT NULL AND v_current + p_units > p_limit THEN
      RETURN jsonb_build_object('exceeded', TRUE, 'used', v_current, 'limit', p_limit, 'requested', p_units);
    END IF;
    UPDATE monthly_usage_counters SET rough_cut_minutes_used = rough_cut_minutes_used + p_units::INTEGER, updated_at = NOW()
    WHERE id = v_counter.id;
  ELSIF p_metric_type = 'exports' THEN
    v_current := v_counter.exports_count;
    IF p_limit IS NOT NULL AND v_current + p_units > p_limit THEN
      RETURN jsonb_build_object('exceeded', TRUE, 'used', v_current, 'limit', p_limit, 'requested', p_units);
    END IF;
    UPDATE monthly_usage_counters SET exports_count = exports_count + p_units::INTEGER, updated_at = NOW()
    WHERE id = v_counter.id;
  ELSIF p_metric_type = 'storage_bytes' THEN
    v_current := v_counter.storage_bytes_used;
    IF p_limit IS NOT NULL AND v_current + p_units > p_limit THEN
      RETURN jsonb_build_object('exceeded', TRUE, 'used', v_current, 'limit', p_limit, 'requested', p_units);
    END IF;
    UPDATE monthly_usage_counters SET storage_bytes_used = storage_bytes_used + p_units, updated_at = NOW()
    WHERE id = v_counter.id;
  ELSE
    RAISE EXCEPTION 'UNSUPPORTED_METRIC_TYPE: %', p_metric_type;
  END IF;

  INSERT INTO usage_ledger (
    user_id, job_id, idempotency_key, metric_type, delta_units,
    billing_period_start, provider, model, job_status, video_duration_sec, processing_duration_sec
  ) VALUES (
    p_user_id, p_job_id, v_idem_key, p_metric_type, p_units,
    p_period_start, p_provider, p_model, 'completed', p_video_duration_sec, p_processing_duration_sec
  );

  RETURN jsonb_build_object('deduplicated', FALSE, 'deducted', TRUE, 'previousUsed', v_current, 'newUsed', v_current + p_units);
END;
$$;

REVOKE ALL ON FUNCTION public.consume_usage_quota(UUID, UUID, TEXT, BIGINT, DATE, BIGINT, BOOLEAN, TEXT, TEXT, NUMERIC, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_usage_quota(UUID, UUID, TEXT, BIGINT, DATE, BIGINT, BOOLEAN, TEXT, TEXT, NUMERIC, NUMERIC) TO service_role;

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
