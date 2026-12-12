-- Always assign student role on public signup regardless of client metadata.
-- Admin privileges must be granted explicitly out-of-band (e.g. via service_role / SQL).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, email)
  VALUES (NEW.id, NEW.raw_user_meta_data ->> 'full_name', NEW.email)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'student'::public.app_role)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;

-- Prevent students from creating attempt rows against unpublished papers.
DROP POLICY IF EXISTS "own attempts insert" ON public.attempts;
CREATE POLICY "own attempts insert" ON public.attempts FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (
      EXISTS (SELECT 1 FROM public.papers p WHERE p.id = paper_id AND p.published = true)
      OR public.has_role(auth.uid(), 'admin')
    )
  );
