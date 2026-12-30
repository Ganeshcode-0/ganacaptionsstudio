-- Restore the pre-010 search_path values and original refund implementation.
ALTER FUNCTION public.handle_new_auth_user()
  SET search_path = public;

ALTER FUNCTION public.reserve_transcription_trial_minutes(UUID, UUID, INTEGER, INTEGER)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.commit_transcription_trial_minutes(UUID)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.release_transcription_trial_minutes(UUID)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.consume_usage_quota(UUID, UUID, TEXT, BIGINT, DATE, BIGINT, BOOLEAN, TEXT, TEXT, NUMERIC, NUMERIC)
  SET search_path = public, pg_temp;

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
  v_entry public.usage_ledger%ROWTYPE;
BEGIN
  SELECT * INTO v_entry
  FROM public.usage_ledger
  WHERE idempotency_key = v_idem_key
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('refunded', FALSE, 'reason', 'not_found');
  END IF;
  IF v_entry.job_status = 'refunded' THEN
    RETURN jsonb_build_object('refunded', FALSE, 'reason', 'already_refunded');
  END IF;

  IF p_metric_type = 'ai_minutes' THEN
    UPDATE public.monthly_usage_counters
    SET ai_minutes_used = GREATEST(0, ai_minutes_used - v_entry.delta_units::INTEGER), updated_at = NOW()
    WHERE user_id = v_entry.user_id AND period_start = v_entry.billing_period_start;
  ELSIF p_metric_type = 'rough_cut_minutes' THEN
    UPDATE public.monthly_usage_counters
    SET rough_cut_minutes_used = GREATEST(0, rough_cut_minutes_used - v_entry.delta_units::INTEGER), updated_at = NOW()
    WHERE user_id = v_entry.user_id AND period_start = v_entry.billing_period_start;
  ELSIF p_metric_type = 'exports' THEN
    UPDATE public.monthly_usage_counters
    SET exports_count = GREATEST(0, exports_count - v_entry.delta_units::INTEGER), updated_at = NOW()
    WHERE user_id = v_entry.user_id AND period_start = v_entry.billing_period_start;
  ELSIF p_metric_type = 'storage_bytes' THEN
    UPDATE public.monthly_usage_counters
    SET storage_bytes_used = GREATEST(0, storage_bytes_used - v_entry.delta_units::INTEGER), updated_at = NOW()
    WHERE user_id = v_entry.user_id AND period_start = v_entry.billing_period_start;
  END IF;

  UPDATE public.usage_ledger SET job_status = 'refunded' WHERE id = v_entry.id;
  RETURN jsonb_build_object('refunded', TRUE, 'units', v_entry.delta_units);
END;
$$;

REVOKE ALL ON FUNCTION public.refund_usage_quota(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_usage_quota(UUID, TEXT) TO service_role;
