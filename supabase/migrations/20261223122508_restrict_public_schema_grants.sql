-- Applied to production as migration 007 on 2026-12-23.
-- RLS does not neutralize table-level TRUNCATE/REFERENCES/TRIGGER privileges.
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
GRANT SELECT ON TABLE public.subscription_plans, public.templates TO anon, authenticated;
