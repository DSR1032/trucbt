export type NegativeMarkingMode = "none" | "one_third" | "one_fourth" | "one_half";
export type ExamMode = "exam" | "practice";
export type QuestionType = "mcq" | "nat";
export type ExamAnswer = number | string;

export const NEGATIVE_MARKING_OPTIONS: Array<{
  value: NegativeMarkingMode;
  label: string;
  shortLabel: string;
}> = [
  { value: "none", label: "No negative marking", shortLabel: "No negative marking" },
  { value: "one_third", label: "−1/3 mark per wrong answer (GATE)", shortLabel: "−1/3 wrong" },
  { value: "one_fourth", label: "−1/4 mark per wrong answer", shortLabel: "−1/4 wrong" },
  { value: "one_half", label: "−1/2 mark per wrong answer", shortLabel: "−1/2 wrong" },
];

export function normalizeNegativeMarking(value: string | null | undefined): NegativeMarkingMode {
  if (value === "one_third" || value === "one_fourth" || value === "one_half") return value;
  return "none";
}

export function normalizeExamMode(value: string | null | undefined): ExamMode {
  return value === "practice" ? "practice" : "exam";
}

export function negativeMarkingRatio(mode: NegativeMarkingMode): number {
  switch (mode) {
    case "one_third":
      return 1 / 3;
    case "one_fourth":
      return 0.25;
    case "one_half":
      return 0.5;
    case "none":
      return 0;
  }
}

export function getNegativeMarkingLabel(mode: NegativeMarkingMode, short = false): string {
  const option = NEGATIVE_MARKING_OPTIONS.find((item) => item.value === mode);
  if (!option) return "No negative marking";
  return short ? option.shortLabel : option.label;
}

export function roundScore(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatScore(value: number): string {
  const rounded = roundScore(value);
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, "");
}

/** True when Supabase/PostgREST reports an unmigrated column (`0004` not yet applied). */
export function isMissingColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  const msg = error.message ?? "";
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    /column .* does not exist/i.test(msg) ||
    /could not find .* column/i.test(msg)
  );
}

/** True when `attempts.score` is still INTEGER in Postgres (`0004` not yet applied). */
export function isIntegerColumnError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  return (
    error.code === "22P02" && /invalid input syntax for type integer/i.test(error.message ?? "")
  );
}

export type GradableQuestion = {
  id: string;
  marks: number;
  correct_index: number | null;
  question_type?: QuestionType | null;
  nat_answer_min?: number | null;
  nat_answer_max?: number | null;
};

export type QuestionOutcome = "correct" | "incorrect" | "unanswered" | "ungraded";

export type GradedQuestionResult = {
  questionId: string;
  outcome: QuestionOutcome;
  givenAnswer: ExamAnswer | null;
  earnedMarks: number;
};

export type ExamScoreBreakdown = {
  netScore: number;
  positiveMarks: number;
  negativeMarksDeducted: number;
  totalMarks: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  ungradedCount: number;
  resultsByQuestionId: Record<string, GradedQuestionResult>;
};

const NAT_NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export function isValidNatAnswerString(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return NAT_NUMBER_PATTERN.test(trimmed) && Number.isFinite(Number(trimmed));
}

export function formatNatRange(
  min: number | null | undefined,
  max: number | null | undefined,
): string | null {
  if (typeof min !== "number" || !Number.isFinite(min)) return null;
  if (typeof max !== "number" || !Number.isFinite(max) || min > max) return null;
  return min === max ? String(min) : `${min} to ${max}`;
}

export function normalizeNatRangeForSave(
  min: number | null | undefined,
  max: number | null | undefined,
): { min: number | null; max: number | null; valid: boolean } {
  const validMin = typeof min === "number" && Number.isFinite(min) ? min : null;
  const validMax = typeof max === "number" && Number.isFinite(max) ? max : null;
  if (validMin === null && validMax === null) {
    return { min: null, max: null, valid: true };
  }
  const resolvedMin = validMin ?? validMax;
  const resolvedMax = validMax ?? validMin;
  if (resolvedMin === null || resolvedMax === null || resolvedMin > resolvedMax) {
    return { min: resolvedMin, max: resolvedMax, valid: false };
  }
  return { min: resolvedMin, max: resolvedMax, valid: true };
}

export function hasGradingKey(question: GradableQuestion): boolean {
  if (question.question_type === "nat") {
    const min = question.nat_answer_min;
    const max = question.nat_answer_max;
    return (
      typeof min === "number" &&
      Number.isFinite(min) &&
      typeof max === "number" &&
      Number.isFinite(max) &&
      min <= max
    );
  }
  return question.correct_index !== null;
}

function parseNumericAnswer(answer: ExamAnswer | undefined): number | null {
  if (typeof answer === "number") return Number.isFinite(answer) ? answer : null;
  if (typeof answer !== "string" || !answer.trim()) return null;
  const parsed = Number(answer);
  return Number.isFinite(parsed) ? parsed : null;
}

export function gradeQuestions(params: {
  questions: GradableQuestion[];
  answers: Record<string, ExamAnswer>;
  negativeMarking: NegativeMarkingMode;
  examMode: ExamMode;
}): ExamScoreBreakdown {
  const { questions, answers, negativeMarking, examMode } = params;
  const penaltyRatio = examMode === "practice" ? 0 : negativeMarkingRatio(negativeMarking);

  let positiveRaw = 0;
  let penaltyRaw = 0;
  let totalMarks = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unansweredCount = 0;
  let ungradedCount = 0;
  const resultsByQuestionId: Record<string, GradedQuestionResult> = {};

  for (const question of questions) {
    totalMarks += question.marks;
    const given = answers[question.id];
    const givenAnswer = typeof given === "number" || typeof given === "string" ? given : null;

    if (!hasGradingKey(question)) {
      ungradedCount += 1;
      resultsByQuestionId[question.id] = {
        questionId: question.id,
        outcome: "ungraded",
        givenAnswer,
        earnedMarks: 0,
      };
      continue;
    }

    if (givenAnswer === null || (typeof givenAnswer === "string" && !givenAnswer.trim())) {
      unansweredCount += 1;
      resultsByQuestionId[question.id] = {
        questionId: question.id,
        outcome: "unanswered",
        givenAnswer: null,
        earnedMarks: 0,
      };
      continue;
    }

    const isNat = question.question_type === "nat";
    const numericAnswer = isNat ? parseNumericAnswer(givenAnswer) : null;
    const isCorrect = isNat
      ? numericAnswer !== null &&
        numericAnswer >= (question.nat_answer_min as number) &&
        numericAnswer <= (question.nat_answer_max as number)
      : typeof givenAnswer === "number" && givenAnswer === question.correct_index;

    if (isCorrect) {
      correctCount += 1;
      positiveRaw += question.marks;
      resultsByQuestionId[question.id] = {
        questionId: question.id,
        outcome: "correct",
        givenAnswer,
        earnedMarks: roundScore(question.marks),
      };
      continue;
    }

    incorrectCount += 1;
    const penalty = isNat ? 0 : question.marks * penaltyRatio;
    penaltyRaw += penalty;
    resultsByQuestionId[question.id] = {
      questionId: question.id,
      outcome: "incorrect",
      givenAnswer,
      earnedMarks: penalty > 0 ? -roundScore(penalty) : 0,
    };
  }

  return {
    netScore: roundScore(positiveRaw - penaltyRaw),
    positiveMarks: roundScore(positiveRaw),
    negativeMarksDeducted: roundScore(penaltyRaw),
    totalMarks: roundScore(totalMarks),
    correctCount,
    incorrectCount,
    unansweredCount,
    ungradedCount,
    resultsByQuestionId,
  };
}
