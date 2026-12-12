-- Configurable negative marking per paper and exam/practice mode per attempt.
ALTER TABLE public.papers
  ADD COLUMN IF NOT EXISTS negative_marking TEXT NOT NULL DEFAULT 'none';

ALTER TABLE public.papers
  DROP CONSTRAINT IF EXISTS papers_negative_marking_check;
ALTER TABLE public.papers
  ADD CONSTRAINT papers_negative_marking_check
  CHECK (negative_marking IN ('none', 'one_third', 'one_fourth', 'one_half'));

ALTER TABLE public.attempts
  ALTER COLUMN score TYPE NUMERIC(8, 2) USING score::numeric,
  ALTER COLUMN total_marks TYPE NUMERIC(8, 2) USING total_marks::numeric,
  ADD COLUMN IF NOT EXISTS exam_mode TEXT NOT NULL DEFAULT 'exam',
  ADD COLUMN IF NOT EXISTS negative_marking TEXT NOT NULL DEFAULT 'none';

ALTER TABLE public.attempts
  DROP CONSTRAINT IF EXISTS attempts_exam_mode_check;
ALTER TABLE public.attempts
  ADD CONSTRAINT attempts_exam_mode_check
  CHECK (exam_mode IN ('exam', 'practice'));

ALTER TABLE public.attempts
  DROP CONSTRAINT IF EXISTS attempts_negative_marking_check;
ALTER TABLE public.attempts
  ADD CONSTRAINT attempts_negative_marking_check
  CHECK (negative_marking IN ('none', 'one_third', 'one_fourth', 'one_half'));
