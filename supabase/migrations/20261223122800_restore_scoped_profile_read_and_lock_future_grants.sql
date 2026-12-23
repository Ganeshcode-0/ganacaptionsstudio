-- Applied to production as migration 008 on 2026-12-23.
-- Allow authenticated users to read only their own profile through the RLS policy.
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (display_name) ON TABLE public.profiles TO authenticated;

-- New tables/functions created by the postgres migration owner do not get broad
-- client grants by default. Explicitly grant only what each future migration needs.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
