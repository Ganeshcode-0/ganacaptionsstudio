-- Applied to production as migration 009 on 2026-12-23 to resolve the three auth_rls_initplan warnings.
-- Uses a scalar subquery so auth.uid() is evaluated once per statement.
DROP POLICY IF EXISTS admin_only_platform_settings ON public.platform_settings;
CREATE POLICY admin_only_platform_settings ON public.platform_settings
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles
    WHERE profiles.id = (SELECT auth.uid()) AND profiles.role = 'admin'
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles
    WHERE profiles.id = (SELECT auth.uid()) AND profiles.role = 'admin'
  ));

DROP POLICY IF EXISTS admin_only_knowledge_docs ON public.admin_knowledge_docs;
CREATE POLICY admin_only_knowledge_docs ON public.admin_knowledge_docs
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles
    WHERE profiles.id = (SELECT auth.uid()) AND profiles.role = 'admin'
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles
    WHERE profiles.id = (SELECT auth.uid()) AND profiles.role = 'admin'
  ));

DROP POLICY IF EXISTS admin_only_integrations ON public.admin_integrations;
CREATE POLICY admin_only_integrations ON public.admin_integrations
  FOR ALL TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles
    WHERE profiles.id = (SELECT auth.uid()) AND profiles.role = 'admin'
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM public.profiles
    WHERE profiles.id = (SELECT auth.uid()) AND profiles.role = 'admin'
  ));
