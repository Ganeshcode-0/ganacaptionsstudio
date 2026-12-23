-- Gana Captions Studio - Migration 005: Atomic Usage Quota RPCs & Admin Indexes
-- Reversible via 005_atomic_usage_and_admin_rpcs.down.sql
-- Safe additive migration: preserves all existing rows and 'groq' active provider.

-- 1. Enrich usage_ledger with optional job audit metadata (additive & nullable)
ALTER TABLE usage_ledger
  ADD COLUMN IF NOT EXISTS provider TEXT,
  ADD COLUMN IF NOT EXISTS model TEXT,
  ADD COLUMN IF NOT EXISTS job_status TEXT NOT NULL DEFAULT 'completed'
    CHECK (job_status IN ('completed', 'failed', 'refunded')),
  ADD COLUMN IF NOT EXISTS video_duration_sec NUMERIC(10,3),
  ADD COLUMN IF NOT EXISTS processing_duration_sec NUMERIC(10,3);

CREATE INDEX IF NOT EXISTS idx_profiles_created_at ON profiles(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_customer_subs_status ON customer_subscriptions(status);
CREATE INDEX IF NOT EXISTS idx_usage_ledger_metric ON usage_ledger(metric_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs(created_at DESC);

-- 2. Atomic, idempotent quota deduction function (prevents double-charging on retries)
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
    RETURN jsonb_build_object(
      'deduplicated', FALSE,
      'deducted', FALSE,
      'ownerBypass', TRUE
    );
  END IF;

  v_idem_key := p_job_id::TEXT || ':' || p_metric_type;

  -- Serialize duplicate job/metric requests before checking the ledger. Without
  -- this transaction-scoped lock, two retries can both observe no ledger row;
  -- the unique constraint prevents double charging but the losing request
  -- raises a unique-key error instead of returning a deduplicated result.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_idem_key, 0));

  -- Idempotency check
  SELECT * INTO v_existing FROM usage_ledger WHERE idempotency_key = v_idem_key;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'deduplicated', TRUE,
      'deducted', FALSE,
      'entryId', v_existing.id
    );
  END IF;

  v_period_end := (date_trunc('month', p_period_start)::DATE + INTERVAL '1 month - 1 day')::DATE;

  INSERT INTO monthly_usage_counters (user_id, period_start, period_end)
  VALUES (p_user_id, p_period_start, v_period_end)
  ON CONFLICT (user_id, period_start) DO NOTHING;

  -- Row lock prevents concurrent over-consumption races
  SELECT * INTO v_counter
  FROM monthly_usage_counters
  WHERE user_id = p_user_id AND period_start = p_period_start
  FOR UPDATE;

  IF p_metric_type = 'ai_minutes' THEN
    v_current := v_counter.ai_minutes_used;
    IF p_limit IS NOT NULL AND v_current + p_units > p_limit THEN
      RETURN jsonb_build_object('exceeded', TRUE, 'used', v_current, 'limit', p_limit, 'requested', p_units);
    END IF;
    UPDATE monthly_usage_counters
      SET ai_minutes_used = ai_minutes_used + p_units::INTEGER, updated_at = NOW()
      WHERE id = v_counter.id;
  ELSIF p_metric_type = 'rough_cut_minutes' THEN
    v_current := v_counter.rough_cut_minutes_used;
    IF p_limit IS NOT NULL AND v_current + p_units > p_limit THEN
      RETURN jsonb_build_object('exceeded', TRUE, 'used', v_current, 'limit', p_limit, 'requested', p_units);
    END IF;
    UPDATE monthly_usage_counters
      SET rough_cut_minutes_used = rough_cut_minutes_used + p_units::INTEGER, updated_at = NOW()
      WHERE id = v_counter.id;
  ELSIF p_metric_type = 'exports' THEN
    v_current := v_counter.exports_count;
    IF p_limit IS NOT NULL AND v_current + p_units > p_limit THEN
      RETURN jsonb_build_object('exceeded', TRUE, 'used', v_current, 'limit', p_limit, 'requested', p_units);
    END IF;
    UPDATE monthly_usage_counters
      SET exports_count = exports_count + p_units::INTEGER, updated_at = NOW()
      WHERE id = v_counter.id;
  ELSIF p_metric_type = 'storage_bytes' THEN
    v_current := v_counter.storage_bytes_used;
    IF p_limit IS NOT NULL AND v_current + p_units > p_limit THEN
      RETURN jsonb_build_object('exceeded', TRUE, 'used', v_current, 'limit', p_limit, 'requested', p_units);
    END IF;
    UPDATE monthly_usage_counters
      SET storage_bytes_used = storage_bytes_used + p_units, updated_at = NOW()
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

  RETURN jsonb_build_object(
    'deduplicated', FALSE,
    'deducted', TRUE,
    'previousUsed', v_current,
    'newUsed', v_current + p_units
  );
END;
$$;

-- 3. Atomic refund helper for failed jobs (never drops counters below 0)
CREATE OR REPLACE FUNCTION public.refund_usage_quota(
  p_job_id UUID,
  p_metric_type TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_idem_key TEXT := p_job_id::TEXT || ':' || p_metric_type;
  v_entry usage_ledger%ROWTYPE;
BEGIN
  SELECT * INTO v_entry FROM usage_ledger WHERE idempotency_key = v_idem_key FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('refunded', FALSE, 'reason', 'not_found');
  END IF;
  IF v_entry.job_status = 'refunded' THEN
    RETURN jsonb_build_object('refunded', FALSE, 'reason', 'already_refunded');
  END IF;

  IF p_metric_type = 'ai_minutes' THEN
    UPDATE monthly_usage_counters
      SET ai_minutes_used = GREATEST(0, ai_minutes_used - v_entry.delta_units::INTEGER), updated_at = NOW()
      WHERE user_id = v_entry.user_id AND period_start = v_entry.billing_period_start;
  ELSIF p_metric_type = 'rough_cut_minutes' THEN
    UPDATE monthly_usage_counters
      SET rough_cut_minutes_used = GREATEST(0, rough_cut_minutes_used - v_entry.delta_units::INTEGER), updated_at = NOW()
      WHERE user_id = v_entry.user_id AND period_start = v_entry.billing_period_start;
  ELSIF p_metric_type = 'exports' THEN
    UPDATE monthly_usage_counters
      SET exports_count = GREATEST(0, exports_count - v_entry.delta_units::INTEGER), updated_at = NOW()
      WHERE user_id = v_entry.user_id AND period_start = v_entry.billing_period_start;
  ELSIF p_metric_type = 'storage_bytes' THEN
    UPDATE monthly_usage_counters
      SET storage_bytes_used = GREATEST(0, storage_bytes_used - v_entry.delta_units), updated_at = NOW()
      WHERE user_id = v_entry.user_id AND period_start = v_entry.billing_period_start;
  END IF;

  UPDATE usage_ledger SET job_status = 'refunded' WHERE id = v_entry.id;

  RETURN jsonb_build_object('refunded', TRUE, 'units', v_entry.delta_units);
END;
$$;

REVOKE ALL ON FUNCTION public.consume_usage_quota(UUID, UUID, TEXT, BIGINT, DATE, BIGINT, BOOLEAN, TEXT, TEXT, NUMERIC, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_usage_quota(UUID, UUID, TEXT, BIGINT, DATE, BIGINT, BOOLEAN, TEXT, TEXT, NUMERIC, NUMERIC) TO service_role;

REVOKE ALL ON FUNCTION public.refund_usage_quota(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_usage_quota(UUID, TEXT) TO service_role;
