import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Calculator, Check } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { FormattedOptionText, FormattedQuestion } from "@/components/FormattedQuestion";
import { NatAnswerInput } from "@/components/NatAnswerInput";
import { PageViewer } from "@/components/PageViewer";
import { QuestionPalette } from "@/components/QuestionPalette";
import { ScientificCalculator } from "@/components/ScientificCalculator";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  loadLocalQuestionTimes,
  sanitizeQuestionTimes,
  saveLocalQuestionTimes,
} from "@/lib/analytics";
import { getExamQuestions, submitAttempt, type ExamQuestion } from "@/lib/exam.functions";
import { formatDuration, OPTION_LETTERS } from "@/lib/format";
import {
  getNegativeMarkingLabel,
  isAnsweredValue,
  isMissingColumnError,
  isValidNatAnswerString,
  normalizeExamMode,
  normalizeNegativeMarking,
  normalizeOptionIndices,
  toggleAnswerIndex,
  type ExamAnswer,
  type ExamMode,
  type NegativeMarkingMode,
} from "@/lib/scoring";

export const Route = createFileRoute("/_authenticated/test/$paperId")({
  validateSearch: (search: Record<string, unknown>): { mode?: ExamMode } =>
    search["mode"] === "practice" ? { mode: "practice" } : {},
  head: () => ({
    meta: [
      { title: "Test in progress — TruCBT" },
      {
        name: "description",
        content: "Timed computer-based test with a question palette and autosave.",
      },
      { property: "og:title", content: "Test in progress — TruCBT" },
      {
        property: "og:description",
        content: "Timed computer-based test with a question palette and autosave.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TestRunner,
});

type AttemptRow = {
  id: string;
  started_at: string;
  answers: Record<string, ExamAnswer>;
  examMode: ExamMode;
  negativeMarking: NegativeMarkingMode;
};

function TestRunner() {
  const { paperId } = Route.useParams();
  const search = Route.useSearch();
  const requestedMode: ExamMode = search.mode === "practice" ? "practice" : "exam";
  const { role, user } = useSession();
  const navigate = useNavigate();
  const loadQuestions = useServerFn(getExamQuestions);
  const submit = useServerFn(submitAttempt);

  const [attempt, setAttempt] = useState<AttemptRow | null>(null);
  const [answers, setAnswers] = useState<Record<string, ExamAnswer>>({});
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const [visited, setVisited] = useState<Record<string, boolean>>({});
  const [current, setCurrent] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const submittedRef = useRef(false);
  const latestAnswersRef = useRef<Record<string, ExamAnswer>>({});
  const questionMsRef = useRef<Record<string, number>>({});
  const activeQuestionTimerRef = useRef<{ questionId: string; startedAtMs: number } | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);

  const { data: questionData, error: questionError } = useQuery({
    queryKey: ["exam-questions", paperId],
    queryFn: () => loadQuestions({ data: { paperId } }),
  });

  const paper = questionData?.paper;
  const rawQuestions = questionData?.questions;
  const questions: ExamQuestion[] = useMemo(() => rawQuestions ?? [], [rawQuestions]);

  // Start (or resume) an attempt once paper metadata is loaded.
  useEffect(() => {
    if (!user || !paper) return;
    let active = true;
    (async () => {
      let existing: {
        id: string;
        started_at: string;
        answers: unknown;
        exam_mode?: string | null;
        negative_marking?: string | null;
      } | null = null;

      const { data: fullExisting, error: existingErr } = await supabase
        .from("attempts")
        .select("id, started_at, answers, exam_mode, negative_marking")
        .eq("paper_id", paperId)
        .eq("user_id", user.id)
        .is("submitted_at", null)
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existingErr && isMissingColumnError(existingErr)) {
        const { data: fallbackExisting } = await supabase
          .from("attempts")
          .select("id, started_at, answers")
          .eq("paper_id", paperId)
          .eq("user_id", user.id)
          .is("submitted_at", null)
          .order("started_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        existing = fallbackExisting;
      } else {
        existing = fullExisting;
      }

      if (!active) return;

      if (existing) {
        const existingMode = normalizeExamMode(existing.exam_mode ?? requestedMode);
        const row: AttemptRow = {
          id: existing.id,
          started_at: existing.started_at,
          answers: (existing.answers as Record<string, ExamAnswer>) ?? {},
          examMode: existingMode,
          negativeMarking:
            existing.negative_marking && existing.negative_marking !== "none"
              ? normalizeNegativeMarking(existing.negative_marking)
              : paper.negativeMarking,
        };
        setAttempt(row);
        if (Object.keys(latestAnswersRef.current).length === 0) {
          latestAnswersRef.current = row.answers;
          setAnswers(row.answers);
        } else {
          void supabase
            .from("attempts")
            .update({ answers: latestAnswersRef.current })
            .eq("id", row.id);
        }
        return;
      }

      let created: { id: string; started_at: string } | null = null;
      const { data: fullCreated, error } = await supabase
        .from("attempts")
        .insert({
          paper_id: paperId,
          user_id: user.id,
          exam_mode: requestedMode,
          negative_marking: paper.negativeMarking,
        })
        .select("id, started_at")
        .single();

      if (error && isMissingColumnError(error)) {
        const { data: fallbackCreated, error: fallbackErr } = await supabase
          .from("attempts")
          .insert({ paper_id: paperId, user_id: user.id })
          .select("id, started_at")
          .single();
        if (fallbackErr) {
          toast.error(fallbackErr.message);
          return;
        }
        if (requestedMode === "practice") {
          toast.info(
            "Live DB is missing exam_mode (migration 0004). Session stays untimed here until you leave or submit.",
          );
        }
        created = fallbackCreated;
      } else if (error) {
        toast.error(error.message);
        return;
      } else {
        created = fullCreated;
      }

      if (!active || !created) return;
      const initialAnswers = latestAnswersRef.current;
      setAttempt({
        id: created.id,
        started_at: created.started_at,
        answers: initialAnswers,
        examMode: requestedMode,
        negativeMarking: paper.negativeMarking,
      });
      if (Object.keys(initialAnswers).length > 0) {
        void supabase.from("attempts").update({ answers: initialAnswers }).eq("id", created.id);
      }
    })();
    return () => {
      active = false;
    };
  }, [paper, paperId, requestedMode, user]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const activeMode = attempt?.examMode ?? requestedMode;
  const activeNegativeMarking = attempt?.negativeMarking ?? paper?.negativeMarking ?? "none";

  const deadline = useMemo(() => {
    if (!attempt || !paper || activeMode === "practice") return null;
    return new Date(attempt.started_at).getTime() + paper.duration_minutes * 60_000;
  }, [activeMode, attempt, paper]);

  const secondsLeft = deadline ? Math.max(0, Math.floor((deadline - now) / 1000)) : null;
  const elapsedSeconds = attempt
    ? Math.max(0, Math.floor((now - new Date(attempt.started_at).getTime()) / 1000))
    : 0;

  const buildQuestionTimesSeconds = useCallback(() => {
    const raw: Record<string, number> = {};
    for (const [id, ms] of Object.entries(questionMsRef.current)) {
      raw[id] = Math.round(ms / 1000);
    }
    return sanitizeQuestionTimes(raw);
  }, []);

  const flushActiveQuestionElapsed = useCallback(() => {
    const active = activeQuestionTimerRef.current;
    if (!active) return;
    const elapsedMs = Math.max(0, Date.now() - active.startedAtMs);
    questionMsRef.current[active.questionId] =
      (questionMsRef.current[active.questionId] ?? 0) + elapsedMs;
    activeQuestionTimerRef.current = null;
  }, []);

  const attemptId = attempt?.id;
  useEffect(() => {
    if (!attemptId) return;
    const saved = loadLocalQuestionTimes(attemptId);
    for (const [id, seconds] of Object.entries(saved)) {
      if (questionMsRef.current[id] === undefined) {
        questionMsRef.current[id] = seconds * 1000;
      }
    }
  }, [attemptId]);

  const handleSubmit = useCallback(
    async (auto = false) => {
      if (!attempt || submittedRef.current) return;
      flushActiveQuestionElapsed();
      const questionTimes = buildQuestionTimesSeconds();
      saveLocalQuestionTimes(attempt.id, questionTimes);
      submittedRef.current = true;
      setSubmitting(true);
      try {
        const sanitizedAnswers: Record<string, ExamAnswer> = {};
        for (const [qId, val] of Object.entries(answers)) {
          if (typeof val === "number") {
            sanitizedAnswers[qId] = val;
          } else if (Array.isArray(val)) {
            const normalized = normalizeOptionIndices(val);
            if (normalized) sanitizedAnswers[qId] = normalized;
          } else if (typeof val === "string" && isValidNatAnswerString(val)) {
            sanitizedAnswers[qId] = val.trim();
          }
        }
        await submit({
          data: {
            attemptId: attempt.id,
            answers: sanitizedAnswers,
            examMode: attempt.examMode,
            questionTimes,
          },
        });
        if (auto) toast.info("Time is up — your test was submitted.");
        navigate({ to: "/results/$attemptId", params: { attemptId: attempt.id } });
      } catch (error) {
        submittedRef.current = false;
        const activeQuestion = questions[current]?.id;
        if (activeQuestion && document.visibilityState !== "hidden") {
          activeQuestionTimerRef.current = {
            questionId: activeQuestion,
            startedAtMs: Date.now(),
          };
        }
        toast.error(error instanceof Error ? error.message : "Could not submit the test.");
      } finally {
        setSubmitting(false);
      }
    },
    [
      answers,
      attempt,
      buildQuestionTimesSeconds,
      current,
      flushActiveQuestionElapsed,
      navigate,
      questions,
      submit,
    ],
  );

  useEffect(() => {
    if (activeMode === "exam" && secondsLeft === 0 && attempt && !submittedRef.current) {
      void handleSubmit(true);
    }
  }, [activeMode, secondsLeft, attempt, handleSubmit]);

  async function persistAnswers(next: Record<string, ExamAnswer>) {
    latestAnswersRef.current = next;
    setAnswers(next);
    if (!attempt) return;
    const { error } = await supabase
      .from("attempts")
      .update({ answers: next })
      .eq("id", attempt.id);
    if (error) {
      toast.error("Could not save your response. Please try again.");
    }
  }

  async function clearOption(questionId: string) {
    if (answers[questionId] === undefined) return;
    const next = { ...answers };
    delete next[questionId];
    await persistAnswers(next);
  }

  async function chooseOption(questionId: string, optionIndex: number) {
    if (answers[questionId] === optionIndex) {
      await clearOption(questionId);
      return;
    }
    await persistAnswers({ ...answers, [questionId]: optionIndex });
  }

  async function toggleMsqOption(questionId: string, optionIndex: number) {
    const nextSelected = toggleAnswerIndex(answers[questionId], optionIndex);
    if (!nextSelected) {
      await clearOption(questionId);
      return;
    }
    await persistAnswers({ ...answers, [questionId]: nextSelected });
  }

  function updateNatDraft(questionId: string, raw: string) {
    const trimmed = raw.trim();
    const next = { ...answers };
    if (!trimmed) {
      delete next[questionId];
    } else {
      next[questionId] = raw;
    }
    latestAnswersRef.current = next;
    setAnswers(next);
  }

  async function flushNatAnswer(questionId: string) {
    if (!attempt) return;
    const val = latestAnswersRef.current[questionId];
    if (typeof val === "string" && !isValidNatAnswerString(val)) return;
    const { error } = await supabase
      .from("attempts")
      .update({ answers: latestAnswersRef.current })
      .eq("id", attempt.id);
    if (error) {
      toast.error("Could not save your response. Please try again.");
    }
  }

  const question = questions[current];
  const currentQuestionId = question?.id;
  useEffect(() => {
    if (!currentQuestionId) return;
    setVisited((prev) => (prev[currentQuestionId] ? prev : { ...prev, [currentQuestionId]: true }));
  }, [currentQuestionId]);

  useEffect(() => {
    if (!attemptId || !currentQuestionId || submittedRef.current) return;

    const startSegment = () => {
      if (submittedRef.current || document.visibilityState === "hidden") return;
      if (!activeQuestionTimerRef.current) {
        activeQuestionTimerRef.current = {
          questionId: currentQuestionId,
          startedAtMs: Date.now(),
        };
      }
    };

    const pauseAndPersist = () => {
      flushActiveQuestionElapsed();
      saveLocalQuestionTimes(attemptId, buildQuestionTimesSeconds());
    };

    startSegment();

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        pauseAndPersist();
      } else {
        startSegment();
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", pauseAndPersist);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", pauseAndPersist);
      pauseAndPersist();
    };
  }, [attemptId, buildQuestionTimesSeconds, currentQuestionId, flushActiveQuestionElapsed]);

  const answeredCount = useMemo(
    () => questions.filter((q) => isAnsweredValue(answers[q.id])).length,
    [answers, questions],
  );
  const markedCount = Object.values(marked).filter(Boolean).length;
  const unvisitedCount = useMemo(
    () =>
      questions.filter((q) => !visited[q.id] && !isAnsweredValue(answers[q.id]) && !marked[q.id])
        .length,
    [answers, marked, questions, visited],
  );
  const unansweredCount = Math.max(0, questions.length - answeredCount);

  if (role === "admin") {
    // Admins can preview, but this surface is built for students.
  }

  return (
    <div className="min-h-screen bg-background">
      <AppHeader role={role} email={user?.email} />
      <main className="mx-auto max-w-6xl px-4 pt-6 pb-24 sm:px-5 sm:pt-8 lg:py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="label-eyebrow">
              {activeMode === "practice"
                ? "Practice mode · Untimed · No negative marking"
                : `Exam mode · ${getNegativeMarkingLabel(activeNegativeMarking, true)}`}
            </p>
            <h1 className="mt-1 break-words font-serif text-2xl tracking-tight">
              {paper?.title ?? "Test"}
            </h1>
          </div>
          <div className="ml-auto flex items-center gap-3 sm:gap-4">
            <Button
              type="button"
              variant={calcOpen ? "secondary" : "outline"}
              size="sm"
              onClick={() => setCalcOpen((open) => !open)}
              aria-expanded={calcOpen}
            >
              <Calculator aria-hidden="true" />
              Calculator
            </Button>
            <div className="text-right">
              <p className="label-eyebrow">
                {activeMode === "practice" ? "Elapsed time" : "Time remaining"}
              </p>
              <p
                className={
                  activeMode === "exam" && secondsLeft !== null && secondsLeft < 60
                    ? "font-mono text-2xl font-semibold tabular-nums text-destructive"
                    : "font-mono text-2xl font-semibold tabular-nums"
                }
              >
                {activeMode === "practice"
                  ? formatDuration(elapsedSeconds)
                  : secondsLeft === null
                    ? "--:--"
                    : formatDuration(secondsLeft)}
              </p>
            </div>
          </div>
        </div>

        {paper && !paper.published ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning-soft/50 px-4 py-2.5 text-xs">
            <span>
              <strong className="font-medium text-foreground">Draft preview</strong> — this paper is
              not published to students yet.
            </span>
            <Button asChild size="sm" variant="outline">
              <Link to="/papers/$paperId" params={{ paperId }}>
                Back to paper review
              </Link>
            </Button>
          </div>
        ) : null}

        {questionError ? (
          <div className="panel mt-6 space-y-3 p-6 text-sm">
            <p className="text-destructive">
              {questionError instanceof Error
                ? questionError.message
                : "This paper is not available."}
            </p>
            <Button asChild size="sm" variant="outline">
              <Link to="/library">Back to library</Link>
            </Button>
          </div>
        ) : questions.length === 0 ? (
          <div className="panel mt-6 p-8 text-sm text-muted-foreground">Loading questions…</div>
        ) : (
          <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_280px]">
            <div className="panel min-w-0 p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-muted-foreground">
                  Question {current + 1} / {questions.length}
                </span>
                <div className="flex items-center gap-2">
                  {question?.questionType === "msq" ? (
                    <span className="shrink-0 rounded-full border border-border bg-secondary px-2.5 py-1 font-mono text-[11px] font-medium text-foreground">
                      MSQ · Select all that apply
                    </span>
                  ) : question?.questionType === "nat" ? (
                    <span className="shrink-0 rounded-full border border-border bg-secondary px-2.5 py-1 font-mono text-[11px] font-medium text-foreground">
                      NAT · No negative marks
                    </span>
                  ) : null}
                  <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent">
                    {question?.marks ?? 1} mark{(question?.marks ?? 1) > 1 ? "s" : ""}
                  </span>
                </div>
              </div>

              <div className="mt-5">
                <FormattedQuestion
                  text={question?.text ?? ""}
                  options={question?.options ?? []}
                  sourcePage={question?.source_page ?? null}
                  onOpenOriginalPage={() => setViewerOpen(true)}
                />
              </div>
              {viewerOpen ? (
                <PageViewer
                  key={question?.id}
                  paperId={paperId}
                  initialPage={question?.source_page ?? null}
                  onClose={() => setViewerOpen(false)}
                />
              ) : null}

              <div className="mt-6 space-y-2.5">
                {question?.questionType === "nat" ? (
                  <NatAnswerInput
                    id={`nat-${question.id}`}
                    value={
                      typeof answers[question.id] === "string" ? String(answers[question.id]) : ""
                    }
                    onChange={(nextVal) => updateNatDraft(question.id, nextVal)}
                    onBlur={() => void flushNatAnswer(question.id)}
                  />
                ) : (
                  <>
                    {question?.questionType === "msq" ? (
                      <p className="text-xs text-muted-foreground">
                        One or more options may be correct. No negative marks apply to MSQ
                        questions.
                      </p>
                    ) : null}
                    {(question?.options ?? []).map((option, index) => {
                      const isMsq = question?.questionType === "msq";
                      const selectedIndices = isMsq
                        ? (normalizeOptionIndices(answers[question.id]) ?? [])
                        : [];
                      const selected = isMsq
                        ? selectedIndices.includes(index)
                        : Boolean(question && answers[question.id] === index);
                      return (
                        <button
                          key={index}
                          type="button"
                          role={isMsq ? "checkbox" : undefined}
                          aria-checked={isMsq ? selected : undefined}
                          aria-pressed={!isMsq ? selected : undefined}
                          onClick={() => {
                            if (!question) return;
                            if (isMsq) {
                              void toggleMsqOption(question.id, index);
                            } else {
                              void chooseOption(question.id, index);
                            }
                          }}
                          className={
                            selected
                              ? "flex w-full min-w-0 items-center gap-3 rounded-lg border border-accent bg-accent-soft px-3.5 py-3 text-left sm:px-4"
                              : "flex w-full min-w-0 items-center gap-3 rounded-lg border border-border bg-background px-3.5 py-3 text-left transition-colors hover:bg-secondary sm:px-4"
                          }
                        >
                          <span
                            className={
                              selected
                                ? `grid size-6 shrink-0 place-items-center ${isMsq ? "rounded-md" : "rounded-full"} bg-accent font-mono text-xs text-accent-foreground`
                                : `grid size-6 shrink-0 place-items-center ${isMsq ? "rounded-md" : "rounded-full"} border border-border font-mono text-xs text-muted-foreground`
                            }
                          >
                            {isMsq && selected ? (
                              <Check className="size-3.5" aria-hidden="true" />
                            ) : (
                              OPTION_LETTERS[index]
                            )}
                          </span>
                          <span className="min-w-0 flex-1 break-words text-sm">
                            <FormattedOptionText option={option} />
                          </span>
                        </button>
                      );
                    })}
                    {(question?.options.length ?? 0) === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        This question has no options yet — ask your admin to finish reviewing the
                        paper.
                      </p>
                    ) : null}
                  </>
                )}
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-5">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={current === 0}
                    onClick={() => setCurrent((c) => Math.max(0, c - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={!question || !isAnsweredValue(answers[question.id])}
                    onClick={() => question && void clearOption(question.id)}
                  >
                    Clear response
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      question && setMarked((m) => ({ ...m, [question.id]: !m[question.id] }))
                    }
                  >
                    {question && marked[question.id] ? "Unmark" : "Mark for review"}
                  </Button>
                  <Button
                    size="sm"
                    disabled={current >= questions.length - 1}
                    onClick={() => setCurrent((c) => Math.min(questions.length - 1, c + 1))}
                  >
                    Next question
                  </Button>
                </div>
              </div>
            </div>

            <QuestionPalette
              questions={questions}
              current={current}
              answers={answers}
              marked={marked}
              answeredCount={answeredCount}
              markedCount={markedCount}
              unvisitedCount={unvisitedCount}
              onSelectQuestion={setCurrent}
              onSubmitClick={() => setSubmitOpen(true)}
              submitLabel={submitting ? "Submitting…" : "Submit exam"}
              submitDisabled={submitting || !attempt}
            />
          </div>
        )}
      </main>
      {calcOpen ? <ScientificCalculator onClose={() => setCalcOpen(false)} /> : null}

      <AlertDialog open={submitOpen} onOpenChange={setSubmitOpen}>
        <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Submit exam?</AlertDialogTitle>
            <AlertDialogDescription>
              Once submitted, your answers are locked and graded immediately.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-secondary/40 p-3 text-center">
            <div>
              <p className="font-mono text-lg font-semibold tabular-nums">{answeredCount}</p>
              <p className="font-mono text-[11px] text-muted-foreground">Answered</p>
            </div>
            <div>
              <p className="font-mono text-lg font-semibold tabular-nums">{markedCount}</p>
              <p className="font-mono text-[11px] text-muted-foreground">Marked</p>
            </div>
            <div>
              <p className="font-mono text-lg font-semibold tabular-nums">{unansweredCount}</p>
              <p className="font-mono text-[11px] text-muted-foreground">Unanswered</p>
            </div>
          </div>
          {unansweredCount > 0 ? (
            <p className="text-xs text-muted-foreground">
              {unansweredCount} unanswered question{unansweredCount === 1 ? "" : "s"} will receive 0
              marks.
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>Continue test</AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={() => {
                setSubmitOpen(false);
                void handleSubmit(false);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {submitting ? "Submitting…" : "Yes, submit exam"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
