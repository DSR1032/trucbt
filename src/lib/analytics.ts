import {
  isAnsweredValue,
  type ExamAnswer,
  type ExamMode,
  type QuestionOutcome,
} from "@/lib/scoring";

export type AnalyticsAttemptInput = {
  id: string;
  paperTitle: string;
  subject: string | null;
  score: number;
  totalMarks: number;
  correctCount: number;
  answeredCount: number;
  timeTakenSeconds: number;
  submittedAt: string;
  examMode: ExamMode;
};

export type AttemptTrendPoint = {
  attemptId: string;
  attemptLabel: string;
  paperTitle: string;
  shortDate: string;
  score: number;
  totalMarks: number;
  scorePct: number;
  accuracyPct: number;
  answeredCount: number;
  correctCount: number;
  timeTakenSeconds: number;
  avgSecondsPerQuestion: number | null;
  examMode: ExamMode;
};

export type StudentAnalyticsSummary = {
  testsCompleted: number;
  examCount: number;
  practiceCount: number;
  averageScorePct: number;
  bestScorePct: number;
  overallAccuracyPct: number;
  totalCorrect: number;
  totalAnswered: number;
  totalTimeSeconds: number;
  avgSecondsPerAnswered: number | null;
  trend: AttemptTrendPoint[];
};

const MAX_QUESTION_SECONDS = 86_400;

export function sanitizeQuestionTimes(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof val !== "number" || !Number.isFinite(val)) continue;
    const clamped = Math.max(0, Math.min(MAX_QUESTION_SECONDS, Math.round(val)));
    if (clamped > 0) out[key] = clamped;
  }
  return out;
}

export function countAnsweredQuestions(answers: unknown): number {
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return 0;
  let count = 0;
  for (const val of Object.values(answers)) {
    if (isAnsweredValue(val as ExamAnswer)) count += 1;
  }
  return count;
}

function formatShortChartDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
}

export function buildStudentAnalytics(
  attempts: ReadonlyArray<AnalyticsAttemptInput>,
): StudentAnalyticsSummary {
  const chronological = [...attempts].sort(
    (a, b) => new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime(),
  );

  let examCount = 0;
  let practiceCount = 0;
  let scorePctSum = 0;
  let scorePctCount = 0;
  let bestScorePct = 0;
  let totalCorrect = 0;
  let totalAnswered = 0;
  let totalTimeSeconds = 0;

  const trend: AttemptTrendPoint[] = chronological.map((attempt, index) => {
    if (attempt.examMode === "practice") practiceCount += 1;
    else examCount += 1;

    const rawPct =
      attempt.totalMarks > 0 ? Math.round((attempt.score / attempt.totalMarks) * 100) : 0;
    const scorePct = Math.max(0, Math.min(100, rawPct));
    if (attempt.totalMarks > 0) {
      scorePctSum += scorePct;
      scorePctCount += 1;
      if (scorePct > bestScorePct) bestScorePct = scorePct;
    }

    const accuracyPct =
      attempt.answeredCount > 0
        ? Math.max(
            0,
            Math.min(100, Math.round((attempt.correctCount / attempt.answeredCount) * 100)),
          )
        : 0;

    totalCorrect += attempt.correctCount;
    totalAnswered += attempt.answeredCount;
    totalTimeSeconds += Math.max(0, attempt.timeTakenSeconds);

    const avgSecondsPerQuestion =
      attempt.answeredCount > 0
        ? Math.round(attempt.timeTakenSeconds / attempt.answeredCount)
        : null;

    return {
      attemptId: attempt.id,
      attemptLabel: `#${index + 1}`,
      paperTitle: attempt.paperTitle,
      shortDate: formatShortChartDate(attempt.submittedAt),
      score: attempt.score,
      totalMarks: attempt.totalMarks,
      scorePct,
      accuracyPct,
      answeredCount: attempt.answeredCount,
      correctCount: attempt.correctCount,
      timeTakenSeconds: Math.max(0, attempt.timeTakenSeconds),
      avgSecondsPerQuestion,
      examMode: attempt.examMode,
    };
  });

  const averageScorePct = scorePctCount > 0 ? Math.round(scorePctSum / scorePctCount) : 0;
  const overallAccuracyPct =
    totalAnswered > 0
      ? Math.max(0, Math.min(100, Math.round((totalCorrect / totalAnswered) * 100)))
      : 0;
  const avgSecondsPerAnswered =
    totalAnswered > 0 ? Math.round(totalTimeSeconds / totalAnswered) : null;

  return {
    testsCompleted: chronological.length,
    examCount,
    practiceCount,
    averageScorePct,
    bestScorePct,
    overallAccuracyPct,
    totalCorrect,
    totalAnswered,
    totalTimeSeconds,
    avgSecondsPerAnswered,
    trend,
  };
}

export type QuestionTimingStat = {
  position: number;
  seconds: number;
  outcome: QuestionOutcome;
};

export type AttemptTimingSummary = {
  trackedCount: number;
  totalTrackedSeconds: number;
  avgSeconds: number;
  fastest: QuestionTimingStat | null;
  slowest: QuestionTimingStat | null;
};

export function summarizeAttemptQuestionTimings(
  items: ReadonlyArray<{
    position: number;
    timeSpentSeconds: number | null;
    outcome: QuestionOutcome;
  }>,
): AttemptTimingSummary {
  let trackedCount = 0;
  let totalTrackedSeconds = 0;
  let fastest: QuestionTimingStat | null = null;
  let slowest: QuestionTimingStat | null = null;

  for (const item of items) {
    const secs = item.timeSpentSeconds;
    if (secs === null || secs <= 0) continue;
    trackedCount += 1;
    totalTrackedSeconds += secs;
    const stat: QuestionTimingStat = {
      position: item.position,
      seconds: secs,
      outcome: item.outcome,
    };
    if (!fastest || secs < fastest.seconds) fastest = stat;
    if (!slowest || secs > slowest.seconds) slowest = stat;
  }

  return {
    trackedCount,
    totalTrackedSeconds,
    avgSeconds: trackedCount > 0 ? Math.round(totalTrackedSeconds / trackedCount) : 0,
    fastest,
    slowest,
  };
}

const QTIMES_STORAGE_PREFIX = "trucbt:qtimes:";

/** Reads client-side per-question elapsed seconds fallback when DB column 0005 is unavailable. */
export function loadLocalQuestionTimes(attemptId: string): Record<string, number> {
  if (!attemptId || typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(`${QTIMES_STORAGE_PREFIX}${attemptId}`);
    if (!raw) return {};
    return sanitizeQuestionTimes(JSON.parse(raw));
  } catch {
    return {};
  }
}

/** Persists sanitized per-question elapsed seconds locally for the current browser session. */
export function saveLocalQuestionTimes(
  attemptId: string,
  questionTimes: Record<string, number>,
): void {
  if (!attemptId || typeof window === "undefined") return;
  try {
    const clean = sanitizeQuestionTimes(questionTimes);
    window.localStorage.setItem(`${QTIMES_STORAGE_PREFIX}${attemptId}`, JSON.stringify(clean));
  } catch {
    // Ignore storage quota or privacy-mode restrictions.
  }
}
