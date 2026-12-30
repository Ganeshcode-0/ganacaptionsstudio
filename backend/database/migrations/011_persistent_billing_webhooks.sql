-- Persist webhook event ordering on subscription rows so late events cannot
-- downgrade a newer subscription state after a process restart.
ALTER TABLE public.customer_subscriptions
  ADD COLUMN IF NOT EXISTS last_event_at BIGINT NOT NULL DEFAULT 0;
