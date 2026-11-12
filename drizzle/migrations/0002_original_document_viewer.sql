ALTER TABLE public.questions ADD COLUMN source_page integer;

CREATE TABLE public.paper_pages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  paper_id uuid NOT NULL REFERENCES public.papers(id) ON DELETE CASCADE,
  page integer NOT NULL,
  image text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (paper_id, page)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.paper_pages TO authenticated;
GRANT ALL ON public.paper_pages TO service_role;
ALTER TABLE public.paper_pages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "admins manage paper pages" ON public.paper_pages FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "signed in read pages of published papers" ON public.paper_pages FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.papers p WHERE p.id = paper_id AND p.published));