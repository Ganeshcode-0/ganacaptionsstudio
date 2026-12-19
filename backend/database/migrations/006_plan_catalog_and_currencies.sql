-- Gana Captions Studio - Migration 006: Approved INR Plan Catalog & Multi-Currency Config
-- Reversible via 006_plan_catalog_and_currencies.down.sql
-- Sets Free plan to 5 transcription min/month; seeds approved INR pricing.
-- USD checkout stays disabled until approved USD prices are supplied.

ALTER TABLE subscription_plans DROP CONSTRAINT IF EXISTS subscription_plans_plan_code_check;
ALTER TABLE subscription_plans
  ADD CONSTRAINT subscription_plans_plan_code_check
  CHECK (plan_code IN ('free', 'creator', 'pro', 'pro_creator', 'studio'));

ALTER TABLE subscription_plans
  ADD COLUMN IF NOT EXISTS annual_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (annual_amount_paise >= 0),
  ADD COLUMN IF NOT EXISTS amount_usd_cents INTEGER CHECK (amount_usd_cents IS NULL OR amount_usd_cents >= 0),
  ADD COLUMN IF NOT EXISTS annual_amount_usd_cents INTEGER CHECK (annual_amount_usd_cents IS NULL OR annual_amount_usd_cents >= 0),
  ADD COLUMN IF NOT EXISTS usd_checkout_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS behind_person_masking BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO subscription_plans (
  plan_code, display_name, amount_paise, annual_amount_paise, currency,
  usd_checkout_enabled, ai_minutes_limit, max_projects, retention_days,
  max_brand_kits, export_tier, behind_person_masking, processing_priority, is_active
) VALUES
  ('free',        'Free',        0,      0,       'INR', FALSE, 5,    3,   7,  1,  'limited', FALSE, 10, TRUE),
  ('creator',     'Creator',     19900,  199000,  'INR', FALSE, 300,  25,  30, 5,  'full_hd', FALSE, 20, TRUE),
  ('pro_creator', 'Pro Creator', 49900,  499000,  'INR', FALSE, 1000, 100, 30, 20, 'premium', TRUE,  30, TRUE),
  ('studio',      'Studio',      149900, 1499000, 'INR', FALSE, 0,    250, 90, 50, 'premium', TRUE,  40, TRUE)
ON CONFLICT (plan_code) DO UPDATE SET
  display_name = EXCLUDED.display_name,
  amount_paise = EXCLUDED.amount_paise,
  annual_amount_paise = EXCLUDED.annual_amount_paise,
  ai_minutes_limit = EXCLUDED.ai_minutes_limit,
  behind_person_masking = EXCLUDED.behind_person_masking,
  updated_at = NOW();
