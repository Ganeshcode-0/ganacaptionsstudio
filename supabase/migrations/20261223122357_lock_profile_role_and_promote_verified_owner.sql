-- Applied to production as migration 006 on 2026-12-23.
-- Prevent self-service inserts/role changes. Keep users able to edit their display name.
REVOKE INSERT, UPDATE ON TABLE public.profiles FROM anon, authenticated;
REVOKE INSERT (id, email, display_name, role, created_at, updated_at, deleted_at)
  ON TABLE public.profiles FROM anon, authenticated;
REVOKE UPDATE (id, email, display_name, role, created_at, updated_at, deleted_at)
  ON TABLE public.profiles FROM anon, authenticated;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (display_name) ON TABLE public.profiles TO authenticated;
DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
UPDATE public.profiles
SET role = 'admin', updated_at = now()
WHERE lower(email) = lower('ganacaptionsstudio@gmail.com');
