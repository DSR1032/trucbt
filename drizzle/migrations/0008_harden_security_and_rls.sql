-- Security hardening migration addressing audit findings:
-- 1. Explicit WITH CHECK clauses on profiles and attempts UPDATE policies so rows
--    cannot be reassigned to another user.
-- 2. Column-level INSERT/UPDATE privileges on attempts so authenticated users cannot
--    set score, total_marks, correct_count, time_taken_seconds, submitted_at, or
--    negative_marking directly (prevents score inflation, score tampering, and early
--    answer reveal via getAttemptReview).
-- 3. Restrict public.has_role() so callers can only check their own role (unless service_role).
-- 4. Hide public.papers.source_filename from authenticated SELECT queries.

-- 1) Profiles: explicit WITH CHECK prevents changing row ownership (id).
DROP POLICY IF EXISTS "own profile update" ON public.profiles;
CREATE POLICY "own profile update" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 2) Attempts: lock down INSERT/UPDATE policies and enforce server-owned columns.
DROP POLICY IF EXISTS "own attempts insert" ON public.attempts;
CREATE POLICY "own attempts insert" ON public.attempts
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND submitted_at IS NULL
    AND score IS NULL
    AND total_marks IS NULL
    AND correct_count IS NULL
    AND time_taken_seconds IS NULL
    AND (
      EXISTS (SELECT 1 FROM public.papers p WHERE p.id = paper_id AND p.published = true)
      OR public.has_role(auth.uid(), 'admin')
    )
  );

DROP POLICY IF EXISTS "own attempts update" ON public.attempts;
CREATE POLICY "own attempts update" ON public.attempts
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id AND submitted_at IS NULL)
  WITH CHECK (auth.uid() = user_id AND submitted_at IS NULL);

-- Column-level privileges: only service_role (submitAttempt server fn) can write
-- score, total_marks, correct_count, time_taken_seconds, submitted_at, started_at,
-- paper_id, user_id, or negative_marking after creation.
REVOKE INSERT, UPDATE ON public.attempts FROM authenticated;
GRANT INSERT (paper_id, user_id, answers, exam_mode) ON public.attempts TO authenticated;
GRANT UPDATE (answers, question_times) ON public.attempts TO authenticated;

-- Authoritatively copy negative_marking from the paper when an attempt is inserted.
CREATE OR REPLACE FUNCTION public.enforce_attempt_defaults()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  paper_neg TEXT;
BEGIN
  IF auth.role() <> 'service_role' THEN
    SELECT p.negative_marking INTO paper_neg
    FROM public.papers p
    WHERE p.id = NEW.paper_id;

    NEW.negative_marking := COALESCE(paper_neg, 'none');
    NEW.submitted_at := NULL;
    NEW.score := NULL;
    NEW.total_marks := NULL;
    NEW.correct_count := NULL;
    NEW.time_taken_seconds := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_attempt_defaults ON public.attempts;
CREATE TRIGGER trg_enforce_attempt_defaults
  BEFORE INSERT ON public.attempts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_attempt_defaults();

REVOKE EXECUTE ON FUNCTION public.enforce_attempt_defaults() FROM PUBLIC, anon, authenticated;

-- 3) Restrict has_role() so callers cannot probe another user's admin status.
CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN _user_id IS NULL THEN false
    WHEN current_setting('role', true) = 'service_role' OR _user_id = auth.uid() THEN
      EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
    ELSE false
  END
$$;

REVOKE EXECUTE ON FUNCTION public.has_role(UUID, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(UUID, public.app_role) TO authenticated, service_role;

-- Trigger helper should not be directly callable over RPC.
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

-- 4) Prevent authenticated users from reading admin upload filenames on papers.
REVOKE SELECT ON public.papers FROM authenticated;
GRANT SELECT (
  id,
  title,
  subject,
  duration_minutes,
  published,
  created_by,
  created_at,
  negative_marking
) ON public.papers TO authenticated;
