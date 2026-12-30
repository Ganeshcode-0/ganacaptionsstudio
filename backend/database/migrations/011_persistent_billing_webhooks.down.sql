-- Roll back the event-ordering marker added by migration 011.
ALTER TABLE public.customer_subscriptions
  DROP COLUMN IF EXISTS last_event_at;
