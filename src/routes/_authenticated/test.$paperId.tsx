import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Calculator } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { MathText } from "@/components/MathText";
import { PageViewer } from "@/components/PageViewer";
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
import { getExamQuestions, submitAttempt, type ExamQuestion } from "@/lib/exam.functions";
import { formatDuration, OPTION_LETTERS, splitFigureNotice } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/test/$paperId")({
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

type AttemptRow = { id: string; started_at: string; answers: Record<string, number> };

function TestRunner() {
  const { paperId } = Route.useParams();
  const { role, user } = useSession();
  const navigate = useNavigate();
  const loadQuestions = useServerFn(getExamQuestions);
  const submit = useServerFn(submitAttempt);

  const [attempt, setAttempt] = useState<AttemptRow | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const [visited, setVisited] = useState<Record<string, boolean>>({});
  const [current, setCurrent] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const submittedRef = useRef(false);
  const latestAnswersRef = useRef<Record<string, number>>({});
  const [viewerOpen, setViewerOpen] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);

  const { data: paper } = useQuery({
    queryKey: ["exam-paper", paperId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("papers")
        .select("id, title, subject, duration_minutes")
        .eq("id", paperId)
        .single();
      if (error) throw error;
      return data;
    },
  });

  const { data: questionData } = useQuery({
    queryKey: ["exam-questions", paperId],
    queryFn: () => loadQuestions({ data: { paperId } }),
  });

  const questions: ExamQuestion[] = useMemo(() => questionData?.questions ?? [], [questionData]);

  // Start (or resume) an attempt.
  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      const { data: existing } = await supabase
        .from("attempts")
        .select("id, started_at, answers")
        .eq("paper_id", paperId)
        .eq("user_id", user.id)
        .is("submitted_at", null)
        .order("started_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!active) return;

      if (existing) {
        const row = {
          id: existing.id,
          started_at: existing.started_at,
          answers: (existing.answers as Record<string, number>) ?? {},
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

      const { data: created, error } = await supabase
        .from("attempts")
        .insert({ paper_id: paperId, user_id: user.id })
        .select("id, started_at, answers")
        .single();
      if (error) {
        toast.error(error.message);
        return;
      }
      if (!active) return;
      const initialAnswers = latestAnswersRef.current;
      setAttempt({ id: created.id, started_at: created.started_at, answers: initialAnswers });
      if (Object.keys(initialAnswers).length > 0) {
        void supabase.from("attempts").update({ answers: initialAnswers }).eq("id", created.id);
      }
    })();
    return () => {
      active = false;
    };
  }, [paperId, user]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const deadline = useMemo(() => {
    if (!attempt || !paper) return null;
    return new Date(attempt.started_at).getTime() + paper.duration_minutes * 60_000;
  }, [attempt, paper]);

  const secondsLeft = deadline ? Math.max(0, Math.floor((deadline - now) / 1000)) : null;

  const handleSubmit = useCallback(
    async (auto = false) => {
      if (!attempt || submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      try {
        await submit({ data: { attemptId: attempt.id, answers } });
        if (auto) toast.info("Time is up — your test was submitted.");
        navigate({ to: "/results/$attemptId", params: { attemptId: attempt.id } });
      } catch (error) {
        submittedRef.current = false;
        toast.error(error instanceof Error ? error.message : "Could not submit the test.");
      } finally {
        setSubmitting(false);
      }
    },
    [answers, attempt, navigate, submit],
  );

  useEffect(() => {
    if (secondsLeft === 0 && attempt && !submittedRef.current) void handleSubmit(true);
  }, [secondsLeft, attempt, handleSubmit]);

  async function persistAnswers(next: Record<string, number>) {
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

  const question = questions[current];
  const currentQuestionId = question?.id;
  useEffect(() => {
    if (!currentQuestionId) return;
    setVisited((prev) => (prev[currentQuestionId] ? prev : { ...prev, [currentQuestionId]: true }));
  }, [currentQuestionId]);

  const { cleanText, figureNotice } = useMemo(
    () => splitFigureNotice(question?.text ?? ""),
    [question?.text],
  );
  const answeredCount = Object.keys(answers).length;
  const markedCount = Object.values(marked).filter(Boolean).length;
  const unvisitedCount = useMemo(
    () =>
      questions.filter((q) => !visited[q.id] && answers[q.id] === undefined && !marked[q.id])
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
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-5 sm:py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="label-eyebrow">Student mode · Test runner</p>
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
              <p className="label-eyebrow">Time remaining</p>
              <p
                className={
                  secondsLeft !== null && secondsLeft < 60
                    ? "font-mono text-2xl font-semibold tabular-nums text-destructive"
                    : "font-mono text-2xl font-semibold tabular-nums"
                }
              >
                {secondsLeft === null ? "--:--" : formatDuration(secondsLeft)}
              </p>
            </div>
          </div>
        </div>

        {questions.length === 0 ? (
          <div className="panel mt-6 p-8 text-sm text-muted-foreground">Loading questions…</div>
        ) : (
          <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_280px]">
            <div className="panel min-w-0 p-4 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-muted-foreground">
                  Question {current + 1} / {questions.length}
                </span>
                <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent">
                  {question?.marks ?? 1} mark{(question?.marks ?? 1) > 1 ? "s" : ""}
                </span>
              </div>

              <div className="mt-5 max-w-[60ch] break-words font-serif text-base leading-relaxed sm:text-lg">
                <MathText text={cleanText} />
              </div>
              {figureNotice ? (
                <div className="mt-3 rounded-lg border border-accent/30 bg-accent-soft px-3 py-2 text-xs text-foreground">
                  <span className="font-mono uppercase tracking-wider text-accent">Figure:</span>{" "}
                  {figureNotice}. Open <strong className="font-medium">View original page</strong>{" "}
                  below to inspect it.
                </div>
              ) : null}
              <Button
                variant={figureNotice ? "secondary" : "outline"}
                size="sm"
                className={figureNotice ? "mt-3 border border-accent/40" : "mt-3"}
                onClick={() => setViewerOpen(true)}
              >
                View original page{question?.source_page ? ` (p. ${question.source_page})` : ""}
              </Button>
              {viewerOpen ? (
                <PageViewer
                  key={question?.id}
                  paperId={paperId}
                  initialPage={question?.source_page ?? null}
                  onClose={() => setViewerOpen(false)}
                />
              ) : null}

              <div className="mt-6 space-y-2.5">
                {(question?.options ?? []).map((option, index) => {
                  const selected = question && answers[question.id] === index;
                  return (
                    <button
                      key={index}
                      type="button"
                      aria-pressed={Boolean(selected)}
                      onClick={() => question && chooseOption(question.id, index)}
                      className={
                        selected
                          ? "flex w-full min-w-0 items-center gap-3 rounded-lg border border-accent bg-accent-soft px-3.5 py-3 text-left sm:px-4"
                          : "flex w-full min-w-0 items-center gap-3 rounded-lg border border-border bg-background px-3.5 py-3 text-left transition-colors hover:bg-secondary sm:px-4"
                      }
                    >
                      <span
                        className={
                          selected
                            ? "grid size-6 shrink-0 place-items-center rounded-full bg-accent font-mono text-xs text-accent-foreground"
                            : "grid size-6 shrink-0 place-items-center rounded-full border border-border font-mono text-xs text-muted-foreground"
                        }
                      >
                        {OPTION_LETTERS[index]}
                      </span>
                      <span className="min-w-0 flex-1 break-words text-sm">
                        <MathText text={option} />
                      </span>
                    </button>
                  );
                })}
                {(question?.options.length ?? 0) === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    This question has no options yet — ask your admin to finish reviewing the paper.
                  </p>
                ) : null}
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
                    disabled={!question || answers[question.id] === undefined}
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

            <aside className="panel h-fit min-w-0 p-4 lg:sticky lg:top-20">
              <div className="flex items-center justify-between">
                <span className="label-eyebrow">Palette</span>
                <span className="font-mono text-xs tabular-nums">
                  {answeredCount}/{questions.length}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-5 gap-2">
                {questions.map((q, index) => {
                  const isCurrent = index === current;
                  const isAnswered = answers[q.id] !== undefined;
                  const isMarked = marked[q.id];
                  const className = isCurrent
                    ? "bg-primary text-primary-foreground"
                    : isMarked
                      ? "bg-warning text-warning-foreground"
                      : isAnswered
                        ? "bg-accent text-accent-foreground"
                        : "border border-border text-muted-foreground";
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrent(index)}
                      className={`relative grid aspect-square place-items-center rounded-md font-mono text-xs ${className}`}
                    >
                      {index + 1}
                      {isMarked && isAnswered && !isCurrent ? (
                        <span
                          className="absolute right-1 top-1 size-1.5 rounded-full bg-accent"
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 space-y-1.5 border-t border-border pt-4 text-[11px] text-muted-foreground">
                <div className="flex items-center gap-2">
                  <span className="size-3 rounded-sm bg-accent" /> Answered ({answeredCount})
                </div>
                <div className="flex items-center gap-2">
                  <span className="size-3 rounded-sm bg-warning" /> Marked ({markedCount})
                </div>
                <div className="flex items-center gap-2">
                  <span className="size-3 rounded-sm border border-border" /> Unvisited (
                  {unvisitedCount})
                </div>
              </div>

              <Button
                variant="destructive"
                className="mt-5 w-full"
                disabled={submitting || !attempt}
                onClick={() => setSubmitOpen(true)}
              >
                {submitting ? "Submitting…" : "Submit exam"}
              </Button>
            </aside>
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
