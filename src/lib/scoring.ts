export type NegativeMarkingMode = "none" | "one_third" | "one_fourth" | "one_half";
export type ExamMode = "exam" | "practice";
export type QuestionType = "mcq" | "msq" | "nat";
export type ExamAnswer = number | number[] | string;

export function normalizeQuestionType(value: string | null | undefined): QuestionType {
  if (value === "nat") return "nat";
  if (value === "msq") return "msq";
  return "mcq";
}

/** Deduplicates, validates (non-negative integers), and sorts option indices ascending. */
export function normalizeOptionIndices(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  const unique = new Set<number>();
  for (const item of value) {
    if (typeof item === "number" && Number.isInteger(item) && item >= 0) {
      unique.add(item);
    }
  }
  if (unique.size === 0) return null;
  return Array.from(unique).sort((a, b) => a - b);
}

/** Toggles an option index in an MSQ answer array and returns the sorted array (or undefined if empty). */
export function toggleAnswerIndex(
  current: ExamAnswer | undefined,
  optionIndex: number,
): number[] | undefined {
  const next = new Set<number>(normalizeOptionIndices(current) ?? []);
  if (next.has(optionIndex)) {
    next.delete(optionIndex);
  } else {
    next.add(optionIndex);
  }
  if (next.size === 0) return undefined;
  return Array.from(next).sort((a, b) => a - b);
}

/** True when the given answer counts as an answered response (non-empty array/string or number). */
export function isAnsweredValue(value: ExamAnswer | null | undefined): boolean {
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return (normalizeOptionIndices(value)?.length ?? 0) > 0;
  return false;
}

const INDEX_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function formatOptionIndexList(
  indices: ReadonlyArray<number> | null | undefined,
): string | null {
  const normalized = normalizeOptionIndices(indices);
  if (!normalized) return null;
  return normalized.map((i) => INDEX_LETTERS[i] ?? String(i + 1)).join(", ");
}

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
  correct_indices?: number[] | null;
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
  if (question.question_type === "msq") {
    return normalizeOptionIndices(question.correct_indices) !== null;
  }
  return question.correct_index !== null;
}

function areOptionIndexSetsEqual(a: number[] | null, b: number[] | null): boolean {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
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
    const givenAnswer: ExamAnswer | null =
      typeof given === "number" || typeof given === "string"
        ? given
        : Array.isArray(given)
          ? normalizeOptionIndices(given)
          : null;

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

    if (givenAnswer === null || !isAnsweredValue(givenAnswer)) {
      unansweredCount += 1;
      resultsByQuestionId[question.id] = {
        questionId: question.id,
        outcome: "unanswered",
        givenAnswer: null,
        earnedMarks: 0,
      };
      continue;
    }

    const qType = question.question_type ?? "mcq";
    const isNat = qType === "nat";
    const isMsq = qType === "msq";
    const numericAnswer = isNat ? parseNumericAnswer(givenAnswer) : null;
    const isCorrect = isNat
      ? numericAnswer !== null &&
        numericAnswer >= (question.nat_answer_min as number) &&
        numericAnswer <= (question.nat_answer_max as number)
      : isMsq
        ? areOptionIndexSetsEqual(
            normalizeOptionIndices(Array.isArray(givenAnswer) ? givenAnswer : [givenAnswer]),
            normalizeOptionIndices(question.correct_indices),
          )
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
    // GATE scoring rule: neither NAT nor MSQ incurs negative marking.
    const penalty = isNat || isMsq ? 0 : question.marks * penaltyRatio;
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
