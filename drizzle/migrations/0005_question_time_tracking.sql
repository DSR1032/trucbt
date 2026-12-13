-- Per-question elapsed seconds recorded during attempts.
ALTER TABLE public.attempts
  ADD COLUMN IF NOT EXISTS question_times JSONB NOT NULL DEFAULT '{}'::jsonb;
