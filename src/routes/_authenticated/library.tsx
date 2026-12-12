import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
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
import { getPublishedPaperSummaries, type PublishedPaperSummary } from "@/lib/exam.functions";
import { formatDuration } from "@/lib/format";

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
};

function Library() {
  const { role, user } = useSession();
  const navigate = useNavigate();
  const loadSummaries = useServerFn(getPublishedPaperSummaries);
  const [selectedPaper, setSelectedPaper] = useState<PublishedPaperSummary | null>(null);
  const [search, setSearch] = useState("");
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
        .select("id, paper_id, started_at, submitted_at, score, total_marks")
        .eq("user_id", user?.id ?? "")
        .order("started_at", { ascending: false });
      if (queryError) throw queryError;
      return (data ?? []) as LibraryAttempt[];
    },
  });

  const papers = useMemo(() => summaryData?.papers ?? [], [summaryData]);
  const filteredPapers = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return papers;
    return papers.filter(
      (paper) =>
        paper.title.toLowerCase().includes(query) ||
        (paper.subject ?? "").toLowerCase().includes(query),
    );
  }, [papers, search]);

  const hasLiveAttempt = useMemo(
    () =>
      papers.some((paper) =>
        attempts.some(
          (a) =>
            a.paper_id === paper.id &&
            a.submitted_at === null &&
            new Date(a.started_at).getTime() + paper.duration_minutes * 60_000 > now,
        ),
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
          <div className="mt-6">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search papers…"
              ariaLabel="Search available papers"
            />
          </div>
        ) : null}

        <div className="mt-5 space-y-3">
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
          ) : filteredPapers.length === 0 ? (
            <p className="panel p-6 text-sm text-muted-foreground">No papers match your search.</p>
          ) : (
            filteredPapers.map((paper) => {
              const paperAttempts = attempts.filter((a) => a.paper_id === paper.id);
              const activeAttempt = paperAttempts.find((a) => {
                if (a.submitted_at !== null) return false;
                const deadline = new Date(a.started_at).getTime() + paper.duration_minutes * 60_000;
                return deadline > now;
              });
              const remainingSeconds = activeAttempt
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
                  className="panel flex flex-wrap items-center justify-between gap-4 p-5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-medium tracking-tight">{paper.title}</h2>
                      {activeAttempt && remainingSeconds !== null ? (
                        <span className="rounded-full bg-warning-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-warning">
                          In progress · {formatDuration(remainingSeconds)} left
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 font-mono text-xs text-muted-foreground">
                      {paper.subject ?? "General"} · {paper.questionCount} questions ·{" "}
                      {paper.totalMarks} marks · {paper.duration_minutes} min
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {latestCompleted ? (
                      <Button variant="outline" size="sm" asChild>
                        <Link to="/results/$attemptId" params={{ attemptId: latestCompleted.id }}>
                          Last score: {latestCompleted.score ?? 0}/
                          {latestCompleted.total_marks ?? paper.totalMarks}
                        </Link>
                      </Button>
                    ) : null}
                    {activeAttempt ? (
                      <Button asChild size="sm">
                        <Link to="/test/$paperId" params={{ paperId: paper.id }}>
                          Resume test
                        </Link>
                      </Button>
                    ) : (
                      <Button size="sm" onClick={() => setSelectedPaper(paper)}>
                        Start test
                      </Button>
                    )}
                  </div>
                </div>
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
                  Review the test rules before starting your timed countdown.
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
                    {selectedPaper.duration_minutes}m
                  </p>
                  <p className="font-mono text-[11px] text-muted-foreground">Time limit</p>
                </div>
              </div>

              <ul className="space-y-2 text-sm text-muted-foreground">
                <li>
                  • Your {selectedPaper.duration_minutes}-minute timer starts as soon as you click{" "}
                  <strong className="font-medium text-foreground">Begin test</strong> and
                  auto-submits when time reaches zero.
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
                    setSelectedPaper(null);
                    void navigate({ to: "/test/$paperId", params: { paperId } });
                  }}
                >
                  Begin test
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
