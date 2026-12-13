import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Calculator, Check, FileCode2, RotateCcw, Upload, X } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { MathText } from "@/components/MathText";
import { NegativeMarkingSelect } from "@/components/NegativeMarkingSelect";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useSession } from "@/hooks/useSession";
import { parseStructuredCbt, type StructuredCbt } from "@/lib/cbt-parse";
import { formatDuration, OPTION_LETTERS, splitFigureNotice } from "@/lib/format";
import {
  getGradableMarksTotal,
  SAMPLE_QUICK_TEST_HTML,
  scaleQuickTestMinutes,
  selectQuickTestQuestions,
  toQuickTestQuestions,
  type QuickTestQuestion,
  type QuickTestScope,
} from "@/lib/quick-test";
import {
  formatScore,
  getNegativeMarkingLabel,
  gradeQuestions,
  type ExamMode,
  type NegativeMarkingMode,
  type QuestionOutcome,
} from "@/lib/scoring";

export const Route = createFileRoute("/quick-test")({
  head: () => ({
    meta: [
      { title: "Quick Test — TruCBT" },
      {
        name: "description",
        content:
          "Run a local-only CBT quick test directly from a saved HTML question paper without signing in.",
      },
      { property: "og:title", content: "Quick Test — TruCBT" },
      {
        property: "og:description",
        content:
          "Run a local-only CBT quick test directly from a saved HTML question paper without signing in.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: QuickTestPage,
});

type QuickTestStage = "setup" | "running" | "results";
type ResultFilter = "all" | QuestionOutcome;

function PublicQuickTestHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:px-5">
        <Link to="/" className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-3">
          <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary font-mono text-xs font-semibold text-primary-foreground sm:size-8">
            TC
          </span>
          <span className="min-w-0 leading-none">
            <span className="block whitespace-nowrap text-sm font-semibold tracking-tight">
              TruCBT
            </span>
            <span className="label-eyebrow hidden whitespace-nowrap sm:block">
              Examination portal
            </span>
          </span>
        </Link>
        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-full bg-secondary px-2.5 py-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Guest quick test
          </span>
          <Button asChild size="sm" variant="outline">
            <Link to="/auth">Sign in</Link>
          </Button>
        </div>
      </div>
    </header>
  );
}

function LocalPageModal({
  title,
  page,
  image,
  onClose,
}: {
  title: string;
  page: number;
  image: string;
  onClose: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Original page ${page}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="panel flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="font-mono text-xs text-muted-foreground">
            {title} · Original page {page}
          </p>
          <Button type="button" size="sm" variant="ghost" onClick={onClose} aria-label="Close page">
            <X className="size-4" />
          </Button>
        </div>
        <div className="overflow-auto bg-secondary/30 p-3">
          <img
            src={image}
            alt={`Original question paper page ${page}`}
            className="mx-auto max-w-full rounded border border-border"
          />
        </div>
      </div>
    </div>
  );
}

function outcomeBadgeLabel(outcome: QuestionOutcome, earnedMarks: number): string {
  switch (outcome) {
    case "correct":
      return `Correct (+${formatScore(earnedMarks)})`;
    case "incorrect":
      return earnedMarks < 0 ? `Incorrect (${formatScore(earnedMarks)})` : "Incorrect (0)";
    case "unanswered":
      return "Skipped (0)";
    case "ungraded":
      return "Unknown key (not graded)";
  }
}

function outcomeBadgeClass(outcome: QuestionOutcome): string {
  switch (outcome) {
    case "correct":
      return "bg-accent-soft text-accent";
    case "incorrect":
      return "bg-destructive/10 text-destructive";
    case "unanswered":
      return "bg-secondary text-muted-foreground";
    case "ungraded":
      return "bg-warning-soft text-warning";
  }
}

function QuickTestPage() {
  const { session, role, user } = useSession();

  const [stage, setStage] = useState<QuickTestStage>("setup");
  const [dragging, setDragging] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pastedHtml, setPastedHtml] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [parsed, setParsed] = useState<StructuredCbt | null>(null);

  const [scope, setScope] = useState<QuickTestScope>("all");
  const [rangeStart, setRangeStart] = useState(1);
  const [rangeEnd, setRangeEnd] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [onlyWithKey, setOnlyWithKey] = useState(false);
  const [examMode, setExamMode] = useState<ExamMode>("exam");
  const [negativeMarking, setNegativeMarking] = useState<NegativeMarkingMode>("none");
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [durationTouched, setDurationTouched] = useState(false);

  const [sessionQuestions, setSessionQuestions] = useState<QuickTestQuestion[]>([]);
  const [activeMinutes, setActiveMinutes] = useState(30);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const [visited, setVisited] = useState<Record<string, boolean>>({});
  const [current, setCurrent] = useState(0);
  const [startedAt, setStartedAt] = useState(0);
  const [submittedElapsed, setSubmittedElapsed] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [calcOpen, setCalcOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [modalPage, setModalPage] = useState<number | null>(null);
  const [resultFilter, setResultFilter] = useState<ResultFilter>("all");
  const submittedRef = useRef(false);

  const allQuestions = useMemo(() => (parsed ? toQuickTestQuestions(parsed) : []), [parsed]);

  const selectedQuestions = useMemo(
    () =>
      selectQuickTestQuestions({
        questions: allQuestions,
        scope,
        rangeStart,
        rangeEnd,
        selectedIds,
        onlyWithKey,
      }),
    [allQuestions, onlyWithKey, rangeEnd, rangeStart, scope, selectedIds],
  );

  useEffect(() => {
    if (!parsed || durationTouched) return;
    setDurationMinutes(
      scaleQuickTestMinutes(
        parsed.durationMinutes,
        selectedQuestions.length || allQuestions.length,
        allQuestions.length,
      ),
    );
  }, [allQuestions.length, durationTouched, parsed, selectedQuestions.length]);

  function loadHtmlContent(html: string, label: string) {
    const result = parseStructuredCbt(html);
    if (!result) {
      setParseError(
        "No structured CBT questions (RAW or questions array) were found in that HTML file.",
      );
      return;
    }
    const items = toQuickTestQuestions(result);
    setParseError(null);
    setSourceLabel(label);
    setParsed(result);
    setScope("all");
    setRangeStart(1);
    setRangeEnd(items.length);
    setSelectedIds(new Set(items.map((q) => q.id)));
    setOnlyWithKey(false);
    setNegativeMarking(/gate/i.test(result.title) ? "one_third" : "none");
    setDurationTouched(false);
    setDurationMinutes(result.durationMinutes);
  }

  async function handleHtmlFile(file: File | null) {
    if (!file) return;
    const looksHtml =
      /\.html?$/i.test(file.name) ||
      file.type === "text/html" ||
      file.type === "application/xhtml+xml";
    if (!looksHtml) {
      setParseError("Please pick a saved standalone .html or .htm CBT file.");
      return;
    }
    const text = await file.text();
    loadHtmlContent(text, file.name);
  }

  function startTestRun(questionsToRun: QuickTestQuestion[]) {
    if (questionsToRun.length === 0) return;
    const mins = Math.max(1, durationMinutes);
    const startTs = Date.now();
    submittedRef.current = false;
    setSessionQuestions(questionsToRun);
    setActiveMinutes(mins);
    setAnswers({});
    setMarked({});
    setVisited(questionsToRun[0] ? { [questionsToRun[0].id]: true } : {});
    setCurrent(0);
    setStartedAt(startTs);
    setSubmittedElapsed(0);
    setNow(startTs);
    setCalcOpen(false);
    setSubmitOpen(false);
    setModalPage(null);
    setResultFilter("all");
    setStage("running");
  }

  const finishQuickTest = useCallback(() => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    const elapsed = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
    setSubmittedElapsed(elapsed);
    setCalcOpen(false);
    setSubmitOpen(false);
    setModalPage(null);
    setResultFilter("all");
    setStage("results");
  }, [startedAt]);

  useEffect(() => {
    if (stage !== "running") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  const deadline =
    stage === "running" && examMode === "exam" ? startedAt + activeMinutes * 60_000 : null;
  const secondsLeft = deadline !== null ? Math.max(0, Math.floor((deadline - now) / 1000)) : null;
  const elapsedSeconds =
    stage === "running" ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;

  useEffect(() => {
    if (stage === "running" && examMode === "exam" && secondsLeft === 0 && !submittedRef.current) {
      finishQuickTest();
    }
  }, [examMode, finishQuickTest, secondsLeft, stage]);

  const activeQuestion = sessionQuestions[current];
  const activeQuestionId = activeQuestion?.id;
  useEffect(() => {
    if (stage !== "running" || !activeQuestionId) return;
    setVisited((prev) => (prev[activeQuestionId] ? prev : { ...prev, [activeQuestionId]: true }));
  }, [activeQuestionId, stage]);

  const { cleanText, figureNotice } = useMemo(
    () => splitFigureNotice(activeQuestion?.text ?? ""),
    [activeQuestion?.text],
  );

  const answeredCount = Object.keys(answers).length;
  const markedCount = Object.values(marked).filter(Boolean).length;
  const unvisitedCount = useMemo(
    () =>
      sessionQuestions.filter((q) => !visited[q.id] && answers[q.id] === undefined && !marked[q.id])
        .length,
    [answers, marked, sessionQuestions, visited],
  );
  const unansweredCount = Math.max(0, sessionQuestions.length - answeredCount);

  const breakdown = useMemo(
    () =>
      stage === "results"
        ? gradeQuestions({
            questions: sessionQuestions.map((q) => ({
              id: q.id,
              marks: q.marks,
              correct_index: q.correctIndex,
            })),
            answers,
            negativeMarking,
            examMode,
          })
        : null,
    [answers, examMode, negativeMarking, sessionQuestions, stage],
  );

  const gradableMarks = useMemo(() => getGradableMarksTotal(sessionQuestions), [sessionQuestions]);

  const filteredResultEntries = useMemo(() => {
    if (!breakdown) return [];
    return sessionQuestions
      .map((q, index) => ({
        question: q,
        displayNumber: index + 1,
        graded: breakdown.resultsByQuestionId[q.id],
      }))
      .filter((entry) => (resultFilter === "all" ? true : entry.graded?.outcome === resultFilter));
  }, [breakdown, resultFilter, sessionQuestions]);

  const activeModalImage = modalPage !== null && parsed ? parsed.pages[modalPage] : undefined;

  return (
    <div className="min-h-screen bg-background">
      {session ? <AppHeader role={role} email={user?.email} /> : <PublicQuickTestHeader />}

      <main
        className={
          stage === "results"
            ? "mx-auto max-w-4xl px-4 py-8 sm:px-5 sm:py-10"
            : "mx-auto max-w-6xl px-4 py-6 sm:px-5 sm:py-8"
        }
      >
        {stage === "setup" ? (
          <div className="mx-auto max-w-4xl space-y-6">
            <div>
              <p className="label-eyebrow">Local-only browser CBT</p>
              <h1 className="mt-2 font-serif text-3xl tracking-tight">Quick Test</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Open a saved CBT HTML file (or load our sample) to run a timed exam or untimed
                practice entirely in your browser — no account or database upload needed.
              </p>
            </div>

            <section className="panel space-y-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="quick-test-file" className="text-xs text-muted-foreground">
                  Saved CBT HTML paper
                </Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => loadHtmlContent(SAMPLE_QUICK_TEST_HTML, "Sample Quick Test")}
                  >
                    <FileCode2 aria-hidden="true" />
                    Load sample paper (6 questions)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setPasteOpen((open) => !open)}
                  >
                    {pasteOpen ? "Hide HTML paste" : "Paste HTML"}
                  </Button>
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void handleHtmlFile(e.dataTransfer.files[0] ?? null);
                }}
                className={
                  dragging
                    ? "flex flex-col items-center justify-center rounded-lg border border-dashed border-accent bg-accent-soft/60 px-4 py-6 text-center transition-colors"
                    : "flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-secondary/30 px-4 py-6 text-center transition-colors hover:border-accent/50"
                }
              >
                <Upload className="size-5 text-muted-foreground" aria-hidden="true" />
                <p className="mt-2 text-sm text-muted-foreground">
                  Drag and drop a standalone CBT <span className="font-mono">.html</span> file here,
                  or{" "}
                  <label
                    htmlFor="quick-test-file"
                    className="cursor-pointer font-medium text-accent hover:underline"
                  >
                    browse
                  </label>
                </p>
                <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                  Supports RAW and questions-array CBT HTML files cleanly in memory.
                </p>
                <input
                  id="quick-test-file"
                  type="file"
                  accept=".html,.htm,text/html"
                  className="sr-only"
                  onChange={(e) => {
                    void handleHtmlFile(e.target.files?.[0] ?? null);
                    e.target.value = "";
                  }}
                />
              </div>

              {pasteOpen ? (
                <div className="space-y-2">
                  <Textarea
                    rows={4}
                    placeholder="Paste CBT HTML source (containing const RAW = `...` or const questions = [...])…"
                    value={pastedHtml}
                    onChange={(e) => setPastedHtml(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!pastedHtml.trim()}
                    onClick={() => loadHtmlContent(pastedHtml, "Pasted HTML")}
                  >
                    Parse pasted HTML
                  </Button>
                </div>
              ) : null}

              {parseError ? (
                <p
                  role="alert"
                  className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  {parseError}
                </p>
              ) : null}
            </section>

            {parsed ? (
              <section className="panel space-y-5 p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <p className="label-eyebrow">Loaded {sourceLabel ? `· ${sourceLabel}` : ""}</p>
                    <h2 className="mt-1 font-serif text-2xl tracking-tight">{parsed.title}</h2>
                    <p className="mt-1 font-mono text-xs text-muted-foreground">
                      {allQuestions.length} questions · {getGradableMarksTotal(allQuestions)} graded
                      marks
                      {parsed.unknownAnswers > 0
                        ? ` · ${parsed.unknownAnswers} unknown key (?)`
                        : ""}
                      {Object.keys(parsed.pages).length > 0
                        ? ` · ${Object.keys(parsed.pages).length} embedded pages`
                        : ""}
                    </p>
                  </div>
                </div>

                {parsed.notes.length > 0 ? (
                  <div className="rounded-lg border border-warning/40 bg-warning-soft/50 p-3.5 text-xs text-foreground">
                    <ul className="space-y-1">
                      {parsed.notes.map((note) => (
                        <li key={note}>• {note}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="label-eyebrow">Question setup</p>
                    <span className="font-mono text-xs text-muted-foreground">
                      Selected:{" "}
                      <strong className="text-foreground">{selectedQuestions.length}</strong> of{" "}
                      {allQuestions.length}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      [
                        { key: "all", label: `Full paper (${allQuestions.length})` },
                        { key: "range", label: "Question range" },
                        { key: "custom", label: "Pick questions" },
                      ] as const
                    ).map((option) => (
                      <Button
                        key={option.key}
                        type="button"
                        size="sm"
                        variant={scope === option.key ? "secondary" : "outline"}
                        onClick={() => setScope(option.key)}
                      >
                        {option.label}
                      </Button>
                    ))}
                    {parsed.unknownAnswers > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant={onlyWithKey ? "secondary" : "ghost"}
                        onClick={() => setOnlyWithKey((v) => !v)}
                        aria-pressed={onlyWithKey}
                      >
                        {onlyWithKey ? "✓ Known keys only" : "Known keys only"}
                      </Button>
                    ) : null}
                  </div>

                  {scope === "range" ? (
                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-secondary/30 p-3">
                      <div className="flex items-center gap-2">
                        <Label htmlFor="qt-range-start" className="text-xs text-muted-foreground">
                          From Q
                        </Label>
                        <Input
                          id="qt-range-start"
                          type="number"
                          min={1}
                          max={allQuestions.length}
                          className="h-8 w-20"
                          value={rangeStart}
                          onChange={(e) => setRangeStart(Math.max(1, Number(e.target.value) || 1))}
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <Label htmlFor="qt-range-end" className="text-xs text-muted-foreground">
                          To Q
                        </Label>
                        <Input
                          id="qt-range-end"
                          type="number"
                          min={1}
                          max={allQuestions.length}
                          className="h-8 w-20"
                          value={rangeEnd}
                          onChange={(e) => setRangeEnd(Math.max(1, Number(e.target.value) || 1))}
                        />
                      </div>
                    </div>
                  ) : null}

                  {scope === "custom" ? (
                    <div className="space-y-2 rounded-lg border border-border bg-secondary/20 p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setSelectedIds(new Set(allQuestions.map((q) => q.id)))}
                        >
                          Select all
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setSelectedIds(new Set())}
                        >
                          Clear all
                        </Button>
                      </div>
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(2.6rem,1fr))] gap-1.5">
                        {allQuestions.map((q) => {
                          const picked = selectedIds.has(q.id);
                          const disabled = onlyWithKey && q.correctIndex === null;
                          return (
                            <button
                              key={q.id}
                              type="button"
                              disabled={disabled}
                              aria-pressed={picked}
                              onClick={() => {
                                setSelectedIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(q.id)) next.delete(q.id);
                                  else next.add(q.id);
                                  return next;
                                });
                              }}
                              className={
                                disabled
                                  ? "h-8 rounded border border-border/50 font-mono text-xs text-muted-foreground/40"
                                  : picked
                                    ? "h-8 rounded border border-accent bg-accent-soft font-mono text-xs font-medium text-accent"
                                    : "h-8 rounded border border-border bg-background font-mono text-xs text-muted-foreground hover:bg-secondary"
                              }
                            >
                              {q.sourcePosition}
                              {q.correctIndex === null ? "?" : ""}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>

                <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <p className="label-eyebrow">Mode</p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setExamMode("exam")}
                        aria-pressed={examMode === "exam"}
                        className={
                          examMode === "exam"
                            ? "rounded-lg border border-accent bg-accent-soft p-3 text-left"
                            : "rounded-lg border border-border bg-background p-3 text-left hover:bg-secondary/50"
                        }
                      >
                        <p className="text-sm font-medium">Timed exam</p>
                        <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                          Countdown · Auto-submit
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => setExamMode("practice")}
                        aria-pressed={examMode === "practice"}
                        className={
                          examMode === "practice"
                            ? "rounded-lg border border-accent bg-accent-soft p-3 text-left"
                            : "rounded-lg border border-border bg-background p-3 text-left hover:bg-secondary/50"
                        }
                      >
                        <p className="text-sm font-medium">Practice mode</p>
                        <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                          Untimed · No penalty
                        </p>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    {examMode === "exam" ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="qt-duration" className="text-xs text-muted-foreground">
                          Time limit (minutes)
                        </Label>
                        <Input
                          id="qt-duration"
                          type="number"
                          min={1}
                          value={durationMinutes}
                          onChange={(e) => {
                            setDurationTouched(true);
                            setDurationMinutes(Math.max(1, Number(e.target.value) || 1));
                          }}
                        />
                      </div>
                    ) : null}
                    <NegativeMarkingSelect
                      id="quick-test-negative-marking"
                      value={negativeMarking}
                      onChange={setNegativeMarking}
                    />
                    {examMode === "practice" && negativeMarking !== "none" ? (
                      <p className="text-[11px] text-muted-foreground">
                        Negative marking is disabled in Practice mode.
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                  <p className="text-xs text-muted-foreground">
                    Answers and scoring stay locally in your browser tab.
                  </p>
                  <Button
                    type="button"
                    disabled={selectedQuestions.length === 0}
                    onClick={() => startTestRun(selectedQuestions)}
                  >
                    Start quick test ({selectedQuestions.length} question
                    {selectedQuestions.length === 1 ? "" : "s"})
                  </Button>
                </div>
              </section>
            ) : null}
          </div>
        ) : null}

        {stage === "running" && parsed ? (
          <>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="min-w-0">
                <p className="label-eyebrow">
                  {examMode === "practice"
                    ? "Guest quick test · Practice · Untimed · No negative marking"
                    : `Guest quick test · Timed · ${getNegativeMarkingLabel(negativeMarking, true)}`}
                </p>
                <h1 className="mt-1 break-words font-serif text-2xl tracking-tight">
                  {parsed.title}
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
                    {examMode === "practice" ? "Elapsed time" : "Time remaining"}
                  </p>
                  <p
                    className={
                      examMode === "exam" && secondsLeft !== null && secondsLeft < 60
                        ? "font-mono text-2xl font-semibold tabular-nums text-destructive"
                        : "font-mono text-2xl font-semibold tabular-nums"
                    }
                  >
                    {examMode === "practice"
                      ? formatDuration(elapsedSeconds)
                      : secondsLeft === null
                        ? "--:--"
                        : formatDuration(secondsLeft)}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_280px]">
              <div className="panel min-w-0 p-4 sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-muted-foreground">
                    Question {current + 1} / {sessionQuestions.length}
                    {sessionQuestions.length < allQuestions.length && activeQuestion
                      ? ` (Paper Q${activeQuestion.sourcePosition})`
                      : ""}
                  </span>
                  <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent">
                    {activeQuestion?.marks ?? 1} mark{(activeQuestion?.marks ?? 1) > 1 ? "s" : ""}
                  </span>
                </div>

                <div className="mt-5 max-w-[60ch] break-words font-serif text-base leading-relaxed sm:text-lg">
                  <MathText text={cleanText} />
                </div>

                {figureNotice ? (
                  <div className="mt-3 rounded-lg border border-accent/30 bg-accent-soft px-3 py-2 text-xs text-foreground">
                    <span className="font-mono uppercase tracking-wider text-accent">Figure:</span>{" "}
                    {figureNotice}.
                  </div>
                ) : null}

                {activeQuestion?.page && parsed.pages[activeQuestion.page] ? (
                  <Button
                    type="button"
                    variant={figureNotice ? "secondary" : "outline"}
                    size="sm"
                    className={figureNotice ? "mt-3 border border-accent/40" : "mt-3"}
                    onClick={() => setModalPage(activeQuestion.page ?? null)}
                  >
                    View original page (p. {activeQuestion.page})
                  </Button>
                ) : null}

                <div className="mt-6 space-y-2.5">
                  {(activeQuestion?.options ?? []).map((option, index) => {
                    const selected = activeQuestion && answers[activeQuestion.id] === index;
                    return (
                      <button
                        key={index}
                        type="button"
                        aria-pressed={Boolean(selected)}
                        onClick={() => {
                          if (!activeQuestion) return;
                          setAnswers((prev) => {
                            if (prev[activeQuestion.id] === index) {
                              const next = { ...prev };
                              delete next[activeQuestion.id];
                              return next;
                            }
                            return { ...prev, [activeQuestion.id]: index };
                          });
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
                </div>

                <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={current === 0}
                      onClick={() => setCurrent((c) => Math.max(0, c - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!activeQuestion || answers[activeQuestion.id] === undefined}
                      onClick={() => {
                        if (!activeQuestion) return;
                        setAnswers((prev) => {
                          const next = { ...prev };
                          delete next[activeQuestion.id];
                          return next;
                        });
                      }}
                    >
                      Clear response
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        activeQuestion &&
                        setMarked((m) => ({ ...m, [activeQuestion.id]: !m[activeQuestion.id] }))
                      }
                    >
                      {activeQuestion && marked[activeQuestion.id] ? "Unmark" : "Mark for review"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={current >= sessionQuestions.length - 1}
                      onClick={() =>
                        setCurrent((c) => Math.min(sessionQuestions.length - 1, c + 1))
                      }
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
                    {answeredCount}/{sessionQuestions.length}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-5 gap-2">
                  {sessionQuestions.map((q, index) => {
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
                  type="button"
                  variant="destructive"
                  className="mt-5 w-full"
                  onClick={() => setSubmitOpen(true)}
                >
                  Submit quick test
                </Button>
              </aside>
            </div>
          </>
        ) : null}

        {stage === "results" && parsed && breakdown ? (
          <div>
            <p className="label-eyebrow">
              Quick test score sheet ·{" "}
              {examMode === "practice"
                ? "Practice mode · No negative marking"
                : `Timed exam · ${getNegativeMarkingLabel(negativeMarking, true)}`}
            </p>
            <h1 className="mt-2 font-serif text-3xl tracking-tight">
              Attempt complete — {parsed.title}
            </h1>

            {(() => {
              const attemptedKnown = breakdown.correctCount + breakdown.incorrectCount;
              const accuracy =
                attemptedKnown > 0
                  ? Math.round((breakdown.correctCount / attemptedKnown) * 100)
                  : 0;
              const denominator =
                breakdown.ungradedCount > 0 ? gradableMarks : breakdown.totalMarks;
              const scorePct =
                denominator > 0
                  ? Math.max(0, Math.min(100, Math.round((breakdown.netScore / denominator) * 100)))
                  : 0;
              return (
                <div className="mt-7 grid gap-4 md:grid-cols-3">
                  <div className="panel min-w-0 p-5">
                    <p className="label-eyebrow">Net score</p>
                    {denominator > 0 ? (
                      <>
                        <p className="mt-2 font-mono text-4xl font-semibold tabular-nums">
                          {formatScore(breakdown.netScore)}
                          <span className="text-lg text-muted-foreground">
                            /{formatScore(denominator)}
                          </span>
                        </p>
                        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary">
                          <div className="h-full bg-accent" style={{ width: `${scorePct}%` }} />
                        </div>
                        <p className="mt-2.5 text-xs text-muted-foreground">
                          +{formatScore(breakdown.positiveMarks)} earned
                          {breakdown.negativeMarksDeducted > 0
                            ? ` · −${formatScore(breakdown.negativeMarksDeducted)} penalty`
                            : ""}
                          {breakdown.ungradedCount > 0
                            ? ` · ${breakdown.ungradedCount} unknown-key excluded`
                            : ""}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="mt-2 font-mono text-2xl font-semibold">Ungraded</p>
                        <p className="mt-3 text-xs text-muted-foreground">
                          All {breakdown.ungradedCount} question(s) carry unknown (?) answer keys.
                        </p>
                      </>
                    )}
                  </div>

                  <div className="panel min-w-0 p-5">
                    <p className="label-eyebrow">Accuracy</p>
                    <p className="mt-2 font-mono text-4xl font-semibold tabular-nums">
                      {accuracy}
                      <span className="text-lg text-muted-foreground">%</span>
                    </p>
                    <p className="mt-3 text-xs text-muted-foreground">
                      {breakdown.correctCount} correct · {breakdown.incorrectCount} wrong ·{" "}
                      {breakdown.unansweredCount} skipped
                      {breakdown.ungradedCount > 0
                        ? ` · ${breakdown.ungradedCount} unknown key`
                        : ""}
                    </p>
                  </div>

                  <div className="panel min-w-0 p-5">
                    <p className="label-eyebrow">Time taken</p>
                    <p className="mt-2 font-mono text-4xl font-semibold tabular-nums">
                      {formatDuration(submittedElapsed)}
                    </p>
                    <p className="mt-3 text-xs text-muted-foreground">
                      {examMode === "practice"
                        ? "Untimed practice"
                        : `of ${activeMinutes}:00 allotted`}
                    </p>
                  </div>
                </div>
              );
            })()}

            <div className="mt-6 flex flex-wrap gap-3">
              <Button type="button" onClick={() => startTestRun(sessionQuestions)}>
                <RotateCcw aria-hidden="true" />
                Retake selected
              </Button>
              <Button type="button" variant="outline" onClick={() => setStage("setup")}>
                Change setup / file
              </Button>
              {!session ? (
                <Button asChild variant="ghost">
                  <Link to="/auth">Sign in to save future tests</Link>
                </Button>
              ) : null}
            </div>

            <section className="mt-10">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="label-eyebrow">Local question breakdown</p>
                  <h2 className="mt-1 font-serif text-2xl tracking-tight">Solution review</h2>
                </div>
                <div
                  role="group"
                  aria-label="Filter questions by outcome"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {(
                    [
                      { key: "all", label: `All (${sessionQuestions.length})` },
                      { key: "incorrect", label: `Incorrect (${breakdown.incorrectCount})` },
                      { key: "unanswered", label: `Skipped (${breakdown.unansweredCount})` },
                      { key: "correct", label: `Correct (${breakdown.correctCount})` },
                      ...(breakdown.ungradedCount > 0
                        ? [
                            {
                              key: "ungraded" as const,
                              label: `Unknown key (${breakdown.ungradedCount})`,
                            },
                          ]
                        : []),
                    ] as const
                  ).map((tab) => (
                    <Button
                      key={tab.key}
                      type="button"
                      size="sm"
                      variant={resultFilter === tab.key ? "secondary" : "ghost"}
                      onClick={() => setResultFilter(tab.key)}
                    >
                      {tab.label}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="mt-5 space-y-4">
                {filteredResultEntries.length === 0 ? (
                  <div className="panel p-6 text-sm text-muted-foreground">
                    No questions in this category.
                  </div>
                ) : null}
                {filteredResultEntries.map(({ question: item, displayNumber, graded }) => {
                  const outcome = graded?.outcome ?? "unanswered";
                  const earnedMarks = graded?.earnedMarks ?? 0;
                  const givenIndex = graded?.givenIndex ?? null;
                  const { cleanText: itemStem, figureNotice: itemFigure } = splitFigureNotice(
                    item.text,
                  );
                  return (
                    <div key={item.id} className="panel min-w-0 p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs text-muted-foreground">
                          Q{displayNumber}
                          {sessionQuestions.length < allQuestions.length
                            ? ` (Paper Q${item.sourcePosition})`
                            : ""}{" "}
                          · {item.marks} mark{item.marks > 1 ? "s" : ""}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${outcomeBadgeClass(outcome)}`}
                        >
                          {outcomeBadgeLabel(outcome, earnedMarks)}
                        </span>
                      </div>

                      <div className="mt-3 max-w-[65ch] break-words font-serif text-base leading-relaxed">
                        <MathText text={itemStem} />
                      </div>

                      {itemFigure ? (
                        <div className="mt-3 rounded-lg border border-accent/30 bg-accent-soft px-3 py-2 text-xs text-foreground">
                          <span className="font-mono uppercase tracking-wider text-accent">
                            Figure:
                          </span>{" "}
                          {itemFigure}.
                        </div>
                      ) : null}

                      {item.page && parsed.pages[item.page] ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="mt-3"
                          onClick={() => setModalPage(item.page)}
                        >
                          View original page (p. {item.page})
                        </Button>
                      ) : null}

                      <div className="mt-4 space-y-2">
                        {item.options.map((option, optIndex) => {
                          const isCorrectOption = item.correctIndex === optIndex;
                          const isSelectedOption = givenIndex === optIndex;
                          const isWrongSelected =
                            isSelectedOption && !isCorrectOption && outcome === "incorrect";

                          const rowStyle = isCorrectOption
                            ? "border-accent bg-accent-soft"
                            : isWrongSelected
                              ? "border-destructive/50 bg-destructive/10"
                              : isSelectedOption
                                ? "border-border bg-secondary/70"
                                : "border-border bg-background";

                          return (
                            <div
                              key={optIndex}
                              className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm ${rowStyle}`}
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <span className="grid size-6 shrink-0 place-items-center rounded-full border border-border bg-background font-mono text-xs text-muted-foreground">
                                  {OPTION_LETTERS[optIndex]}
                                </span>
                                <span className="min-w-0 break-words">
                                  <MathText text={option} />
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-2 font-mono text-[11px]">
                                {isSelectedOption ? (
                                  <span className="inline-flex items-center gap-1 text-foreground">
                                    {isWrongSelected ? (
                                      <X className="size-3.5 text-destructive" aria-hidden="true" />
                                    ) : null}
                                    Your answer
                                  </span>
                                ) : null}
                                {isCorrectOption ? (
                                  <span className="inline-flex items-center gap-1 font-medium text-accent">
                                    <Check className="size-3.5" aria-hidden="true" />
                                    Correct answer
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {item.correctIndex === null ? (
                        <p className="mt-3 text-xs text-muted-foreground">
                          Answer key was marked <span className="font-mono">?</span> (unknown) in
                          this file, so this question did not affect your score.
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        ) : null}
      </main>

      {calcOpen ? <ScientificCalculator onClose={() => setCalcOpen(false)} /> : null}
      {modalPage !== null && parsed && activeModalImage ? (
        <LocalPageModal
          title={parsed.title}
          page={modalPage}
          image={activeModalImage}
          onClose={() => setModalPage(null)}
        />
      ) : null}

      <AlertDialog open={submitOpen} onOpenChange={setSubmitOpen}>
        <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Submit quick test?</AlertDialogTitle>
            <AlertDialogDescription>
              Your answers will be graded locally right away — nothing is uploaded.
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
          <AlertDialogFooter>
            <AlertDialogCancel>Keep reviewing</AlertDialogCancel>
            <AlertDialogAction onClick={finishQuickTest}>See score sheet</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
