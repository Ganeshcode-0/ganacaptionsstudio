-- Rollback for 003_supabase_auth_and_storage.sql

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS gana_storage_delete_own ON storage.objects;
    DROP POLICY IF EXISTS gana_storage_update_own ON storage.objects;
    DROP POLICY IF EXISTS gana_storage_insert_own ON storage.objects;
    DROP POLICY IF EXISTS gana_storage_select_own ON storage.objects;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users'
  ) THEN
    DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.handle_new_auth_user();
