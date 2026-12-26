import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Check, Flag, RotateCcw, X } from "lucide-react";
import { FormattedOptionText, FormattedQuestion } from "@/components/FormattedQuestion";
import { Button } from "@/components/ui/button";
import { parseStructuredCbt } from "@/lib/cbt-parse";
import { formatDuration, OPTION_LETTERS } from "@/lib/format";
import {
  hasQuickTestAnswerKey,
  SAMPLE_QUICK_TEST_HTML,
  toQuickTestQuestions,
  type QuickTestQuestion,
} from "@/lib/quick-test";
import { formatScore, gradeQuestions, type ExamAnswer } from "@/lib/scoring";
import { cn } from "@/lib/utils";

const SAMPLE_DURATION_SECONDS = 180;

function pickSampleQuestions(): QuickTestQuestion[] {
  const parsed = parseStructuredCbt(SAMPLE_QUICK_TEST_HTML);
  if (!parsed) return [];
  const keyed = toQuickTestQuestions(parsed).filter(hasQuickTestAnswerKey);
  if (keyed.length <= 3) return keyed;

  const preferredPatterns = [/eigenvalue/i, /op-amp/i, /shannon/i];
  const chosen: QuickTestQuestion[] = [];
  for (const pattern of preferredPatterns) {
    const match = keyed.find((q) => pattern.test(q.text) && !chosen.includes(q));
    if (match) chosen.push(match);
  }
  for (const q of keyed) {
    if (chosen.length >= 3) break;
    if (!chosen.includes(q)) chosen.push(q);
  }
  return chosen.slice(0, 3);
}

/** Swiss-style odometer clock that only rolls the digits that actually changed. */
function OdometerClock({ seconds, isLowTime }: { seconds: number; isLowTime: boolean }) {
  const formatted = formatDuration(seconds);
  const prevRef = useRef(formatted);
  const prev = prevRef.current;

  useEffect(() => {
    prevRef.current = formatted;
  }, [formatted]);

  return (
    <span
      className={cn(
        "desk-odo rounded-md border border-border bg-background px-2 py-0.5 font-mono text-xs font-medium transition-colors duration-200",
        isLowTime ? "border-destructive/50 text-destructive" : "text-foreground",
      )}
      aria-label={`Sample timer ${formatted}`}
    >
      {formatted.split("").map((char, index) => {
        if (char === ":") {
          return (
            <span
              key={`sep-${index}`}
              aria-hidden="true"
              className="px-[1px] text-muted-foreground"
            >
              :
            </span>
          );
        }
        const changed = char !== prev[index];
        return (
          <span key={`slot-${index}`} className="desk-odo-slot" aria-hidden="true">
            <span
              key={changed ? `${index}-${char}` : `static-${index}`}
              className="desk-odo-digit"
              data-rolling={changed ? "true" : undefined}
            >
              {char}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** Interactive 3-question exam desk preview sourced from the built-in GATE EC sample. */
export function LandingSampleCard() {
  const questions = useMemo(() => pickSampleQuestions(), []);
  const [current, setCurrent] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [answers, setAnswers] = useState<Record<string, ExamAnswer>>({});
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const [checked, setChecked] = useState(false);
  const [started, setStarted] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(SAMPLE_DURATION_SECONDS);

  const innerRef = useRef<HTMLDivElement | null>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);

  // Measure the question body so switching between a tall matrix question and a shorter one glides cleanly.
  useEffect(() => {
    const el = innerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setMeasuredHeight(Math.ceil(entry.contentRect.height));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [questions.length]);

  useEffect(() => {
    if (!started || checked || remainingSeconds <= 0) return;
    const id = window.setInterval(() => {
      setRemainingSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [started, checked, remainingSeconds]);

  const breakdown = useMemo(() => {
    if (!checked) return null;
    return gradeQuestions({
      questions: questions.map((q) => ({
        id: q.id,
        marks: q.marks,
        correct_index: q.correctIndex,
        correct_indices: q.correctIndices,
        question_type: q.questionType,
        nat_answer_min: q.natAnswerMin,
        nat_answer_max: q.natAnswerMax,
      })),
      answers,
      negativeMarking: "one_third",
      examMode: "exam",
    });
  }, [answers, checked, questions]);

  const activeQuestion = questions[current];
  if (!activeQuestion) return null;

  const selectedIndex =
    typeof answers[activeQuestion.id] === "number" ? answers[activeQuestion.id] : null;
  const isMarked = Boolean(marked[activeQuestion.id]);
  const answeredCount = questions.filter((q) => typeof answers[q.id] === "number").length;
  const markedCount = questions.filter((q) => Boolean(marked[q.id])).length;
  const isLowTime = started && !checked && remainingSeconds <= 30;
  const activeResult = breakdown?.resultsByQuestionId[activeQuestion.id];
  const progressRatio = questions.length > 0 ? answeredCount / questions.length : 0;

  function handleSelectOption(index: number) {
    if (checked || !activeQuestion) return;
    setStarted(true);
    setAnswers((prev) => {
      if (prev[activeQuestion.id] === index) {
        const next = { ...prev };
        delete next[activeQuestion.id];
        return next;
      }
      return { ...prev, [activeQuestion.id]: index };
    });
  }

  function handleToggleMark() {
    if (checked || !activeQuestion) return;
    setStarted(true);
    setMarked((prev) => ({
      ...prev,
      [activeQuestion.id]: !prev[activeQuestion.id],
    }));
  }

  function handleSelectQuestion(index: number) {
    if (index === current || index < 0 || index >= questions.length) return;
    setDirection(index > current ? 1 : -1);
    setCurrent(index);
    if (!checked) setStarted(true);
  }

  function handleCheck() {
    setStarted(true);
    setChecked(true);
  }

  function handleReset() {
    setDirection(-1);
    setCurrent(0);
    setAnswers({});
    setMarked({});
    setChecked(false);
    setStarted(false);
    setRemainingSeconds(SAMPLE_DURATION_SECONDS);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;

    const key = event.key.toLowerCase();
    if (key === "arrowright" && current < questions.length - 1) {
      event.preventDefault();
      handleSelectQuestion(current + 1);
      return;
    }
    if (key === "arrowleft" && current > 0) {
      event.preventDefault();
      handleSelectQuestion(current - 1);
      return;
    }
    if (checked) return;

    if (key === "m") {
      event.preventDefault();
      handleToggleMark();
      return;
    }
    const letterIndex = ["a", "b", "c", "d"].indexOf(key);
    if (letterIndex !== -1 && activeQuestion && letterIndex < activeQuestion.options.length) {
      event.preventDefault();
      handleSelectOption(letterIndex);
    }
  }

  return (
    <div className="desk-enter desk-enter-delay-3 relative">
      {/* Stacked paper sheets underneath for quiet physical depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-4 -bottom-3 top-4 rounded-xl border border-border/75 bg-card/65"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-2 -bottom-1.5 top-2 rounded-xl border border-border/85 bg-card/85"
      />

      <section
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        aria-label="Interactive sample exam question"
        className="panel desk-paper-shadow relative flex flex-col overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="relative flex items-center justify-between gap-3 border-b border-border bg-secondary/35 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className={cn(
                "size-2 shrink-0 rounded-full transition-colors duration-200",
                checked
                  ? "bg-accent"
                  : isLowTime
                    ? "bg-destructive"
                    : started
                      ? "bg-accent"
                      : "bg-muted-foreground/45",
              )}
            />
            <span className="label-eyebrow truncate">Sample · GATE EC</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">
              {checked ? "Scored" : started ? "Live" : "Starts on click"}
            </span>
            <OdometerClock seconds={remainingSeconds} isLowTime={isLowTime} />
          </div>

          {/* Precision completion hairline (GPU transform only) */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 bottom-0 left-0 h-[2px] bg-border/50"
          >
            <div
              className="h-full origin-left bg-accent transition-transform duration-300"
              style={{
                transform: `scaleX(${checked ? 1 : progressRatio})`,
                transitionTimingFunction: "var(--desk-move-ease)",
              }}
            />
          </div>
        </div>

        <div
          className="desk-height-tween"
          style={measuredHeight !== null ? { height: `${measuredHeight}px` } : undefined}
        >
          <div ref={innerRef} className="px-4 py-4 sm:px-5 sm:py-5">
            <div
              key={activeQuestion.id}
              className={direction > 0 ? "desk-question-forward" : "desk-question-backward"}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  Q{current + 1} of {questions.length} · {activeQuestion.marks}{" "}
                  {activeQuestion.marks === 1 ? "mark" : "marks"}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">+1 / −⅓ wrong</span>
              </div>

              <div className="mt-3 text-foreground">
                <FormattedQuestion
                  text={activeQuestion.text}
                  options={activeQuestion.options}
                  compact
                  showPageControls={false}
                />
              </div>

              <div
                className="mt-4 space-y-2"
                role="group"
                aria-label={`Options for question ${current + 1}`}
              >
                {activeQuestion.options.map((option, index) => {
                  const letter = OPTION_LETTERS[index] ?? String(index + 1);
                  const isSelected = selectedIndex === index;
                  const isCorrectOption = checked && activeQuestion.correctIndex === index;
                  const isWrongSelected =
                    checked && isSelected && activeQuestion.correctIndex !== index;
                  const badgeState = isCorrectOption ? "check" : isWrongSelected ? "wrong" : "idle";

                  return (
                    <button
                      key={`${activeQuestion.id}-${index}`}
                      type="button"
                      disabled={checked}
                      aria-pressed={isSelected}
                      onClick={() => handleSelectOption(index)}
                      className={cn(
                        "desk-press group flex min-h-11 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-default",
                        isCorrectOption
                          ? "border-accent bg-accent-soft text-foreground"
                          : isWrongSelected
                            ? "border-destructive bg-destructive-soft text-foreground"
                            : isSelected
                              ? "border-accent bg-accent-soft/85 text-foreground"
                              : "border-border bg-background/60 text-foreground hover:border-foreground/30 hover:bg-secondary/50",
                      )}
                    >
                      <span
                        className={cn(
                          "desk-icon-swap size-6 shrink-0 rounded-md border font-mono text-xs font-medium transition-[border-color,background-color,color] duration-150",
                          isCorrectOption
                            ? "border-accent bg-accent text-accent-foreground"
                            : isWrongSelected
                              ? "border-destructive bg-destructive text-destructive-foreground"
                              : isSelected
                                ? "border-accent bg-accent text-accent-foreground"
                                : "border-border bg-card text-muted-foreground group-hover:border-foreground/35 group-hover:text-foreground",
                        )}
                        data-state={badgeState}
                      >
                        <span data-slot="idle">{letter}</span>
                        <span data-slot="check" aria-hidden="true">
                          <Check className="size-3.5" />
                        </span>
                        <span data-slot="wrong" aria-hidden="true">
                          <X className="size-3.5" />
                        </span>
                      </span>
                      <span className="min-w-0 flex-1 break-words leading-snug">
                        <FormattedOptionText option={option} />
                      </span>
                    </button>
                  );
                })}
              </div>

              {checked && activeResult ? (
                <p className="mt-3 font-mono text-[11px] text-muted-foreground">
                  {activeResult.outcome === "correct"
                    ? `Correct · +${formatScore(activeResult.earnedMarks)} mark`
                    : activeResult.outcome === "incorrect"
                      ? `Incorrect · ${formatScore(activeResult.earnedMarks)} mark (correct: ${OPTION_LETTERS[activeQuestion.correctIndex ?? 0]})`
                      : `Unanswered · 0 marks (correct: ${OPTION_LETTERS[activeQuestion.correctIndex ?? 0]})`}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        {breakdown ? (
          <div
            aria-live="polite"
            className="desk-score-in border-t border-border bg-accent-soft/45 px-4 py-3.5 sm:px-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-serif text-lg tracking-tight text-foreground">
                {breakdown.correctCount}/{questions.length} correct ·{" "}
                <span className="font-mono text-base font-medium tabular-nums">
                  {formatScore(breakdown.netScore)} / {formatScore(breakdown.totalMarks)}
                </span>
              </p>
              <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {breakdown.incorrectCount > 0
                  ? `−${formatScore(breakdown.negativeMarksDeducted)} penalty`
                  : markedCount > 0
                    ? `${markedCount} marked`
                    : "Clean sheet"}
              </p>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleReset}
                className="desk-press min-h-9"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                Reset sample
              </Button>
              <Button asChild size="sm" className="desk-press group min-h-9">
                <Link to="/quick-test">
                  Full Quick Test
                  <ArrowRight
                    className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Link>
              </Button>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-4 py-3 sm:px-5">
          {/* Palette with a sliding active tile indicator */}
          <div className="flex items-center gap-2">
            <div
              className="relative flex items-center gap-1.5"
              role="group"
              aria-label="Sample question palette"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "desk-sliding-indicator pointer-events-none absolute top-0 left-0 size-10 rounded-md transition-transform duration-200",
                  checked ? "ring-2 ring-primary ring-offset-1 ring-offset-card" : "bg-primary",
                )}
                style={{
                  transform: `translateX(${current * 46}px)`,
                  transitionTimingFunction: "var(--desk-move-ease)",
                }}
              />
              {questions.map((q, index) => {
                const isCurrent = index === current;
                const isAnswered = typeof answers[q.id] === "number";
                const isQMarked = Boolean(marked[q.id]);
                const outcome = breakdown?.resultsByQuestionId[q.id]?.outcome;
                const toneClass = checked
                  ? outcome === "correct"
                    ? "bg-accent text-accent-foreground"
                    : outcome === "incorrect"
                      ? "bg-destructive text-destructive-foreground"
                      : "border border-border bg-background text-muted-foreground"
                  : isCurrent
                    ? "text-primary-foreground"
                    : isQMarked
                      ? "bg-warning text-warning-foreground"
                      : isAnswered
                        ? "bg-accent text-accent-foreground"
                        : "border border-border bg-background text-muted-foreground hover:bg-secondary/60";

                return (
                  <button
                    key={q.id}
                    type="button"
                    aria-current={isCurrent ? "step" : undefined}
                    aria-label={[
                      `Question ${index + 1}`,
                      isCurrent ? "current" : null,
                      isAnswered ? "answered" : null,
                      isQMarked ? "marked for review" : null,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    onClick={() => handleSelectQuestion(index)}
                    className={cn(
                      "desk-press relative z-10 grid size-10 place-items-center rounded-md font-mono text-xs font-medium tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                      toneClass,
                    )}
                  >
                    {index + 1}
                    {isQMarked && isAnswered && !isCurrent && !checked ? (
                      <span
                        className="absolute right-1 top-1 size-1.5 rounded-full bg-accent"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
            {!checked ? (
              <span className="hidden font-mono text-[11px] text-muted-foreground tabular-nums sm:inline">
                {answeredCount}/{questions.length}
              </span>
            ) : null}
          </div>

          {!checked ? (
            <div className="flex items-center gap-1.5">
              {current > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleSelectQuestion(current - 1)}
                  aria-label="Previous question"
                  className="desk-press size-10 px-0"
                >
                  <ArrowLeft className="size-3.5" aria-hidden="true" />
                </Button>
              ) : null}
              <Button
                type="button"
                variant={isMarked ? "secondary" : "outline"}
                size="sm"
                onClick={handleToggleMark}
                aria-pressed={isMarked}
                className={cn(
                  "desk-press min-h-10",
                  isMarked ? "border border-warning/50 bg-warning-soft text-foreground" : "",
                )}
              >
                <Flag
                  className={cn(
                    "size-3.5 transition-colors duration-150",
                    isMarked ? "text-warning" : "",
                  )}
                  aria-hidden="true"
                />
                {isMarked ? "Marked" : "Mark"}
              </Button>
              {current < questions.length - 1 ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleSelectQuestion(current + 1)}
                  className="desk-press group min-h-10"
                >
                  Next
                  <ArrowRight
                    className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleCheck}
                  className="desk-press min-h-10"
                >
                  Check
                  <Check className="size-3.5" aria-hidden="true" />
                </Button>
              )}
            </div>
          ) : (
            <span className="font-mono text-[11px] text-muted-foreground">
              Tap 1–{questions.length} to review
            </span>
          )}
        </div>

        <div className="hidden items-center justify-between border-t border-border/60 bg-secondary/20 px-5 py-1.5 font-mono text-[10px] tracking-wide text-muted-foreground sm:flex">
          <span>Keys: A–D select · M mark · ← → step</span>
          <span>GATE marking</span>
        </div>
      </section>
    </div>
  );
}
