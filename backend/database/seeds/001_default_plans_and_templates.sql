-- Initial test/development seed data.
-- IMPORTANT: Paid plans stay is_active = FALSE with 0 paise placeholders until
-- final INR commercial prices, quotas, and Razorpay plan IDs are owner-approved.

INSERT INTO subscription_plans (
  plan_code, display_name, razorpay_plan_id, amount_paise, currency,
  ai_minutes_limit, max_projects, retention_days, max_brand_kits, export_tier, processing_priority, is_active
) VALUES
  ('free',    'Free',    NULL, 0, 'INR', 30,   3,   7,  1,  'limited', 10, TRUE),
  ('creator', 'Creator', NULL, 0, 'INR', 300,  25,  30, 5,  'full_hd', 20, FALSE),
  ('pro',     'Pro',     NULL, 0, 'INR', 1000, 100, 30, 20, 'premium', 30, FALSE)
ON CONFLICT (plan_code) DO NOTHING;

INSERT INTO templates (slug, name, min_plan_tier, spec_json, is_active) VALUES
  ('gana_editorial_italic',  'Editorial Italic',  'free',    '{"id":"gana_editorial_italic"}'::jsonb, TRUE),
  ('gana_cinematic_kinetic', 'Cinematic Kinetic', 'free',    '{"id":"gana_cinematic_kinetic"}'::jsonb, TRUE),
  ('gana_mask_rise',         'Mask Rise',         'creator', '{"id":"gana_mask_rise"}'::jsonb, TRUE),
  ('gana_command_bar',       'Command Bar',       'creator', '{"id":"gana_command_bar"}'::jsonb, TRUE),
  ('gana_metric_counter',    'Metric Counter',    'pro',     '{"id":"gana_metric_counter"}'::jsonb, TRUE)
ON CONFLICT (slug) DO NOTHING;
