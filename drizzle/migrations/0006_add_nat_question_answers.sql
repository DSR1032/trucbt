ALTER TABLE public.questions
  ADD COLUMN question_type text NOT NULL DEFAULT 'mcq',
  ADD COLUMN nat_answer_min numeric,
  ADD COLUMN nat_answer_max numeric;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_question_type_check
    CHECK (question_type IN ('mcq', 'nat')),
  ADD CONSTRAINT questions_nat_answer_range_check
    CHECK (
      question_type <> 'nat'
      OR (
        (nat_answer_min IS NULL AND nat_answer_max IS NULL)
        OR (
          nat_answer_min IS NOT NULL
          AND nat_answer_max IS NOT NULL
          AND nat_answer_min <= nat_answer_max
        )
      )
    );