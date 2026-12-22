import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Clock, X } from "lucide-react";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { FormattedOptionText, FormattedQuestion } from "@/components/FormattedQuestion";
import { NatResultComparison } from "@/components/NatAnswerInput";
import { PageViewer } from "@/components/PageViewer";
import { Button } from "@/components/ui/button";
import { loadLocalQuestionTimes, summarizeAttemptQuestionTimings } from "@/lib/analytics";
import { getAttemptReview } from "@/lib/exam.functions";
import { formatDuration, OPTION_LETTERS } from "@/lib/format";
import {
  formatScore,
  getNegativeMarkingLabel,
  normalizeOptionIndices,
  type QuestionOutcome,
} from "@/lib/scoring";

export const Route = createFileRoute("/_authenticated/results/$attemptId")({
  head: () => ({
    meta: [
      { title: "Result — TruCBT" },
      {
        name: "description",
        content: "Your score, accuracy, time taken, and question-by-question solution review.",
      },
      { property: "og:title", content: "Result — TruCBT" },
      {
        property: "og:description",
        content: "Your score, accuracy, time taken, and question-by-question solution review.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ResultsPage,
});

type OutcomeFilter = "all" | QuestionOutcome;

function ResultsPage() {
  const { attemptId } = Route.useParams();
  const { role, user } = useSession();
  const loadReview = useServerFn(getAttemptReview);
  const [filter, setFilter] = useState<OutcomeFilter>("all");
  const [viewerPage, setViewerPage] = useState<number | null | undefined>(undefined);
  const [localTimes, setLocalTimes] = useState<Record<string, number>>({});

  useEffect(() => {
    setLocalTimes(loadLocalQuestionTimes(attemptId));
  }, [attemptId]);

  const {
    data: review,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["attempt-review", attemptId],
    queryFn: () => loadReview({ data: { attemptId } }),
  });

  const itemsWithTiming = useMemo(
    () =>
      (review?.items ?? []).map((item) => ({
        ...item,
        timeSpentSeconds: item.timeSpentSeconds ?? localTimes[item.id] ?? null,
      })),
    [localTimes, review?.items],
  );

  const filteredItems = useMemo(() => {
    if (filter === "all") return itemsWithTiming;
    return itemsWithTiming.filter((item) => item.outcome === filter);
  }, [filter, itemsWithTiming]);

  const timingSummary = useMemo(
    () => summarizeAttemptQuestionTimings(itemsWithTiming),
    [itemsWithTiming],
  );

  const summary = review?.summary;
  const attempt = review?.attempt;
  const paper = review?.paper;

  const attemptedCount = (summary?.correctCount ?? 0) + (summary?.incorrectCount ?? 0);
  const accuracy =
    attemptedCount > 0 ? Math.round(((summary?.correctCount ?? 0) / attemptedCount) * 100) : 0;
  const scorePct =
    summary && summary.totalMarks > 0
      ? Math.max(0, Math.min(100, Math.round((summary.netScore / summary.totalMarks) * 100)))
      : 0;

  return (
    <div className="min-h-screen bg-background">
      <AppHeader role={role} email={user?.email} />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-5 sm:py-10">
        <p className="label-eyebrow">
          {attempt
            ? `Results · ${
                attempt.examMode === "practice"
                  ? "Practice mode · No negative marking"
                  : `Exam mode · ${getNegativeMarkingLabel(attempt.negativeMarking, true)}`
              }`
            : "Results · Summary"}
        </p>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">
          {isLoading ? "Loading…" : paper ? `Attempt complete — ${paper.title}` : "Attempt summary"}
        </h1>

        {error ? (
          <div className="panel mt-6 p-6 text-sm text-destructive">
            {error instanceof Error ? error.message : "Could not load attempt review."}
          </div>
        ) : null}

        {review && summary && attempt && paper ? (
          <>
            <div className="mt-7 grid gap-4 md:grid-cols-3">
              <div className="panel min-w-0 p-5">
                <p className="label-eyebrow">Net score</p>
                <p className="mt-2 font-mono text-4xl font-semibold tabular-nums">
                  {formatScore(summary.netScore)}
                  <span className="text-lg text-muted-foreground">
                    /{formatScore(summary.totalMarks)}
                  </span>
                </p>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary">
                  <div className="h-full bg-accent" style={{ width: `${scorePct}%` }} />
                </div>
                <p className="mt-2.5 text-xs text-muted-foreground">
                  +{formatScore(summary.positiveMarks)} earned
                  {summary.negativeMarksDeducted > 0
                    ? ` · −${formatScore(summary.negativeMarksDeducted)} penalty`
                    : ""}
                </p>
              </div>

              <div className="panel min-w-0 p-5">
                <p className="label-eyebrow">Accuracy</p>
                <p className="mt-2 font-mono text-4xl font-semibold tabular-nums">
                  {accuracy}
                  <span className="text-lg text-muted-foreground">%</span>
                </p>
                <p className="mt-3 text-xs text-muted-foreground">
                  {summary.correctCount} correct · {summary.incorrectCount} wrong ·{" "}
                  {summary.unansweredCount} skipped
                  {summary.ungradedCount > 0 ? ` · ${summary.ungradedCount} ungraded` : ""}
                </p>
              </div>

              <div className="panel min-w-0 p-5">
                <p className="label-eyebrow">Time taken</p>
                <p className="mt-2 font-mono text-4xl font-semibold tabular-nums">
                  {formatDuration(attempt.timeTakenSeconds)}
                </p>
                <p className="mt-3 text-xs text-muted-foreground">
                  {attempt.examMode === "practice"
                    ? "Untimed practice"
                    : `of ${paper.durationMinutes}:00 allotted`}
                </p>
                {timingSummary.trackedCount > 0 ? (
                  <p className="mt-1.5 font-mono text-[11px] text-muted-foreground">
                    Avg {formatDuration(timingSummary.avgSeconds)} / Q
                    {timingSummary.slowest
                      ? ` · Slowest Q${timingSummary.slowest.position} (${formatDuration(timingSummary.slowest.seconds)})`
                      : ""}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <Button asChild>
                <Link to="/library">Back to library</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/dashboard">Back to dashboard</Link>
              </Button>
            </div>

            <section className="mt-10">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="label-eyebrow">Question breakdown</p>
                  <h2 className="mt-1 font-serif text-2xl tracking-tight">Solution review</h2>
                </div>
                <div
                  role="group"
                  aria-label="Filter questions by outcome"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {(
                    [
                      { key: "all", label: `All (${review.items.length})` },
                      { key: "incorrect", label: `Incorrect (${summary.incorrectCount})` },
                      { key: "unanswered", label: `Skipped (${summary.unansweredCount})` },
                      { key: "correct", label: `Correct (${summary.correctCount})` },
                      ...(summary.ungradedCount > 0
                        ? [{ key: "ungraded" as const, label: `No key (${summary.ungradedCount})` }]
                        : []),
                    ] as const
                  ).map((tab) => (
                    <Button
                      key={tab.key}
                      type="button"
                      size="sm"
                      variant={filter === tab.key ? "secondary" : "ghost"}
                      onClick={() => setFilter(tab.key)}
                    >
                      {tab.label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="mt-5 space-y-4">
                {filteredItems.length === 0 ? (
                  <div className="panel p-6 text-sm text-muted-foreground">
                    No questions match this filter.
                  </div>
                ) : (
                  filteredItems.map((item) => {
                    const badge =
                      item.outcome === "correct"
                        ? {
                            label: `Correct (+${formatScore(item.earnedMarks)})`,
                            cls: "bg-accent-soft text-accent",
                          }
                        : item.outcome === "incorrect"
                          ? {
                              label:
                                item.earnedMarks < 0
                                  ? `Incorrect (${formatScore(item.earnedMarks)})`
                                  : "Incorrect (0)",
                              cls: "bg-destructive-soft text-destructive",
                            }
                          : item.outcome === "ungraded"
                            ? { label: "No answer key", cls: "bg-warning-soft text-warning" }
                            : { label: "Skipped (0)", cls: "bg-secondary text-muted-foreground" };

                    return (
                      <article key={item.id} className="panel min-w-0 p-4 sm:p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-muted-foreground">
                              Q{item.position}
                            </span>
                            <span className="font-mono text-[11px] text-muted-foreground">
                              · {item.marks} mark{item.marks > 1 ? "s" : ""}
                            </span>
                            {item.questionType === "msq" ? (
                              <span className="rounded-full border border-border bg-secondary px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-foreground">
                                MSQ
                              </span>
                            ) : item.questionType === "nat" ? (
                              <span className="rounded-full border border-border bg-secondary px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-foreground">
                                NAT
                              </span>
                            ) : null}
                            {item.timeSpentSeconds !== null && item.timeSpentSeconds > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/50 px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                                <Clock className="size-3" aria-hidden="true" />
                                {formatDuration(item.timeSpentSeconds)}
                              </span>
                            ) : null}
                          </div>
                          <span
                            className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </div>

                        <div className="mt-3">
                          <FormattedQuestion
                            text={item.text}
                            options={item.options}
                            sourcePage={item.source_page}
                            onOpenOriginalPage={
                              item.source_page ? () => setViewerPage(item.source_page) : undefined
                            }
                            compact
                          />
                        </div>

                        <div className="mt-4 space-y-2">
                          {item.questionType === "nat" ? (
                            <NatResultComparison
                              givenAnswer={item.givenAnswer}
                              natAnswerMin={item.natAnswerMin}
                              natAnswerMax={item.natAnswerMax}
                            />
                          ) : (
                            item.options.map((option, index) => {
                              const isMsq = item.questionType === "msq";
                              const selectedIndices = isMsq
                                ? (normalizeOptionIndices(item.givenAnswer) ?? [])
                                : typeof item.givenAnswer === "number"
                                  ? [item.givenAnswer]
                                  : [];
                              const correctIndices = isMsq
                                ? (normalizeOptionIndices(item.correctIndices) ?? [])
                                : item.correctIndex !== null
                                  ? [item.correctIndex]
                                  : [];
                              const isSelected = selectedIndices.includes(index);
                              const isCorrect = correctIndices.includes(index);
                              const hasKey = correctIndices.length > 0;
                              const isWrongChoice = isSelected && hasKey && !isCorrect;

                              const containerClass = isCorrect
                                ? "border-accent bg-accent-soft"
                                : isWrongChoice
                                  ? "border-destructive bg-destructive-soft"
                                  : isSelected
                                    ? "border-primary bg-secondary/60"
                                    : "border-border bg-background";

                              const letterClass = isCorrect
                                ? "bg-accent text-accent-foreground"
                                : isWrongChoice
                                  ? "bg-destructive text-destructive-foreground"
                                  : "border border-border text-muted-foreground";

                              return (
                                <div
                                  key={index}
                                  className={`flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-sm ${containerClass}`}
                                >
                                  <div className="flex min-w-0 flex-1 items-center gap-3">
                                    <span
                                      className={`grid size-6 shrink-0 place-items-center ${isMsq ? "rounded-md" : "rounded-full"} font-mono text-xs ${letterClass}`}
                                    >
                                      {isCorrect ? (
                                        <Check className="size-3.5" aria-hidden="true" />
                                      ) : isWrongChoice ? (
                                        <X className="size-3.5" aria-hidden="true" />
                                      ) : (
                                        OPTION_LETTERS[index]
                                      )}
                                    </span>
                                    <span className="min-w-0 flex-1 break-words">
                                      <FormattedOptionText option={option} />
                                    </span>
                                  </div>
                                  {isCorrect && isSelected ? (
                                    <span className="font-mono text-[11px] font-medium text-accent">
                                      Your answer · Correct
                                    </span>
                                  ) : isCorrect ? (
                                    <span className="font-mono text-[11px] font-medium text-accent">
                                      Correct answer
                                    </span>
                                  ) : isWrongChoice ? (
                                    <span className="font-mono text-[11px] font-medium text-destructive">
                                      Your answer
                                    </span>
                                  ) : isSelected ? (
                                    <span className="font-mono text-[11px] text-muted-foreground">
                                      Your answer
                                    </span>
                                  ) : null}
                                </div>
                              );
                            })
                          )}
                        </div>
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          </>
        ) : null}
      </main>

      {viewerPage !== undefined && paper ? (
        <PageViewer
          key={String(viewerPage)}
          paperId={paper.id}
          initialPage={viewerPage}
          onClose={() => setViewerPage(undefined)}
        />
      ) : null}
    </div>
  );
}
