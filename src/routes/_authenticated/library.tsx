import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { ExamFolderFilterBar, ExamFolderSection } from "@/components/ExamFolderSection";
import { SearchInput } from "@/components/SearchInput";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { groupPapersByExamFolder } from "@/lib/exam-groups";
import { getPublishedPaperSummaries, type PublishedPaperSummary } from "@/lib/exam.functions";
import { formatDuration } from "@/lib/format";
import {
  formatScore,
  getNegativeMarkingLabel,
  isMissingColumnError,
  normalizeExamMode,
  type ExamMode,
} from "@/lib/scoring";

export const Route = createFileRoute("/_authenticated/library")({
  head: () => ({
    meta: [
      { title: "Paper Library — TruCBT" },
      { name: "description", content: "Browse published question papers and start a test." },
      { property: "og:title", content: "Paper Library — TruCBT" },
      { property: "og:description", content: "Browse published question papers and start a test." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Library,
});

type LibraryAttempt = {
  id: string;
  paper_id: string;
  started_at: string;
  submitted_at: string | null;
  score: number | null;
  total_marks: number | null;
  exam_mode?: string | null;
};

function Library() {
  const { role, user } = useSession();
  const navigate = useNavigate();
  const loadSummaries = useServerFn(getPublishedPaperSummaries);
  const [selectedPaper, setSelectedPaper] = useState<PublishedPaperSummary | null>(null);
  const [examMode, setExamMode] = useState<ExamMode>("exam");
  const [search, setSearch] = useState("");
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});
  const [now, setNow] = useState(() => Date.now());

  const {
    data: summaryData,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["published-paper-summaries"],
    queryFn: () => loadSummaries(),
  });

  const { data: attempts = [] } = useQuery({
    queryKey: ["library-attempts", user?.id],
    enabled: Boolean(user?.id),
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from("attempts")
        .select("id, paper_id, started_at, submitted_at, score, total_marks, exam_mode")
        .eq("user_id", user?.id ?? "")
        .order("started_at", { ascending: false });
      if (queryError && isMissingColumnError(queryError)) {
        const { data: fallback, error: fallbackError } = await supabase
          .from("attempts")
          .select("id, paper_id, started_at, submitted_at, score, total_marks")
          .eq("user_id", user?.id ?? "")
          .order("started_at", { ascending: false });
        if (fallbackError) throw fallbackError;
        return (fallback ?? []) as LibraryAttempt[];
      }
      if (queryError) throw queryError;
      return (data ?? []) as LibraryAttempt[];
    },
  });

  const papers = useMemo(() => summaryData?.papers ?? [], [summaryData]);
  const allFolderGroups = useMemo(
    () =>
      groupPapersByExamFolder(papers, (paper) => ({
        title: paper.title,
        subject: paper.subject,
        createdAt: paper.created_at,
      })),
    [papers],
  );
  const activeSelectedFolder =
    selectedFolder && allFolderGroups.some((g) => g.folder === selectedFolder)
      ? selectedFolder
      : null;

  const filteredPapers = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return papers;
    return papers.filter(
      (paper) =>
        paper.title.toLowerCase().includes(query) ||
        (paper.subject ?? "").toLowerCase().includes(query),
    );
  }, [papers, search]);

  const visibleFolderGroups = useMemo(() => {
    const grouped = groupPapersByExamFolder(filteredPapers, (paper) => ({
      title: paper.title,
      subject: paper.subject,
      createdAt: paper.created_at,
    }));
    if (!activeSelectedFolder) return grouped;
    return grouped.filter((group) => group.folder === activeSelectedFolder);
  }, [activeSelectedFolder, filteredPapers]);

  const hasSearchQuery = search.trim().length > 0;
  const defaultFolderOpen =
    hasSearchQuery || activeSelectedFolder !== null || visibleFolderGroups.length === 1;

  function isFolderOpen(folder: string): boolean {
    if (hasSearchQuery || activeSelectedFolder === folder) return true;
    return openFolders[folder] ?? defaultFolderOpen;
  }

  function toggleFolder(folder: string) {
    const nextOpen = !isFolderOpen(folder);
    setOpenFolders((prev) => ({ ...prev, [folder]: nextOpen }));
  }

  const allVisibleFoldersOpen =
    visibleFolderGroups.length > 0 && visibleFolderGroups.every((g) => isFolderOpen(g.folder));

  function setAllVisibleFolders(open: boolean) {
    setOpenFolders((prev) => {
      const next = { ...prev };
      for (const group of visibleFolderGroups) {
        next[group.folder] = open;
      }
      return next;
    });
  }

  const hasLiveAttempt = useMemo(
    () =>
      papers.some((paper) =>
        attempts.some((a) => {
          if (a.paper_id !== paper.id || a.submitted_at !== null) return false;
          if (normalizeExamMode(a.exam_mode) === "practice") return true;
          return new Date(a.started_at).getTime() + paper.duration_minutes * 60_000 > now;
        }),
      ),
    [attempts, now, papers],
  );

  useEffect(() => {
    if (!hasLiveAttempt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasLiveAttempt]);

  return (
    <div className="min-h-screen bg-background">
      <AppHeader role={role} email={user?.email} />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-5 sm:py-10">
        <p className="label-eyebrow">Test library</p>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">Available papers</h1>
        <p className="mt-2 text-sm text-muted-foreground">Choose a published paper to begin.</p>

        {papers.length > 0 ? (
          <div className="mt-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Search papers…"
                ariaLabel="Search available papers"
              />
              {visibleFolderGroups.length > 1 && !hasSearchQuery ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setAllVisibleFolders(!allVisibleFoldersOpen)}
                >
                  {allVisibleFoldersOpen ? "Collapse all" : "Expand all"}
                </Button>
              ) : null}
            </div>
            <ExamFolderFilterBar
              folders={allFolderGroups.map((g) => ({ folder: g.folder, count: g.items.length }))}
              selectedFolder={activeSelectedFolder}
              onSelectFolder={setSelectedFolder}
            />
          </div>
        ) : null}

        <div className="mt-5 space-y-4">
          {isLoading ? (
            <p className="panel p-6 text-sm text-muted-foreground">Loading available papers…</p>
          ) : error ? (
            <p className="panel p-6 text-sm text-destructive">
              Could not load papers. Please try again.
            </p>
          ) : papers.length === 0 ? (
            <p className="panel p-6 text-sm text-muted-foreground">
              No published papers are available yet.
            </p>
          ) : visibleFolderGroups.length === 0 ? (
            <p className="panel p-6 text-sm text-muted-foreground">No papers match your search.</p>
          ) : (
            visibleFolderGroups.map((group) => {
              const folderOpen = isFolderOpen(group.folder);
              const subjects = Array.from(
                new Set(
                  group.items.map((p) => p.subject?.trim()).filter((s): s is string => Boolean(s)),
                ),
              );
              const subtitle = subjects.length > 0 ? subjects.join(" · ") : undefined;
              return (
                <ExamFolderSection
                  key={group.folder}
                  folder={group.folder}
                  countLabel={`${group.items.length} ${group.items.length === 1 ? "paper" : "papers"}`}
                  subtitle={subtitle}
                  open={folderOpen}
                  onToggle={() => toggleFolder(group.folder)}
                >
                  {group.items.map((paper) => {
                    const paperAttempts = attempts.filter((a) => a.paper_id === paper.id);
                    const activeAttempt = paperAttempts.find((a) => {
                      if (a.submitted_at !== null) return false;
                      if (normalizeExamMode(a.exam_mode) === "practice") return true;
                      const deadline =
                        new Date(a.started_at).getTime() + paper.duration_minutes * 60_000;
                      return deadline > now;
                    });
                    const activeMode = activeAttempt
                      ? normalizeExamMode(activeAttempt.exam_mode)
                      : null;
                    const remainingSeconds =
                      activeAttempt && activeMode === "exam"
                        ? Math.max(
                            0,
                            Math.floor(
                              (new Date(activeAttempt.started_at).getTime() +
                                paper.duration_minutes * 60_000 -
                                now) /
                                1000,
                            ),
                          )
                        : null;
                    const latestCompleted = paperAttempts.find((a) => a.submitted_at !== null);

                    return (
                      <div
                        key={paper.id}
                        className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-medium tracking-tight">{paper.title}</h3>
                            {activeAttempt ? (
                              <span className="rounded-full bg-warning-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-warning">
                                {activeMode === "practice"
                                  ? "Practice in progress"
                                  : `In progress · ${formatDuration(remainingSeconds ?? 0)} left`}
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-1 font-mono text-xs text-muted-foreground">
                            {paper.subject ?? "General"} · {paper.questionCount} questions ·{" "}
                            {paper.totalMarks} marks · {paper.duration_minutes} min
                            {paper.negativeMarking !== "none"
                              ? ` · ${getNegativeMarkingLabel(paper.negativeMarking, true)}`
                              : ""}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {latestCompleted ? (
                            <Button variant="outline" size="sm" asChild>
                              <Link
                                to="/results/$attemptId"
                                params={{ attemptId: latestCompleted.id }}
                              >
                                Last score: {formatScore(latestCompleted.score ?? 0)}/
                                {formatScore(latestCompleted.total_marks ?? paper.totalMarks)}
                              </Link>
                            </Button>
                          ) : null}
                          {activeAttempt ? (
                            <Button asChild size="sm">
                              <Link
                                to="/test/$paperId"
                                params={{ paperId: paper.id }}
                                search={activeMode === "practice" ? { mode: "practice" } : {}}
                              >
                                Resume test
                              </Link>
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() => {
                                setExamMode("exam");
                                setSelectedPaper(paper);
                              }}
                            >
                              Start test
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </ExamFolderSection>
              );
            })
          )}
        </div>
      </main>

      <Dialog
        open={selectedPaper !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedPaper(null);
        }}
      >
        <DialogContent className="w-[calc(100vw-2rem)] max-w-lg rounded-lg">
          {selectedPaper ? (
            <>
              <DialogHeader>
                <p className="label-eyebrow">Pre-exam instructions</p>
                <DialogTitle className="font-serif text-2xl tracking-tight">
                  {selectedPaper.title}
                </DialogTitle>
                <DialogDescription>
                  {examMode === "practice"
                    ? "Practice at your own pace with no countdown or negative marking."
                    : "Review the test rules before starting your timed countdown."}
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-secondary/40 p-3 text-center">
                <div>
                  <p className="font-mono text-lg font-semibold tabular-nums">
                    {selectedPaper.questionCount}
                  </p>
                  <p className="font-mono text-[11px] text-muted-foreground">Questions</p>
                </div>
                <div>
                  <p className="font-mono text-lg font-semibold tabular-nums">
                    {selectedPaper.totalMarks}
                  </p>
                  <p className="font-mono text-[11px] text-muted-foreground">Total marks</p>
                </div>
                <div>
                  <p className="font-mono text-lg font-semibold tabular-nums">
                    {examMode === "practice" ? "Untimed" : `${selectedPaper.duration_minutes}m`}
                  </p>
                  <p className="font-mono text-[11px] text-muted-foreground">Time limit</p>
                </div>
              </div>

              <div className="space-y-2">
                <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                  Choose mode
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
                      {selectedPaper.duration_minutes} min ·{" "}
                      {getNegativeMarkingLabel(selectedPaper.negativeMarking, true)}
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
                      Untimed · No negative marking
                    </p>
                  </button>
                </div>
              </div>

              <ul className="space-y-2 text-sm text-muted-foreground">
                <li>
                  •{" "}
                  {examMode === "practice"
                    ? "Practice mode is untimed with no negative marking—submit whenever you are ready to review solutions."
                    : `Your ${selectedPaper.duration_minutes}-minute timer starts when you click Begin test (${getNegativeMarkingLabel(selectedPaper.negativeMarking)}).`}
                </li>
                <li>
                  • Answers auto-save as you click. Use{" "}
                  <strong className="font-medium text-foreground">Clear response</strong> (or click
                  an active option again) to clear your answer.
                </li>
                <li>
                  • Use <strong className="font-medium text-foreground">Mark for review</strong> to
                  flag questions in the palette,{" "}
                  <strong className="font-medium text-foreground">View original page</strong> for
                  diagrams, and the built-in{" "}
                  <strong className="font-medium text-foreground">Calculator</strong> anytime.
                </li>
              </ul>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button variant="outline" onClick={() => setSelectedPaper(null)}>
                  Cancel
                </Button>
                <Button
                  onClick={() => {
                    const paperId = selectedPaper.id;
                    const mode = examMode;
                    setSelectedPaper(null);
                    void navigate({
                      to: "/test/$paperId",
                      params: { paperId },
                      search: mode === "practice" ? { mode: "practice" } : {},
                    });
                  }}
                >
                  {examMode === "practice" ? "Begin practice" : "Begin test"}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
