-- Gana Captions Studio - Supabase Auth Profile Trigger & Private Storage Buckets
-- Reversible via 003_supabase_auth_and_storage.down.sql

-- 1. Automatic Profile Creation on Supabase Signup
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, display_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data ->> 'display_name', '')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'auth' AND table_name = 'users'
  ) THEN
    DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
    CREATE TRIGGER on_auth_user_created
      AFTER INSERT ON auth.users
      FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();
  END IF;
END $$;

-- 2. Private Supabase Storage Buckets & Per-User Folder RLS Policies
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES
      ('source-media',    'source-media',    FALSE, 524288000, ARRAY['video/mp4', 'video/webm', 'video/quicktime', 'audio/wav', 'audio/mpeg']),
      ('processed-media', 'processed-media', FALSE, 104857600, ARRAY['audio/wav', 'audio/mpeg']),
      ('exported-videos', 'exported-videos', FALSE, 524288000, ARRAY['video/mp4', 'video/webm']),
      ('user-assets',     'user-assets',     FALSE, 10485760,  ARRAY['image/png', 'image/jpeg', 'image/svg+xml'])
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS gana_storage_select_own ON storage.objects;
    DROP POLICY IF EXISTS gana_storage_insert_own ON storage.objects;
    DROP POLICY IF EXISTS gana_storage_update_own ON storage.objects;
    DROP POLICY IF EXISTS gana_storage_delete_own ON storage.objects;

    CREATE POLICY gana_storage_select_own ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id IN ('source-media', 'processed-media', 'exported-videos', 'user-assets')
        AND (storage.foldername(name))[1] = auth.uid()::text
      );

    CREATE POLICY gana_storage_insert_own ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id IN ('source-media', 'exported-videos', 'user-assets')
        AND (storage.foldername(name))[1] = auth.uid()::text
      );

    CREATE POLICY gana_storage_update_own ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id IN ('source-media', 'exported-videos', 'user-assets')
        AND (storage.foldername(name))[1] = auth.uid()::text
      )
      WITH CHECK (
        bucket_id IN ('source-media', 'exported-videos', 'user-assets')
        AND (storage.foldername(name))[1] = auth.uid()::text
      );

    CREATE POLICY gana_storage_delete_own ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id IN ('source-media', 'processed-media', 'exported-videos', 'user-assets')
        AND (storage.foldername(name))[1] = auth.uid()::text
      );
  END IF;
END $$;
