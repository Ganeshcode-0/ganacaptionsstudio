-- Gana Captions Studio migration 008: approved plan catalogue and lifetime transcription trial.
-- Additive and reversible. Existing subscription foreign keys and Razorpay IDs are preserved.
-- No Razorpay plan IDs are fabricated; checkout remains guarded until real IDs are configured.

-- Preserve the exact pre-migration plan rows for a data-safe rollback.
CREATE TABLE public.subscription_plans_migration_008_backup AS
SELECT * FROM public.subscription_plans;
ALTER TABLE public.subscription_plans_migration_008_backup ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.subscription_plans_migration_008_backup FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.subscription_plans_migration_008_backup TO service_role;

ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS annual_amount_paise INTEGER,
  ADD COLUMN IF NOT EXISTS amount_usd_cents INTEGER,
  ADD COLUMN IF NOT EXISTS annual_amount_usd_cents INTEGER,
  ADD COLUMN IF NOT EXISTS usd_checkout_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS behind_person_masking BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS free_trial_minutes INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS first_two_minutes_free BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS max_storage_bytes BIGINT,
  ADD COLUMN IF NOT EXISTS max_file_upload_bytes BIGINT,
  ADD COLUMN IF NOT EXISTS max_exports_per_month INTEGER,
  ADD COLUMN IF NOT EXISTS templates_tier TEXT NOT NULL DEFAULT 'limited',
  ADD COLUMN IF NOT EXISTS word_masking_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS rough_cut_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS premiere_pro_integration BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS claude_mcp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS chatgpt_mcp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS workspace_members_limit INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS shared_minutes_per_workspace INTEGER,
  ADD COLUMN IF NOT EXISTS additional_usage_purchase_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS team_storage_upload_status TEXT;

ALTER TABLE public.subscription_plans
  DROP CONSTRAINT IF EXISTS subscription_plans_plan_code_check;
ALTER TABLE public.subscription_plans
  ADD CONSTRAINT subscription_plans_plan_code_check
  CHECK (plan_code IN ('free', 'creator', 'starter', 'pro', 'pro_creator', 'pro_plus', 'studio'));

ALTER TABLE public.subscription_plans
  DROP CONSTRAINT IF EXISTS subscription_plans_templates_tier_check;
ALTER TABLE public.subscription_plans
  ADD CONSTRAINT subscription_plans_templates_tier_check
  CHECK (templates_tier IN ('limited', 'full'));

ALTER TABLE public.subscription_plans
  DROP CONSTRAINT IF EXISTS subscription_plans_free_trial_minutes_check;
ALTER TABLE public.subscription_plans
  ADD CONSTRAINT subscription_plans_free_trial_minutes_check
  CHECK (free_trial_minutes BETWEEN 0 AND 2);

-- Plan upserts deliberately leave razorpay_plan_id unchanged. The owner must add
-- real Razorpay IDs after creating/configuring plans in the Razorpay dashboard.
INSERT INTO public.subscription_plans (
  plan_code, display_name, razorpay_plan_id, amount_paise, currency,
  ai_minutes_limit, max_projects, retention_days, max_brand_kits,
  export_tier, processing_priority, is_active,
  annual_amount_paise, amount_usd_cents, annual_amount_usd_cents, usd_checkout_enabled,
  behind_person_masking, free_trial_minutes, first_two_minutes_free,
  max_storage_bytes, max_file_upload_bytes, max_exports_per_month,
  templates_tier, word_masking_enabled, rough_cut_enabled,
  premiere_pro_integration, claude_mcp_enabled, chatgpt_mcp_enabled,
  workspace_members_limit, shared_minutes_per_workspace,
  additional_usage_purchase_enabled, team_storage_upload_status
) VALUES
  ('free', 'Free', NULL, 0, 'INR', 0, 3, 7, 1, 'limited', 10, TRUE,
   0, NULL, NULL, FALSE, FALSE, 2, TRUE,
   209715200, NULL, 5, 'limited', FALSE, FALSE, FALSE, FALSE, FALSE, 1, NULL,
   FALSE, NULL),
  ('creator', 'Creator Legacy ₹199', NULL, 19900, 'INR', 300, 25, 98, 5, 'full_hd', 20, FALSE,
   199000, NULL, NULL, FALSE, FALSE, 2, TRUE,
   10737418240, NULL, 150, 'limited', FALSE, FALSE, FALSE, FALSE, FALSE, 1, NULL,
   FALSE, NULL),
  ('starter', 'Creator', NULL, 24900, 'INR', 30, 25, 98, 5, 'full_hd', 20, TRUE,
   NULL, NULL, NULL, FALSE, FALSE, 2, TRUE,
   10737418240, NULL, 150, 'limited', FALSE, FALSE, FALSE, FALSE, FALSE, 1, NULL,
   FALSE, NULL),
  ('pro', 'Agency Legacy', NULL, 0, 'INR', 1000, 100, 30, 20, 'premium', 30, FALSE,
   NULL, NULL, NULL, FALSE, TRUE, 2, TRUE,
   16106127360, 2147483648, 500, 'full', TRUE, TRUE, FALSE, FALSE, FALSE, 1, NULL,
   FALSE, NULL),
  ('pro_creator', 'Agency', NULL, 49900, 'INR', 60, 100, 98, 20, 'premium', 30, TRUE,
   499000, NULL, NULL, FALSE, TRUE, 2, TRUE,
   16106127360, 2147483648, 500, 'full', TRUE, TRUE, FALSE, FALSE, FALSE, 1, NULL,
   FALSE, NULL),
  ('pro_plus', 'Agency Plus', NULL, 54900, 'INR', 60, 100, 98, 20, 'premium', 35, TRUE,
   NULL, NULL, NULL, FALSE, TRUE, 2, TRUE,
   16106127360, 2147483648, 500, 'full', TRUE, TRUE, TRUE, TRUE, TRUE, 1, NULL,
   FALSE, NULL),
  ('studio', 'Team', NULL, 149900, 'INR', 240, 250, 98, 50, 'premium', 40, TRUE,
   1499000, NULL, NULL, FALSE, TRUE, 2, TRUE,
   NULL, NULL, 1500, 'full', TRUE, TRUE, TRUE, TRUE, TRUE, 4, 240,
   TRUE, 'BLOCKED_NEEDS_OWNER_CONFIRMATION')
ON CONFLICT (plan_code) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  amount_paise = EXCLUDED.amount_paise,
  currency = EXCLUDED.currency,
  ai_minutes_limit = EXCLUDED.ai_minutes_limit,
  max_projects = EXCLUDED.max_projects,
  retention_days = EXCLUDED.retention_days,
  max_brand_kits = EXCLUDED.max_brand_kits,
  export_tier = EXCLUDED.export_tier,
  processing_priority = EXCLUDED.processing_priority,
  is_active = EXCLUDED.is_active,
  annual_amount_paise = EXCLUDED.annual_amount_paise,
  amount_usd_cents = EXCLUDED.amount_usd_cents,
  annual_amount_usd_cents = EXCLUDED.annual_amount_usd_cents,
  usd_checkout_enabled = EXCLUDED.usd_checkout_enabled,
  behind_person_masking = EXCLUDED.behind_person_masking,
  free_trial_minutes = EXCLUDED.free_trial_minutes,
  first_two_minutes_free = EXCLUDED.first_two_minutes_free,
  max_storage_bytes = EXCLUDED.max_storage_bytes,
  max_file_upload_bytes = EXCLUDED.max_file_upload_bytes,
  max_exports_per_month = EXCLUDED.max_exports_per_month,
  templates_tier = EXCLUDED.templates_tier,
  word_masking_enabled = EXCLUDED.word_masking_enabled,
  rough_cut_enabled = EXCLUDED.rough_cut_enabled,
  premiere_pro_integration = EXCLUDED.premiere_pro_integration,
  claude_mcp_enabled = EXCLUDED.claude_mcp_enabled,
  chatgpt_mcp_enabled = EXCLUDED.chatgpt_mcp_enabled,
  workspace_members_limit = EXCLUDED.workspace_members_limit,
  shared_minutes_per_workspace = EXCLUDED.shared_minutes_per_workspace,
  additional_usage_purchase_enabled = EXCLUDED.additional_usage_purchase_enabled,
  team_storage_upload_status = EXCLUDED.team_storage_upload_status,
  -- Never replace an existing configured Razorpay plan ID with NULL.
  razorpay_plan_id = COALESCE(subscription_plans.razorpay_plan_id, EXCLUDED.razorpay_plan_id),
  updated_at = NOW();

-- Lifetime trial ledger. No browser role can read/write this data.
CREATE TABLE IF NOT EXISTS public.transcription_trial_usage (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  minutes_used INTEGER NOT NULL DEFAULT 0 CHECK (minutes_used BETWEEN 0 AND 2),
  minutes_reserved INTEGER NOT NULL DEFAULT 0 CHECK (minutes_reserved BETWEEN 0 AND 2),
  CHECK (minutes_used + minutes_reserved <= 2),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.transcription_trial_ledger (
  job_id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 2),
  status TEXT NOT NULL CHECK (status IN ('reserved', 'consumed', 'refunded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trial_ledger_user_status
  ON public.transcription_trial_ledger(user_id, status);

ALTER TABLE public.transcription_trial_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transcription_trial_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.transcription_trial_usage FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.transcription_trial_ledger FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.transcription_trial_usage TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.transcription_trial_ledger TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_transcription_trial_minutes(
  p_user_id UUID,
  p_job_id UUID,
  p_requested_minutes INTEGER,
  p_trial_limit INTEGER DEFAULT 2
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_usage public.transcription_trial_usage%ROWTYPE;
  v_entry public.transcription_trial_ledger%ROWTYPE;
  v_available INTEGER;
  v_reserved INTEGER;
BEGIN
  IF p_user_id IS NULL OR p_job_id IS NULL OR p_requested_minutes IS NULL OR p_requested_minutes <= 0
     OR p_trial_limit IS NULL OR p_trial_limit < 0 OR p_trial_limit > 2 THEN
    RAISE EXCEPTION 'INVALID_TRIAL_RESERVATION';
  END IF;

  INSERT INTO public.transcription_trial_usage(user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  -- Lock per-user accounting first to serialize concurrent trial requests.
  SELECT * INTO v_usage
  FROM public.transcription_trial_usage
  WHERE user_id = p_user_id
  FOR UPDATE;

  SELECT * INTO v_entry
  FROM public.transcription_trial_ledger
  WHERE job_id = p_job_id
  FOR UPDATE;

  IF FOUND THEN
    IF v_entry.user_id <> p_user_id THEN
      RAISE EXCEPTION 'TRIAL_JOB_USER_MISMATCH';
    END IF;
    IF v_entry.status = 'consumed' THEN
      RETURN jsonb_build_object('reservedMinutes', v_entry.minutes, 'alreadyConsumed', TRUE, 'deduplicated', TRUE);
    ELSIF v_entry.status = 'reserved' THEN
      RETURN jsonb_build_object('reservedMinutes', v_entry.minutes, 'alreadyReserved', TRUE, 'deduplicated', TRUE);
    END IF;
  END IF;

  v_available := GREATEST(0, p_trial_limit - v_usage.minutes_used - v_usage.minutes_reserved);
  v_reserved := LEAST(p_requested_minutes, v_available);
  IF v_reserved <= 0 THEN
    RETURN jsonb_build_object('reservedMinutes', 0);
  END IF;

  UPDATE public.transcription_trial_usage
  SET minutes_reserved = minutes_reserved + v_reserved,
      updated_at = NOW()
  WHERE user_id = p_user_id;

  IF v_entry.job_id IS NULL THEN
    INSERT INTO public.transcription_trial_ledger(job_id, user_id, minutes, status)
    VALUES (p_job_id, p_user_id, v_reserved, 'reserved');
  ELSE
    UPDATE public.transcription_trial_ledger
    SET minutes = v_reserved, status = 'reserved', updated_at = NOW()
    WHERE job_id = p_job_id;
  END IF;

  RETURN jsonb_build_object('reservedMinutes', v_reserved, 'alreadyReserved', FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION public.commit_transcription_trial_minutes(p_job_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_usage public.transcription_trial_usage%ROWTYPE;
  v_entry public.transcription_trial_ledger%ROWTYPE;
BEGIN
  SELECT user_id INTO v_user_id
  FROM public.transcription_trial_ledger
  WHERE job_id = p_job_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('committed', FALSE, 'reason', 'not_found');
  END IF;

  INSERT INTO public.transcription_trial_usage(user_id)
  VALUES (v_user_id)
  ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO v_usage
  FROM public.transcription_trial_usage
  WHERE user_id = v_user_id
  FOR UPDATE;

  SELECT * INTO v_entry
  FROM public.transcription_trial_ledger
  WHERE job_id = p_job_id
  FOR UPDATE;
  IF v_entry.status = 'consumed' THEN
    RETURN jsonb_build_object('committed', TRUE, 'alreadyCommitted', TRUE, 'minutes', v_entry.minutes);
  END IF;
  IF v_entry.status <> 'reserved' THEN
    RETURN jsonb_build_object('committed', FALSE, 'reason', v_entry.status);
  END IF;
  IF v_usage.minutes_used + v_entry.minutes > 2 OR v_usage.minutes_reserved < v_entry.minutes THEN
    RAISE EXCEPTION 'TRIAL_LEDGER_INVARIANT_VIOLATION';
  END IF;

  UPDATE public.transcription_trial_usage
  SET minutes_reserved = minutes_reserved - v_entry.minutes,
      minutes_used = minutes_used + v_entry.minutes,
      updated_at = NOW()
  WHERE user_id = v_user_id;
  UPDATE public.transcription_trial_ledger
  SET status = 'consumed', updated_at = NOW()
  WHERE job_id = p_job_id;

  RETURN jsonb_build_object('committed', TRUE, 'minutes', v_entry.minutes);
END;
$$;

CREATE OR REPLACE FUNCTION public.release_transcription_trial_minutes(p_job_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_usage public.transcription_trial_usage%ROWTYPE;
  v_entry public.transcription_trial_ledger%ROWTYPE;
BEGIN
  SELECT user_id INTO v_user_id
  FROM public.transcription_trial_ledger
  WHERE job_id = p_job_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('released', FALSE, 'reason', 'not_found');
  END IF;

  INSERT INTO public.transcription_trial_usage(user_id)
  VALUES (v_user_id)
  ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO v_usage
  FROM public.transcription_trial_usage
  WHERE user_id = v_user_id
  FOR UPDATE;

  SELECT * INTO v_entry
  FROM public.transcription_trial_ledger
  WHERE job_id = p_job_id
  FOR UPDATE;
  IF v_entry.status <> 'reserved' THEN
    RETURN jsonb_build_object('released', FALSE, 'reason', v_entry.status);
  END IF;
  IF v_usage.minutes_reserved < v_entry.minutes THEN
    RAISE EXCEPTION 'TRIAL_LEDGER_INVARIANT_VIOLATION';
  END IF;

  UPDATE public.transcription_trial_usage
  SET minutes_reserved = minutes_reserved - v_entry.minutes,
      updated_at = NOW()
  WHERE user_id = v_user_id;
  UPDATE public.transcription_trial_ledger
  SET status = 'refunded', updated_at = NOW()
  WHERE job_id = p_job_id;

  RETURN jsonb_build_object('released', TRUE, 'minutes', v_entry.minutes);
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_transcription_trial_minutes(UUID, UUID, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.commit_transcription_trial_minutes(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_transcription_trial_minutes(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_transcription_trial_minutes(UUID, UUID, INTEGER, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.commit_transcription_trial_minutes(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_transcription_trial_minutes(UUID) TO service_role;

-- A refunded monthly debit must be able to be consumed again on a job retry.
-- Keep the same ledger row/idempotency key but reactivate it after restoring counters.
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
SET search_path = public, pg_temp
AS $$
DECLARE
  v_idem_key TEXT;
  v_existing public.usage_ledger%ROWTYPE;
  v_has_existing BOOLEAN := FALSE;
  v_counter public.monthly_usage_counters%ROWTYPE;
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
  PERFORM pg_advisory_xact_lock(hashtext(v_idem_key));
  SELECT * INTO v_existing
  FROM public.usage_ledger
  WHERE idempotency_key = v_idem_key
  FOR UPDATE;
  v_has_existing := FOUND;

  IF v_has_existing THEN
    IF v_existing.user_id <> p_user_id OR v_existing.metric_type <> p_metric_type OR v_existing.delta_units <> p_units THEN
      RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_USAGE';
    END IF;
    IF v_existing.job_status <> 'refunded' THEN
      RETURN jsonb_build_object('deduplicated', TRUE, 'deducted', FALSE, 'entryId', v_existing.id);
    END IF;
  END IF;

  v_period_end := (date_trunc('month', p_period_start)::DATE + INTERVAL '1 month - 1 day')::DATE;
  INSERT INTO public.monthly_usage_counters (user_id, period_start, period_end)
  VALUES (p_user_id, p_period_start, v_period_end)
  ON CONFLICT (user_id, period_start) DO NOTHING;

  SELECT * INTO v_counter
  FROM public.monthly_usage_counters
  WHERE user_id = p_user_id AND period_start = p_period_start
  FOR UPDATE;

  IF p_metric_type = 'ai_minutes' THEN
    v_current := v_counter.ai_minutes_used;
    IF p_limit IS NOT NULL AND v_current + p_units > p_limit THEN
      RETURN jsonb_build_object('exceeded', TRUE, 'used', v_current, 'limit', p_limit, 'requested', p_units);
    END IF;
    UPDATE public.monthly_usage_counters
    SET ai_minutes_used = ai_minutes_used + p_units::INTEGER, updated_at = NOW()
    WHERE id = v_counter.id;
  ELSIF p_metric_type = 'rough_cut_minutes' THEN
    v_current := v_counter.rough_cut_minutes_used;
    IF p_limit IS NOT NULL AND v_current + p_units > p_limit THEN
      RETURN jsonb_build_object('exceeded', TRUE, 'used', v_current, 'limit', p_limit, 'requested', p_units);
    END IF;
    UPDATE public.monthly_usage_counters
    SET rough_cut_minutes_used = rough_cut_minutes_used + p_units::INTEGER, updated_at = NOW()
    WHERE id = v_counter.id;
  ELSIF p_metric_type = 'exports' THEN
    v_current := v_counter.exports_count;
    IF p_limit IS NOT NULL AND v_current + p_units > p_limit THEN
      RETURN jsonb_build_object('exceeded', TRUE, 'used', v_current, 'limit', p_limit, 'requested', p_units);
    END IF;
    UPDATE public.monthly_usage_counters
    SET exports_count = exports_count + p_units::INTEGER, updated_at = NOW()
    WHERE id = v_counter.id;
  ELSIF p_metric_type = 'storage_bytes' THEN
    v_current := v_counter.storage_bytes_used;
    IF p_limit IS NOT NULL AND v_current + p_units > p_limit THEN
      RETURN jsonb_build_object('exceeded', TRUE, 'used', v_current, 'limit', p_limit, 'requested', p_units);
    END IF;
    UPDATE public.monthly_usage_counters
    SET storage_bytes_used = storage_bytes_used + p_units, updated_at = NOW()
    WHERE id = v_counter.id;
  ELSE
    RAISE EXCEPTION 'UNSUPPORTED_METRIC_TYPE: %', p_metric_type;
  END IF;

  IF v_has_existing THEN
    UPDATE public.usage_ledger
    SET billing_period_start = p_period_start,
        provider = COALESCE(p_provider, provider),
        model = COALESCE(p_model, model),
        video_duration_sec = COALESCE(p_video_duration_sec, video_duration_sec),
        processing_duration_sec = COALESCE(p_processing_duration_sec, processing_duration_sec),
        job_status = 'completed'
    WHERE id = v_existing.id;
  ELSE
    INSERT INTO public.usage_ledger (
      user_id, job_id, idempotency_key, metric_type, delta_units,
      billing_period_start, provider, model, job_status, video_duration_sec, processing_duration_sec
    ) VALUES (
      p_user_id, p_job_id, v_idem_key, p_metric_type, p_units,
      p_period_start, p_provider, p_model, 'completed', p_video_duration_sec, p_processing_duration_sec
    );
  END IF;

  RETURN jsonb_build_object('deduplicated', FALSE, 'deducted', TRUE, 'previousUsed', v_current, 'newUsed', v_current + p_units);
END;
$$;

REVOKE ALL ON FUNCTION public.consume_usage_quota(UUID, UUID, TEXT, BIGINT, DATE, BIGINT, BOOLEAN, TEXT, TEXT, NUMERIC, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_usage_quota(UUID, UUID, TEXT, BIGINT, DATE, BIGINT, BOOLEAN, TEXT, TEXT, NUMERIC, NUMERIC) TO service_role;
