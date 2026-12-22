import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Folder,
  FolderOpen,
  Pencil,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { NegativeMarkingSelect } from "@/components/NegativeMarkingSelect";
import { SearchInput } from "@/components/SearchInput";
import { buildStudentAnalytics, countAnsweredQuestions } from "@/lib/analytics";
import { groupPapersByExamFolder } from "@/lib/exam-groups";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  formatScore,
  getNegativeMarkingLabel,
  hasGradingKey,
  isMissingColumnError,
  normalizeExamMode,
  normalizeNegativeMarking,
  normalizeOptionIndices,
  normalizeQuestionType,
  type ExamMode,
  type NegativeMarkingMode,
} from "@/lib/scoring";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDuration } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — TruCBT" },
      { name: "description", content: "Manage question papers or track your test activity." },
      { property: "og:title", content: "Dashboard — TruCBT" },
      {
        property: "og:description",
        content: "Manage question papers or track your test activity.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

type AdminPaper = {
  id: string;
  title: string;
  subject: string | null;
  duration_minutes: number;
  published: boolean;
  created_at: string;
  negative_marking: NegativeMarkingMode;
};

type QuestionStats = {
  total: number;
  verified: number;
  missingAnswer: number;
};

function formatCreatedDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function Dashboard() {
  const { role, user, loading } = useSession();

  return (
    <div className="min-h-screen bg-background">
      <AppHeader role={role} email={user?.email} />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-5 sm:py-10">
        {loading || !role ? (
          <p className="text-sm text-muted-foreground">Loading your dashboard…</p>
        ) : role === "admin" ? (
          <AdminDashboard />
        ) : (
          <StudentDashboard userId={user?.id ?? ""} />
        )}
      </main>
    </div>
  );
}

function AdminDashboard() {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "published" | "draft">("all");
  const [selectedFolder, setSelectedFolder] = useState<string | null>(null);
  const [openFolders, setOpenFolders] = useState<Record<string, boolean>>({});
  const [editingPaper, setEditingPaper] = useState<AdminPaper | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editSubject, setEditSubject] = useState("");
  const [editDuration, setEditDuration] = useState(180);
  const [editNegativeMarking, setEditNegativeMarking] = useState<NegativeMarkingMode>("none");
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingPaper, setDeletingPaper] = useState<AdminPaper | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [publishCandidate, setPublishCandidate] = useState<{
    paper: AdminPaper;
    unverified: number;
    total: number;
  } | null>(null);

  const { data: paperQueryData, refetch } = useQuery({
    queryKey: ["admin-papers"],
    queryFn: async (): Promise<{ papers: AdminPaper[]; schemaMissing0004: boolean }> => {
      const { data, error } = await supabase
        .from("papers")
        .select("id, title, subject, duration_minutes, published, created_at, negative_marking")
        .order("created_at", { ascending: false });
      if (error && isMissingColumnError(error)) {
        const { data: fallback, error: fallbackError } = await supabase
          .from("papers")
          .select("id, title, subject, duration_minutes, published, created_at")
          .order("created_at", { ascending: false });
        if (fallbackError) throw fallbackError;
        return {
          papers: (fallback ?? []).map((p) => ({
            ...p,
            negative_marking: "none" as NegativeMarkingMode,
          })),
          schemaMissing0004: true,
        };
      }
      if (error) throw error;
      return {
        papers: (data ?? []).map((p) => ({
          ...p,
          negative_marking: normalizeNegativeMarking(p.negative_marking),
        })),
        schemaMissing0004: false,
      };
    },
  });

  const papers = useMemo(() => paperQueryData?.papers ?? [], [paperQueryData]);
  const schemaMissing0004 = paperQueryData?.schemaMissing0004 ?? false;

  const { data: questionRows = [], refetch: refetchStats } = useQuery({
    queryKey: ["admin-paper-question-stats"],
    queryFn: async () => {
      type QuestionStatRow = {
        paper_id: string;
        verified: boolean;
        correct_index: number | null;
        correct_indices: number[] | null;
        question_type: string;
        nat_answer_min: number | null;
        nat_answer_max: number | null;
      };
      const allRows: QuestionStatRow[] = [];
      const pageSize = 1000;
      let missingCorrectIndices = false;

      for (let offset = 0; ; offset += pageSize) {
        if (!missingCorrectIndices) {
          const { data, error } = await supabase
            .from("questions")
            .select(
              "paper_id, verified, correct_index, correct_indices, question_type, nat_answer_min, nat_answer_max",
            )
            .order("id", { ascending: true })
            .range(offset, offset + pageSize - 1);
          if (error && isMissingColumnError(error)) {
            missingCorrectIndices = true;
          } else if (error) {
            throw error;
          } else {
            const batch = (data ?? []) as QuestionStatRow[];
            allRows.push(...batch);
            if (batch.length < pageSize) break;
            continue;
          }
        }

        const { data: fallbackData, error: fallbackError } = await supabase
          .from("questions")
          .select(
            "paper_id, verified, correct_index, question_type, nat_answer_min, nat_answer_max",
          )
          .order("id", { ascending: true })
          .range(offset, offset + pageSize - 1);
        if (fallbackError) throw fallbackError;
        const fallbackBatch = (fallbackData ?? []).map((row) => ({
          ...row,
          correct_indices: null as number[] | null,
        }));
        allRows.push(...fallbackBatch);
        if (fallbackBatch.length < pageSize) break;
      }

      return allRows;
    },
  });

  const statsByPaper = useMemo(() => {
    const map = new Map<string, QuestionStats>();
    for (const row of questionRows) {
      const entry = map.get(row.paper_id) ?? { total: 0, verified: 0, missingAnswer: 0 };
      entry.total += 1;
      if (row.verified) entry.verified += 1;
      if (
        !hasGradingKey({
          id: "",
          marks: 1,
          correct_index: row.correct_index,
          correct_indices: normalizeOptionIndices(row.correct_indices),
          question_type: normalizeQuestionType(row.question_type),
          nat_answer_min: row.nat_answer_min,
          nat_answer_max: row.nat_answer_max,
        })
      ) {
        entry.missingAnswer += 1;
      }
      map.set(row.paper_id, entry);
    }
    return map;
  }, [questionRows]);

  const publishedCount = useMemo(() => papers.filter((p) => p.published).length, [papers]);
  const draftCount = papers.length - publishedCount;

  const statusScopedPapers = useMemo(() => {
    return papers.filter((paper) => {
      if (statusFilter === "published" && !paper.published) return false;
      if (statusFilter === "draft" && paper.published) return false;
      return true;
    });
  }, [papers, statusFilter]);

  const statusFolderGroups = useMemo(
    () =>
      groupPapersByExamFolder(statusScopedPapers, (paper) => ({
        title: paper.title,
        subject: paper.subject,
        createdAt: paper.created_at,
      })),
    [statusScopedPapers],
  );

  const activeSelectedFolder =
    selectedFolder && statusFolderGroups.some((g) => g.folder === selectedFolder)
      ? selectedFolder
      : null;

  const filteredPapers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return statusScopedPapers.filter((paper) => {
      if (!query) return true;
      return (
        paper.title.toLowerCase().includes(query) ||
        (paper.subject ?? "").toLowerCase().includes(query)
      );
    });
  }, [search, statusScopedPapers]);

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

  async function commitPublish(id: string, nextPublished: boolean) {
    const { error } = await supabase
      .from("papers")
      .update({ published: nextPublished })
      .eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    await refetch();
    toast.success(nextPublished ? "Paper published to Library." : "Paper unpublished.");
  }

  function handleTogglePublish(paper: AdminPaper) {
    if (paper.published) {
      void commitPublish(paper.id, false);
      return;
    }
    const stats = statsByPaper.get(paper.id) ?? { total: 0, verified: 0, missingAnswer: 0 };
    if (stats.missingAnswer > 0) {
      toast.error(
        `${stats.missingAnswer} question(s) have no correct answer marked — review questions first.`,
      );
      return;
    }
    const unverified = stats.total - stats.verified;
    if (unverified > 0) {
      setPublishCandidate({ paper, unverified, total: stats.total });
      return;
    }
    void commitPublish(paper.id, true);
  }

  function openEdit(paper: AdminPaper) {
    setEditingPaper(paper);
    setEditTitle(paper.title);
    setEditSubject(paper.subject ?? "");
    setEditDuration(paper.duration_minutes);
    setEditNegativeMarking(paper.negative_marking);
    setEditError(null);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingPaper) return;
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle) {
      toast.error("Paper title is required.");
      return;
    }
    setSavingEdit(true);
    setEditError(null);
    try {
      const { error } = await supabase
        .from("papers")
        .update({
          title: trimmedTitle,
          subject: editSubject.trim() || null,
          duration_minutes: Math.max(1, editDuration),
          negative_marking: editNegativeMarking,
        })
        .eq("id", editingPaper.id);
      if (error && isMissingColumnError(error)) {
        const { error: fallbackError } = await supabase
          .from("papers")
          .update({
            title: trimmedTitle,
            subject: editSubject.trim() || null,
            duration_minutes: Math.max(1, editDuration),
          })
          .eq("id", editingPaper.id);
        if (fallbackError) throw fallbackError;
        await refetch();
        if (editNegativeMarking !== editingPaper.negative_marking) {
          const msg =
            "Title and time limit saved, but negative marking could not be saved because migration 0004 is not active on this Live database yet (publish DB changes to Live or run 0004 on Live).";
          setEditError(msg);
          toast.error(msg);
          return;
        }
        toast.success("Paper details updated.");
      } else if (error) {
        throw error;
      } else {
        await refetch();
        toast.success("Paper details updated.");
      }
      setEditingPaper(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not update paper.";
      setEditError(msg);
      toast.error(msg);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDeletePaper() {
    if (!deletingPaper) return;
    setBusyDelete(true);
    try {
      const { error } = await supabase.from("papers").delete().eq("id", deletingPaper.id);
      if (error) throw error;
      setDeletingPaper(null);
      await Promise.all([refetch(), refetchStats()]);
      toast.success("Paper deleted.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete paper.");
    } finally {
      setBusyDelete(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif text-3xl tracking-tight">Question papers</h1>
        <Button asChild>
          <Link to="/upload">Upload a paper</Link>
        </Button>
      </div>

      {schemaMissing0004 ? (
        <div
          role="alert"
          className="mt-5 flex items-start gap-3 rounded-lg border border-warning/40 bg-warning-soft/50 p-4 text-sm text-foreground"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-medium">Database migration 0004 is not active on this Live DB</p>
            <p className="text-xs text-muted-foreground">
              The Live database does not yet expose{" "}
              <span className="font-mono">papers.negative_marking</span> (or{" "}
              <span className="font-mono">attempts.exam_mode</span>). Negative marking and Practice
              mode run in fallback mode until migration <span className="font-mono">0004</span> is
              applied to Live (in Lovable Cloud, publish DB changes to Live or run{" "}
              <span className="font-mono">0004_negative_marking_and_review.sql</span> against Live).
            </p>
          </div>
        </div>
      ) : null}

      {papers.length > 0 ? (
        <div className="mt-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search papers…"
              ariaLabel="Search papers"
            />

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Filter papers by status"
                className="flex flex-wrap items-center gap-1.5"
              >
                {(
                  [
                    { key: "all", label: `All (${papers.length})` },
                    { key: "published", label: `Published (${publishedCount})` },
                    { key: "draft", label: `Draft (${draftCount})` },
                  ] as const
                ).map((tab) => (
                  <Button
                    key={tab.key}
                    type="button"
                    size="sm"
                    variant={statusFilter === tab.key ? "secondary" : "ghost"}
                    onClick={() => setStatusFilter(tab.key)}
                  >
                    {tab.label}
                  </Button>
                ))}
              </div>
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
          </div>

          {statusFolderGroups.length > 1 ? (
            <div
              role="group"
              aria-label="Filter papers by exam folder"
              className="flex flex-wrap items-center gap-1.5"
            >
              <Button
                type="button"
                size="sm"
                variant={activeSelectedFolder === null ? "secondary" : "outline"}
                onClick={() => setSelectedFolder(null)}
              >
                All folders ({statusFolderGroups.length})
              </Button>
              {statusFolderGroups.map((group) => (
                <Button
                  key={group.folder}
                  type="button"
                  size="sm"
                  variant={activeSelectedFolder === group.folder ? "secondary" : "outline"}
                  onClick={() =>
                    setSelectedFolder((prev) => (prev === group.folder ? null : group.folder))
                  }
                >
                  <Folder className="size-3.5" aria-hidden="true" />
                  {group.folder} ({group.items.length})
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-5 space-y-4">
        {papers.length === 0 ? (
          <div className="panel p-8 text-sm text-muted-foreground">
            No papers yet. Upload a PDF to extract its questions.
          </div>
        ) : visibleFolderGroups.length === 0 ? (
          <div className="panel p-8 text-sm text-muted-foreground">
            No papers match your filter.
          </div>
        ) : (
          visibleFolderGroups.map((group) => {
            const folderOpen = isFolderOpen(group.folder);
            const publishedInFolder = group.items.filter((p) => p.published).length;
            const draftInFolder = group.items.length - publishedInFolder;
            return (
              <section key={group.folder} className="panel overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleFolder(group.folder)}
                  aria-expanded={folderOpen}
                  className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-secondary/40"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={
                        folderOpen
                          ? "grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"
                          : "grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-secondary/50 text-muted-foreground"
                      }
                    >
                      {folderOpen ? (
                        <FolderOpen className="size-4" aria-hidden="true" />
                      ) : (
                        <Folder className="size-4" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-serif text-xl tracking-tight">{group.folder}</h2>
                        <span className="rounded-full bg-secondary px-2.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                          {group.items.length} {group.items.length === 1 ? "paper" : "papers"}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                        {publishedInFolder} published · {draftInFolder}{" "}
                        {draftInFolder === 1 ? "draft" : "drafts"}
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
                    {folderOpen ? "Hide" : "Open"}
                    {folderOpen ? (
                      <ChevronUp className="size-4" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="size-4" aria-hidden="true" />
                    )}
                  </span>
                </button>

                {folderOpen ? (
                  <div className="divide-y divide-border border-t border-border bg-background/50">
                    {group.items.map((paper) => {
                      const stats = statsByPaper.get(paper.id) ?? {
                        total: 0,
                        verified: 0,
                        missingAnswer: 0,
                      };
                      const created = formatCreatedDate(paper.created_at);
                      return (
                        <div
                          key={paper.id}
                          className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-medium tracking-tight">{paper.title}</h3>
                              <span
                                className={
                                  paper.published
                                    ? "rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-accent"
                                    : "rounded-full bg-warning-soft px-2.5 py-0.5 text-[11px] font-medium text-warning"
                                }
                              >
                                {paper.published ? "Published" : "Draft"}
                              </span>
                            </div>
                            <p className="mt-1 font-mono text-xs text-muted-foreground">
                              {paper.subject ?? "General"} · {stats.total} questions (
                              {stats.verified} verified) · {paper.duration_minutes} min
                              {paper.negative_marking !== "none"
                                ? ` · ${getNegativeMarkingLabel(paper.negative_marking, true)}`
                                : ""}
                              {created ? ` · Added ${created}` : ""}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button variant="outline" size="sm" asChild>
                              <Link to="/papers/$paperId" params={{ paperId: paper.id }}>
                                Review questions
                              </Link>
                            </Button>
                            <Button
                              variant={paper.published ? "secondary" : "default"}
                              size="sm"
                              onClick={() => handleTogglePublish(paper)}
                            >
                              {paper.published ? "Unpublish" : "Publish"}
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-8"
                              onClick={() => openEdit(paper)}
                              aria-label={`Edit ${paper.title}`}
                            >
                              <Pencil className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-8 text-muted-foreground hover:text-destructive"
                              onClick={() => setDeletingPaper(paper)}
                              aria-label={`Delete ${paper.title}`}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </section>
            );
          })
        )}
      </div>

      <Dialog
        open={editingPaper !== null}
        onOpenChange={(open) => {
          if (!open) setEditingPaper(null);
        }}
      >
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-lg">
          <DialogHeader>
            <DialogTitle>Edit paper details</DialogTitle>
            <DialogDescription>
              Update the title, subject, or time limit. Include the exam name (e.g. GATE, JEE-MAINS,
              NEET) in the title or subject to group it under that dashboard folder.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-paper-title" className="text-xs text-muted-foreground">
                Paper title
              </Label>
              <Input
                id="edit-paper-title"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-paper-subject" className="text-xs text-muted-foreground">
                Subject
              </Label>
              <Input
                id="edit-paper-subject"
                value={editSubject}
                onChange={(e) => setEditSubject(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-paper-duration" className="text-xs text-muted-foreground">
                Time limit (minutes)
              </Label>
              <Input
                id="edit-paper-duration"
                type="number"
                min={1}
                required
                value={editDuration}
                onChange={(e) => setEditDuration(Number(e.target.value) || 1)}
              />
            </div>
            <NegativeMarkingSelect
              id="edit-paper-negative-marking"
              value={editNegativeMarking}
              onChange={(next) => {
                setEditNegativeMarking(next);
                setEditError(null);
              }}
            />
            {editError ? (
              <p
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {editError}
              </p>
            ) : null}
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={() => setEditingPaper(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingEdit}>
                {savingEdit ? "Saving…" : "Save changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deletingPaper !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingPaper(null);
        }}
      >
        <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete paper?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete{" "}
              <strong className="font-medium text-foreground">{deletingPaper?.title}</strong> along
              with all its questions, attached original pages, and student attempt records.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={busyDelete}
              onClick={() => void handleDeletePaper()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {busyDelete ? "Deleting…" : "Delete paper"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={publishCandidate !== null}
        onOpenChange={(open) => {
          if (!open) setPublishCandidate(null);
        }}
      >
        <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Publish with unverified questions?</AlertDialogTitle>
            <AlertDialogDescription>
              {publishCandidate?.unverified} of {publishCandidate?.total} questions in{" "}
              <strong className="font-medium text-foreground">
                {publishCandidate?.paper.title}
              </strong>{" "}
              are still marked <strong className="font-medium text-foreground">Needs review</strong>
              . Students will see it in the Library immediately.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (!publishCandidate) return;
                const id = publishCandidate.paper.id;
                setPublishCandidate(null);
                void commitPublish(id, true);
              }}
            >
              Publish anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

type StudentAttemptRow = {
  id: string;
  paper_id: string;
  score: number | null;
  total_marks: number | null;
  correct_count?: number | null;
  answers?: unknown;
  time_taken_seconds: number | null;
  started_at: string;
  submitted_at: string | null;
  exam_mode?: string | null;
  negative_marking?: string | null;
  papers: {
    title: string;
    subject: string | null;
    duration_minutes: number;
    published: boolean;
  } | null;
};

const TREND_CHART_CONFIG = {
  scorePct: {
    label: "Score %",
    color: "var(--accent)",
  },
  accuracyPct: {
    label: "Accuracy %",
    color: "var(--primary)",
  },
} satisfies ChartConfig;

function StudentDashboard({ userId }: { userId: string }) {
  const [now, setNow] = useState(() => Date.now());
  const [openResultFolders, setOpenResultFolders] = useState<Record<string, boolean>>({});

  const { data: attempts = [], isLoading } = useQuery({
    queryKey: ["my-attempts", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attempts")
        .select(
          "id, paper_id, score, total_marks, correct_count, answers, time_taken_seconds, started_at, submitted_at, exam_mode, negative_marking, papers(title, subject, duration_minutes, published)",
        )
        .eq("user_id", userId)
        .order("started_at", { ascending: false });
      if (error && isMissingColumnError(error)) {
        const { data: fallback, error: fallbackError } = await supabase
          .from("attempts")
          .select(
            "id, paper_id, score, total_marks, correct_count, answers, time_taken_seconds, started_at, submitted_at, papers(title, subject, duration_minutes, published)",
          )
          .eq("user_id", userId)
          .order("started_at", { ascending: false });
        if (fallbackError) throw fallbackError;
        return (fallback ?? []) as unknown as StudentAttemptRow[];
      }
      if (error) throw error;
      return (data ?? []) as unknown as StudentAttemptRow[];
    },
  });

  const activeAttempts = useMemo(() => {
    const seenPapers = new Set<string>();
    const list: Array<{
      attempt: StudentAttemptRow;
      mode: ExamMode;
      remainingSeconds: number | null;
    }> = [];
    for (const attempt of attempts) {
      if (attempt.submitted_at !== null || !attempt.papers?.published) continue;
      if (seenPapers.has(attempt.paper_id)) continue;
      seenPapers.add(attempt.paper_id);

      const mode = normalizeExamMode(attempt.exam_mode);
      if (mode === "practice") {
        list.push({ attempt, mode, remainingSeconds: null });
        continue;
      }
      const deadline =
        new Date(attempt.started_at).getTime() + attempt.papers.duration_minutes * 60_000;
      if (deadline <= now) continue;
      list.push({
        attempt,
        mode,
        remainingSeconds: Math.max(0, Math.floor((deadline - now) / 1000)),
      });
    }
    return list;
  }, [attempts, now]);

  const hasTimedActive = useMemo(
    () => activeAttempts.some((item) => item.mode === "exam"),
    [activeAttempts],
  );

  useEffect(() => {
    if (!hasTimedActive) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasTimedActive]);

  const completedAttempts = useMemo(
    () =>
      attempts
        .filter((a) => a.submitted_at !== null)
        .sort(
          (a, b) =>
            new Date(b.submitted_at ?? 0).getTime() - new Date(a.submitted_at ?? 0).getTime(),
        ),
    [attempts],
  );

  const attemptFolders = useMemo(
    () =>
      groupPapersByExamFolder(
        completedAttempts,
        (attempt) => ({
          title: attempt.papers?.title ?? "Paper",
          subject: attempt.papers?.subject ?? null,
          createdAt: attempt.submitted_at ?? attempt.started_at,
        }),
        { sortItemsWithinFolder: false },
      ),
    [completedAttempts],
  );

  const analytics = useMemo(
    () =>
      buildStudentAnalytics(
        completedAttempts.map((a) => ({
          id: a.id,
          paperTitle: a.papers?.title ?? "Paper",
          subject: a.papers?.subject ?? null,
          score: a.score ?? 0,
          totalMarks: a.total_marks ?? 0,
          correctCount: a.correct_count ?? 0,
          answeredCount: countAnsweredQuestions(a.answers),
          timeTakenSeconds: a.time_taken_seconds ?? 0,
          submittedAt: a.submitted_at ?? a.started_at,
          examMode: normalizeExamMode(a.exam_mode),
        })),
      ),
    [completedAttempts],
  );
  const latestAttempt = completedAttempts[0];

  return (
    <div className="space-y-8">
      <div>
        <p className="label-eyebrow">Student mode</p>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">Your activity</h1>
      </div>

      {activeAttempts.length > 0 ? (
        <section className="space-y-3">
          <p className="label-eyebrow">Continue where you left off</p>
          {activeAttempts.map(({ attempt, mode, remainingSeconds }) => (
            <div
              key={attempt.id}
              className="panel flex flex-wrap items-center justify-between gap-4 p-5"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-medium tracking-tight">
                    {attempt.papers?.title ?? "Untitled paper"}
                  </h2>
                  <span className="rounded-full bg-warning-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-warning">
                    {mode === "practice"
                      ? "Practice in progress"
                      : `In progress · ${formatDuration(remainingSeconds ?? 0)} left`}
                  </span>
                </div>
                <p className="mt-1 font-mono text-xs text-muted-foreground">
                  {attempt.papers?.subject ?? "General"} ·{" "}
                  {mode === "practice"
                    ? "Untimed practice"
                    : `${attempt.papers?.duration_minutes ?? 0} min timed`}
                </p>
              </div>
              <Button asChild size="sm">
                <Link
                  to="/test/$paperId"
                  params={{ paperId: attempt.paper_id }}
                  search={mode === "practice" ? { mode: "practice" } : {}}
                >
                  Resume test
                </Link>
              </Button>
            </div>
          ))}
        </section>
      ) : null}

      {completedAttempts.length > 0 ? (
        <div className="space-y-4">
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="panel min-w-0 p-5">
              <p className="label-eyebrow">Tests completed</p>
              <p className="mt-2 font-mono text-3xl font-semibold tabular-nums">
                {analytics.testsCompleted}
              </p>
              <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                {analytics.examCount} exam · {analytics.practiceCount} practice
              </p>
            </div>
            <div className="panel min-w-0 p-5">
              <p className="label-eyebrow">Average score</p>
              <p className="mt-2 font-mono text-3xl font-semibold tabular-nums">
                {analytics.averageScorePct}
                <span className="text-base text-muted-foreground">%</span>
              </p>
              <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                Best {analytics.bestScorePct}% · Latest {formatScore(latestAttempt?.score ?? 0)}/
                {formatScore(latestAttempt?.total_marks ?? 0)}
              </p>
            </div>
            <div className="panel min-w-0 p-5">
              <p className="label-eyebrow">Overall accuracy</p>
              <p className="mt-2 font-mono text-3xl font-semibold tabular-nums">
                {analytics.overallAccuracyPct}
                <span className="text-base text-muted-foreground">%</span>
              </p>
              <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                {analytics.totalCorrect}/{analytics.totalAnswered} answered right
              </p>
            </div>
            <div className="panel min-w-0 p-5">
              <p className="label-eyebrow">Study time</p>
              <p className="mt-2 font-mono text-3xl font-semibold tabular-nums">
                {formatDuration(analytics.totalTimeSeconds)}
              </p>
              <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                {analytics.avgSecondsPerAnswered !== null
                  ? `Avg ${formatDuration(analytics.avgSecondsPerAnswered)} / answered Q`
                  : "Per-question speed tracked"}
              </p>
            </div>
          </section>

          <section className="panel min-w-0 p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="label-eyebrow flex items-center gap-1.5">
                  <TrendingUp className="size-3.5 text-accent" aria-hidden="true" />
                  Performance analytics
                </p>
                <h2 className="mt-1 font-serif text-xl tracking-tight">
                  Score &amp; accuracy trend
                </h2>
              </div>
              <div className="flex items-center gap-4 font-mono text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-accent" aria-hidden="true" />
                  Score %
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-primary" aria-hidden="true" />
                  Accuracy %
                </span>
              </div>
            </div>

            {analytics.trend.length === 1 ? (
              <div className="mt-4">
                <ChartContainer config={TREND_CHART_CONFIG} className="h-44 w-full">
                  <BarChart
                    data={analytics.trend}
                    margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="paperTitle" tickLine={false} axisLine={false} />
                    <YAxis domain={[0, 100]} tickLine={false} axisLine={false} unit="%" />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar dataKey="scorePct" fill="var(--color-scorePct)" radius={[4, 4, 0, 0]} />
                    <Bar
                      dataKey="accuracyPct"
                      fill="var(--color-accuracyPct)"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ChartContainer>
                <p className="mt-2 text-xs text-muted-foreground">
                  Baseline recorded — complete one more test to plot your longitudinal progress
                  curve.
                </p>
              </div>
            ) : (
              <div className="mt-4">
                <ChartContainer config={TREND_CHART_CONFIG} className="h-56 w-full">
                  <AreaChart
                    data={analytics.trend}
                    margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="scoreFillGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-scorePct)" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="var(--color-scorePct)" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} />
                    <XAxis dataKey="attemptLabel" tickLine={false} axisLine={false} />
                    <YAxis domain={[0, 100]} tickLine={false} axisLine={false} unit="%" />
                    <ChartTooltip
                      content={
                        <ChartTooltipContent
                          labelFormatter={(_label, payload) => {
                            const point = payload?.[0]?.payload as
                              { paperTitle?: string; shortDate?: string } | undefined;
                            if (!point?.paperTitle) return String(_label ?? "");
                            return point.shortDate
                              ? `${point.paperTitle} · ${point.shortDate}`
                              : point.paperTitle;
                          }}
                        />
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="scorePct"
                      stroke="var(--color-scorePct)"
                      strokeWidth={2}
                      fill="url(#scoreFillGradient)"
                    />
                    <Area
                      type="monotone"
                      dataKey="accuracyPct"
                      stroke="var(--color-accuracyPct)"
                      strokeWidth={1.75}
                      strokeDasharray="4 4"
                      fill="transparent"
                    />
                  </AreaChart>
                </ChartContainer>
              </div>
            )}
          </section>
        </div>
      ) : null}

      <section>
        <p className="label-eyebrow">History</p>
        <h2 className="mt-2 font-serif text-2xl tracking-tight">Past results</h2>
        <div className="mt-5 space-y-4">
          {isLoading ? (
            <div className="panel p-6 text-sm text-muted-foreground">Loading your activity…</div>
          ) : completedAttempts.length === 0 ? (
            <div className="panel flex flex-wrap items-center justify-between gap-4 p-6">
              <div>
                <p className="text-sm font-medium">No completed attempts yet.</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Open the Library to pick a paper, review instructions, and start a timed exam or
                  untimed practice session.
                </p>
              </div>
              <Button asChild size="sm" variant="outline">
                <Link to="/library">Browse exam catalogue</Link>
              </Button>
            </div>
          ) : (
            attemptFolders.map((group) => {
              const folderOpen = openResultFolders[group.folder] ?? attemptFolders.length <= 2;
              return (
                <div key={group.folder} className="panel overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={folderOpen}
                    onClick={() =>
                      setOpenResultFolders((prev) => ({ ...prev, [group.folder]: !folderOpen }))
                    }
                    className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-secondary/40"
                  >
                    <div className="flex items-center gap-2.5">
                      {folderOpen ? (
                        <FolderOpen className="size-4 text-accent" aria-hidden="true" />
                      ) : (
                        <Folder className="size-4 text-muted-foreground" aria-hidden="true" />
                      )}
                      <span className="font-serif text-lg tracking-tight">{group.folder}</span>
                      <span className="rounded-full bg-secondary px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                        {group.items.length} {group.items.length === 1 ? "attempt" : "attempts"}
                      </span>
                    </div>
                    {folderOpen ? (
                      <ChevronUp className="size-4 text-muted-foreground" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
                    )}
                  </button>

                  {folderOpen ? (
                    <div className="divide-y divide-border border-t border-border bg-background/50">
                      {group.items.map((attempt) => {
                        const mode = normalizeExamMode(attempt.exam_mode);
                        const neg = normalizeNegativeMarking(attempt.negative_marking);
                        const submittedLabel = attempt.submitted_at
                          ? formatCreatedDate(attempt.submitted_at)
                          : "";
                        const totalMarks = attempt.total_marks ?? 0;
                        const scorePct =
                          totalMarks > 0
                            ? Math.max(
                                0,
                                Math.min(
                                  100,
                                  Math.round(((attempt.score ?? 0) / totalMarks) * 100),
                                ),
                              )
                            : null;
                        const answeredCount = countAnsweredQuestions(attempt.answers);
                        const accuracyPct =
                          answeredCount > 0 && typeof attempt.correct_count === "number"
                            ? Math.max(
                                0,
                                Math.min(
                                  100,
                                  Math.round((attempt.correct_count / answeredCount) * 100),
                                ),
                              )
                            : null;
                        return (
                          <Link
                            key={attempt.id}
                            to="/results/$attemptId"
                            params={{ attemptId: attempt.id }}
                            className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-secondary/60"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium tracking-tight">
                                  {attempt.papers?.title ?? "Paper"}
                                </span>
                                <span className="rounded-full bg-secondary px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                                  {mode === "practice" ? "Practice" : "Exam"}
                                </span>
                              </div>
                              <p className="mt-1 font-mono text-xs text-muted-foreground">
                                {attempt.papers?.subject ?? "General"}
                                {mode === "exam" && neg !== "none"
                                  ? ` · ${getNegativeMarkingLabel(neg, true)}`
                                  : ""}
                                {submittedLabel ? ` · ${submittedLabel}` : ""}
                              </p>
                            </div>
                            <span className="flex flex-wrap items-center gap-4 font-mono text-sm tabular-nums">
                              <span>
                                {formatScore(attempt.score ?? 0)}/{formatScore(totalMarks)}
                                {scorePct !== null ? (
                                  <span className="ml-1.5 text-xs text-muted-foreground">
                                    ({scorePct}%)
                                  </span>
                                ) : null}
                              </span>
                              {accuracyPct !== null ? (
                                <span className="text-xs text-muted-foreground">
                                  {accuracyPct}% acc
                                </span>
                              ) : null}
                              <span className="text-muted-foreground">
                                {formatDuration(attempt.time_taken_seconds ?? 0)}
                              </span>
                              <span className="text-xs text-accent">Review →</span>
                            </span>
                          </Link>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </section>

      {completedAttempts.length > 0 ? (
        <section className="panel bg-secondary/30 p-5">
          <p className="text-sm font-medium">Ready for another paper?</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Browse our exam catalogue in the Library to search papers and launch Timed exam or
            Practice mode.
          </p>
        </section>
      ) : null}
    </div>
  );
}
