-- Rollback for 006_plan_catalog_and_currencies.sql

DELETE FROM subscription_plans WHERE plan_code IN ('pro_creator', 'studio');

ALTER TABLE subscription_plans
  DROP COLUMN IF EXISTS behind_person_masking,
  DROP COLUMN IF EXISTS usd_checkout_enabled,
  DROP COLUMN IF EXISTS annual_amount_usd_cents,
  DROP COLUMN IF EXISTS amount_usd_cents,
  DROP COLUMN IF EXISTS annual_amount_paise;

ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS subscription_plans_plan_code_check;
ALTER TABLE subscription_plans
  ADD CONSTRAINT subscription_plans_plan_code_check
  CHECK (plan_code IN ('free', 'creator', 'pro'));
