ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS correct_indices integer[];

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_question_type_check,
  ADD CONSTRAINT questions_question_type_check
    CHECK (question_type IN ('mcq', 'msq', 'nat'));

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_msq_answer_check,
  ADD CONSTRAINT questions_msq_answer_check
    CHECK (
      question_type <> 'msq'
      OR correct_indices IS NULL
      OR cardinality(correct_indices) >= 1
    );
