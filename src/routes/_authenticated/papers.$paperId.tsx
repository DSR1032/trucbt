import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Eye,
  Pencil,
  Plus,
  Save,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { FormattedQuestion } from "@/components/FormattedQuestion";
import { PageViewer } from "@/components/PageViewer";
import { FormattedOptionsPicker, QuestionTextEditor } from "@/components/QuestionEditorFields";
import { QuestionOptionsEditor } from "@/components/QuestionOptionsEditor";
import { SearchInput } from "@/components/SearchInput";
import { renderPdfPages } from "@/lib/pdf";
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
import { splitFigureNotice } from "@/lib/format";
import {
  copyPaperPages,
  deletePaperPages,
  listPapersWithAttachedPages,
} from "@/lib/admin.functions";
import { formatOcrQuestionForStorage } from "@/lib/question-format";
import {
  hasGradingKey,
  isMissingColumnError,
  normalizeNatRangeForSave,
  normalizeOptionIndices,
  normalizeQuestionType,
  type QuestionType,
} from "@/lib/scoring";

export const Route = createFileRoute("/_authenticated/papers/$paperId")({
  head: () => ({
    meta: [
      { title: "Review questions — TruCBT" },
      { name: "description", content: "Review and edit the questions extracted from a paper." },
      { property: "og:title", content: "Review questions — TruCBT" },
      {
        property: "og:description",
        content: "Review and edit the questions extracted from a paper.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PaperReview,
});

type EditableQuestion = {
  id: string;
  position: number;
  text: string;
  options: string[];
  correct_index: number | null;
  correct_indices: number[] | null;
  question_type: QuestionType;
  nat_answer_min: number | null;
  nat_answer_max: number | null;
  marks: number;
  verified: boolean;
  source_page: number | null;
};

type ReviewFilter = "all" | "needs_review" | "verified" | "missing_key";

function toEditable(q: {
  id: string;
  position: number;
  text: string;
  options: unknown;
  correct_index: number | null;
  correct_indices?: number[] | null;
  question_type?: string | null;
  nat_answer_min?: number | null;
  nat_answer_max?: number | null;
  marks: number;
  verified: boolean;
  source_page: number | null;
}): EditableQuestion {
  return {
    id: q.id,
    position: q.position,
    text: q.text,
    options: Array.isArray(q.options) ? (q.options as string[]) : [],
    correct_index: q.correct_index,
    correct_indices: normalizeOptionIndices(q.correct_indices),
    question_type: normalizeQuestionType(q.question_type),
    nat_answer_min: q.nat_answer_min ?? null,
    nat_answer_max: q.nat_answer_max ?? null,
    marks: q.marks,
    verified: q.verified,
    source_page: q.source_page,
  };
}

function isQuestionDirty(current: EditableQuestion, saved: EditableQuestion | undefined): boolean {
  if (!saved) return true;
  if (
    current.text !== saved.text ||
    current.correct_index !== saved.correct_index ||
    current.question_type !== saved.question_type ||
    current.nat_answer_min !== saved.nat_answer_min ||
    current.nat_answer_max !== saved.nat_answer_max ||
    current.marks !== saved.marks ||
    current.source_page !== saved.source_page ||
    current.position !== saved.position
  ) {
    return true;
  }
  if (JSON.stringify(current.correct_indices) !== JSON.stringify(saved.correct_indices)) {
    return true;
  }
  return JSON.stringify(current.options) !== JSON.stringify(saved.options);
}

function matchesReviewFilter(row: EditableQuestion, filter: ReviewFilter): boolean {
  switch (filter) {
    case "needs_review":
      return !row.verified;
    case "verified":
      return row.verified;
    case "missing_key":
      return !hasGradingKey(row);
    case "all":
      return true;
  }
}

function getJumpButtonClass(row: EditableQuestion, isDirty: boolean): string {
  const ring = isDirty ? " ring-2 ring-foreground/40" : "";
  if (!hasGradingKey(row)) {
    return `border-destructive/50 bg-destructive/10 text-destructive hover:bg-destructive/20${ring}`;
  }
  if (row.verified) {
    return `border-accent/40 bg-accent-soft text-accent hover:bg-accent/20${ring}`;
  }
  return `border-warning/40 bg-warning-soft/70 text-warning hover:bg-warning-soft${ring}`;
}

async function persistPositionsBatch(updates: Array<{ id: string; position: number }>) {
  for (let i = 0; i < updates.length; i += 10) {
    const chunk = updates.slice(i, i + 10);
    await Promise.all(
      chunk.map(async (item) => {
        const { error } = await supabase
          .from("questions")
          .update({ position: item.position })
          .eq("id", item.id);
        if (error) throw error;
      }),
    );
  }
}

function PaperReview() {
  const { paperId } = Route.useParams();
  const { role, user, loading } = useSession();
  const [rows, setRows] = useState<EditableQuestion[]>([]);
  const [savedById, setSavedById] = useState<Record<string, EditableQuestion>>({});
  const [filter, setFilter] = useState<ReviewFilter>("all");
  const [search, setSearch] = useState("");
  const [mapOpen, setMapOpen] = useState(true);
  const [editAll, setEditAll] = useState(false);
  const [editingIds, setEditingIds] = useState<Record<string, boolean>>({});
  const [viewerPage, setViewerPage] = useState<number | null | undefined>(undefined);
  const [attaching, setAttaching] = useState<string | null>(null);
  const [bulkStatus, setBulkStatus] = useState<string | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<{
    row: EditableQuestion;
    displayNumber: number;
  } | null>(null);
  const [publishWarningOpen, setPublishWarningOpen] = useState(false);
  const [copySourceId, setCopySourceId] = useState("");
  const hydratedPaperRef = useRef<string | null>(null);
  const queryClient = useQueryClient();
  const listPageSources = useServerFn(listPapersWithAttachedPages);
  const copyPages = useServerFn(copyPaperPages);
  const deletePages = useServerFn(deletePaperPages);

  const { data: attachedPageCount = null } = useQuery({
    queryKey: ["paper-page-count", paperId],
    enabled: role === "admin",
    queryFn: async () => {
      const { count, error } = await supabase
        .from("paper_pages")
        .select("page", { count: "exact", head: true })
        .eq("paper_id", paperId);
      if (error) throw error;
      return count ?? 0;
    },
  });

  const { data: pageSourceData } = useQuery({
    queryKey: ["papers-with-attached-pages"],
    enabled: role === "admin" && attachedPageCount === 0,
    queryFn: () => listPageSources(),
  });

  const copyablePageSources = useMemo(
    () => (pageSourceData?.papers ?? []).filter((p) => p.id !== paperId),
    [pageSourceData, paperId],
  );

  const referencedPages = useMemo(
    () =>
      new Set(
        rows
          .map((r) => r.source_page)
          .filter((p): p is number => typeof p === "number" && Number.isFinite(p) && p > 0),
      ),
    [rows],
  );

  async function handleDeleteOriginalPages(targetPages: number[]) {
    try {
      const { deleted } = await deletePages({ data: { paperId, pages: targetPages } });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["paper-page-count", paperId] }),
        queryClient.invalidateQueries({ queryKey: ["paper-page-list", paperId] }),
        queryClient.invalidateQueries({ queryKey: ["paper-page", paperId] }),
        queryClient.invalidateQueries({ queryKey: ["papers-with-attached-pages"] }),
      ]);
      toast.success(`Removed ${deleted} original page(s).`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove original pages.");
      throw error;
    }
  }

  async function handleCopyPagesFromSource() {
    if (!copySourceId) return;
    try {
      setAttaching("Copying pages…");
      const { copied } = await copyPages({
        data: { sourcePaperId: copySourceId, targetPaperId: paperId },
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["paper-page-count", paperId] }),
        queryClient.invalidateQueries({ queryKey: ["paper-page-list", paperId] }),
        queryClient.invalidateQueries({ queryKey: ["paper-page", paperId] }),
      ]);
      toast.success(`Copied ${copied} original page(s) to this paper.`);
      setCopySourceId("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not copy original pages.");
    } finally {
      setAttaching(null);
    }
  }

  async function attachPdf(file: File) {
    try {
      setAttaching("Reading the PDF…");
      const pages = await renderPdfPages(file, 80, 1.6);
      await supabase.from("paper_pages").delete().eq("paper_id", paperId);
      for (let i = 0; i < pages.length; i += 1) {
        setAttaching(`Saving page ${i + 1} of ${pages.length}…`);
        const { error } = await supabase
          .from("paper_pages")
          .insert({ paper_id: paperId, page: i + 1, image: pages[i] as string });
        if (error) throw error;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["paper-page-count", paperId] }),
        queryClient.invalidateQueries({ queryKey: ["paper-page-list", paperId] }),
        queryClient.invalidateQueries({ queryKey: ["paper-page", paperId] }),
        queryClient.invalidateQueries({ queryKey: ["papers-with-attached-pages"] }),
      ]);
      toast.success(`${pages.length} original pages attached.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not attach the PDF.");
    } finally {
      setAttaching(null);
    }
  }

  const { data: paper, refetch: refetchPaper } = useQuery({
    queryKey: ["paper", paperId],
    enabled: role === "admin",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("papers")
        .select("id, title, subject, duration_minutes, published")
        .eq("id", paperId)
        .single();
      if (error) throw error;
      return data;
    },
  });

  const { data: questions } = useQuery({
    queryKey: ["paper-questions", paperId],
    enabled: role === "admin",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("questions")
        .select(
          "id, position, text, options, correct_index, correct_indices, question_type, nat_answer_min, nat_answer_max, marks, verified, source_page",
        )
        .eq("paper_id", paperId)
        .order("position", { ascending: true });
      if (error && isMissingColumnError(error)) {
        const { data: fallbackData, error: fallbackError } = await supabase
          .from("questions")
          .select(
            "id, position, text, options, correct_index, question_type, nat_answer_min, nat_answer_max, marks, verified, source_page",
          )
          .eq("paper_id", paperId)
          .order("position", { ascending: true });
        if (fallbackError) throw fallbackError;
        return fallbackData;
      }
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (!questions || hydratedPaperRef.current === paperId) return;
    const mapped = questions.map(toEditable);
    hydratedPaperRef.current = paperId;
    setFilter("all");
    setSearch("");
    setEditAll(false);
    setEditingIds({});
    setRows(mapped);
    setSavedById(Object.fromEntries(mapped.map((item) => [item.id, item])));
  }, [paperId, questions]);

  function patchRow(id: string, next: Partial<EditableQuestion>) {
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...next } : row)));
  }

  function buildSavePayload(row: EditableQuestion, displayNumber: number) {
    if (row.question_type === "msq") {
      return {
        text: row.text,
        options: row.options,
        correct_index: null,
        correct_indices: normalizeOptionIndices(row.correct_indices),
        question_type: "msq" as const,
        nat_answer_min: null,
        nat_answer_max: null,
        marks: row.marks,
        verified: true,
        source_page: row.source_page,
      };
    }
    if (row.question_type !== "nat") {
      return {
        text: row.text,
        options: row.options,
        correct_index: row.correct_index,
        correct_indices: null,
        question_type: "mcq" as const,
        nat_answer_min: null,
        nat_answer_max: null,
        marks: row.marks,
        verified: true,
        source_page: row.source_page,
      };
    }
    const range = normalizeNatRangeForSave(row.nat_answer_min, row.nat_answer_max);
    if (!range.valid) {
      throw new Error(`Q${displayNumber}: NAT minimum cannot exceed maximum.`);
    }
    return {
      text: row.text,
      options: [],
      correct_index: null,
      correct_indices: null,
      question_type: "nat" as const,
      nat_answer_min: range.min,
      nat_answer_max: range.max,
      marks: row.marks,
      verified: true,
      source_page: row.source_page,
    };
  }

  async function updateQuestionRow(id: string, payload: ReturnType<typeof buildSavePayload>) {
    const { error } = await supabase.from("questions").update(payload).eq("id", id);
    if (!error) return;
    if (isMissingColumnError(error)) {
      if (payload.question_type === "msq") {
        throw new Error(
          "Live DB is missing MSQ support (migration 0007_add_msq_question_answers.sql). Apply migration 0007 in Lovable Cloud before saving MSQ questions.",
        );
      }
      const { correct_indices: _omit, ...legacyPayload } = payload;
      const { error: fallbackError } = await supabase
        .from("questions")
        .update(legacyPayload)
        .eq("id", id);
      if (fallbackError) throw fallbackError;
      return;
    }
    throw error;
  }

  async function saveSingleQuestion(row: EditableQuestion, displayNumber: number) {
    if (!row.text.trim()) {
      toast.error(`Q${displayNumber} question text cannot be empty.`);
      return;
    }
    let payload: ReturnType<typeof buildSavePayload>;
    try {
      payload = buildSavePayload(row, displayNumber);
      await updateQuestionRow(row.id, payload);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save question.");
      return;
    }
    const savedRow: EditableQuestion = {
      ...row,
      options: payload.options,
      correct_index: payload.correct_index,
      correct_indices: payload.correct_indices,
      question_type: payload.question_type,
      nat_answer_min: payload.nat_answer_min,
      nat_answer_max: payload.nat_answer_max,
      verified: true,
    };
    setRows((prev) => prev.map((r) => (r.id === row.id ? savedRow : r)));
    setSavedById((prev) => ({ ...prev, [row.id]: savedRow }));
    setEditingIds((prev) => ({ ...prev, [row.id]: false }));
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-paper-question-stats"] }),
      queryClient.invalidateQueries({ queryKey: ["published-paper-summaries"] }),
    ]);
    toast.success(`Q${displayNumber} saved & verified.`);
  }

  async function saveQuestionList(targets: EditableQuestion[]) {
    const positionById = new Map(rows.map((r, i) => [r.id, i + 1]));
    const payloads = targets.map((row) => ({
      row,
      payload: buildSavePayload(row, positionById.get(row.id) ?? row.position),
    }));
    for (let i = 0; i < payloads.length; i += 10) {
      const chunk = payloads.slice(i, i + 10);
      await Promise.all(
        chunk.map(async ({ row, payload }) => {
          await updateQuestionRow(row.id, payload);
        }),
      );
    }
    const updatedMap = new Map(
      payloads.map(({ row, payload }) => [
        row.id,
        {
          ...row,
          options: payload.options,
          correct_index: payload.correct_index,
          correct_indices: payload.correct_indices,
          question_type: payload.question_type,
          nat_answer_min: payload.nat_answer_min,
          nat_answer_max: payload.nat_answer_max,
          verified: true,
        },
      ]),
    );
    setRows((prev) => prev.map((r) => updatedMap.get(r.id) ?? r));
    setSavedById((prev) => {
      const next = { ...prev };
      for (const [id, val] of updatedMap) next[id] = val;
      return next;
    });
  }

  const dirtyRows = useMemo(
    () => rows.filter((row) => isQuestionDirty(row, savedById[row.id])),
    [rows, savedById],
  );

  async function handleSaveAllDirty() {
    if (dirtyRows.length === 0) return;
    const emptyIdx = rows.findIndex((r) => isQuestionDirty(r, savedById[r.id]) && !r.text.trim());
    if (emptyIdx !== -1) {
      toast.error(`Q${emptyIdx + 1} question text cannot be empty.`);
      return;
    }
    setBulkStatus("Saving edits…");
    try {
      await saveQuestionList(dirtyRows);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-paper-question-stats"] }),
        queryClient.invalidateQueries({ queryKey: ["published-paper-summaries"] }),
      ]);
      toast.success(`${dirtyRows.length} question(s) saved & verified.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save edits.");
    } finally {
      setBulkStatus(null);
    }
  }

  const verifiableUnverifiedCount = useMemo(
    () => rows.filter((r) => !r.verified && hasGradingKey(r)).length,
    [rows],
  );

  const formattableCount = useMemo(
    () => rows.filter((r) => formatOcrQuestionForStorage(r.text, r.options).changed).length,
    [rows],
  );

  function handleFormatAllOcr() {
    let changedCount = 0;
    setRows((prev) =>
      prev.map((row) => {
        const formatted = formatOcrQuestionForStorage(row.text, row.options);
        if (!formatted.changed) return row;
        changedCount += 1;
        return { ...row, text: formatted.text, options: formatted.options };
      }),
    );
    if (changedCount === 0) {
      toast.info("All questions are already cleanly formatted.");
    } else {
      toast.success(
        `Formatted ${changedCount} question(s). Review and click Save edits to store changes.`,
      );
    }
  }

  async function handleVerifyRemaining() {
    const dirtyWithKey = dirtyRows.filter((r) => hasGradingKey(r));
    const emptyDirtyIdx = rows.findIndex(
      (r) => hasGradingKey(r) && isQuestionDirty(r, savedById[r.id]) && !r.text.trim(),
    );
    if (emptyDirtyIdx !== -1) {
      toast.error(`Q${emptyDirtyIdx + 1} question text cannot be empty before saving.`);
      return;
    }

    setBulkStatus("Verifying…");
    try {
      const dirtyWithKeySet = new Set(dirtyWithKey.map((d) => d.id));
      if (dirtyWithKey.length > 0) {
        await saveQuestionList(dirtyWithKey);
      }

      const remainingIds = rows
        .filter((r) => !r.verified && hasGradingKey(r) && !dirtyWithKeySet.has(r.id))
        .map((r) => r.id);

      for (let i = 0; i < remainingIds.length; i += 100) {
        const chunk = remainingIds.slice(i, i + 100);
        const { error } = await supabase
          .from("questions")
          .update({ verified: true })
          .eq("paper_id", paperId)
          .in("id", chunk);
        if (error) throw error;
      }

      const verifiedSet = new Set(remainingIds);
      setRows((prev) => prev.map((r) => (verifiedSet.has(r.id) ? { ...r, verified: true } : r)));
      setSavedById((prev) => {
        const next = { ...prev };
        for (const id of remainingIds) {
          const item = next[id];
          if (item) next[id] = { ...item, verified: true };
        }
        return next;
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-paper-question-stats"] }),
        queryClient.invalidateQueries({ queryKey: ["published-paper-summaries"] }),
      ]);
      const totalVerifiedNow = dirtyWithKey.length + remainingIds.length;
      const skippedNoKey = rows.filter((r) => !hasGradingKey(r)).length;
      toast.success(
        skippedNoKey > 0
          ? `${totalVerifiedNow} question(s) verified. ${skippedNoKey} still missing an answer key.`
          : `${totalVerifiedNow} question(s) verified.`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not verify remaining questions.");
    } finally {
      setBulkStatus(null);
    }
  }

  async function insertQuestionAt(insertIndex: number) {
    setBulkStatus("Adding question…");
    try {
      const clamped = Math.max(0, Math.min(rows.length, insertIndex));
      const newPosition = clamped + 1;
      const shiftedRows = rows.slice(clamped).map((row, offset) => ({
        row,
        nextPosition: newPosition + offset + 1,
      }));
      if (shiftedRows.length > 0) {
        await persistPositionsBatch(
          [...shiftedRows]
            .reverse()
            .map(({ row, nextPosition }) => ({ id: row.id, position: nextPosition })),
        );
      }

      const previousRow = clamped > 0 ? rows[clamped - 1] : rows[0];
      const { data: inserted, error } = await supabase
        .from("questions")
        .insert({
          paper_id: paperId,
          position: newPosition,
          text: "",
          options: ["", "", "", ""],
          correct_index: null,
          question_type: "mcq",
          nat_answer_min: null,
          nat_answer_max: null,
          marks: 1,
          verified: false,
          source_page: previousRow?.source_page ?? null,
        })
        .select(
          "id, position, text, options, correct_index, question_type, nat_answer_min, nat_answer_max, marks, verified, source_page",
        )
        .single();
      if (error) throw error;

      const created = toEditable(inserted);
      const posById = new Map(shiftedRows.map(({ row, nextPosition }) => [row.id, nextPosition]));

      setRows((prev) => {
        const updated = prev.map((r) => {
          const np = posById.get(r.id);
          return np !== undefined ? { ...r, position: np } : r;
        });
        updated.splice(clamped, 0, created);
        return updated;
      });
      setSavedById((prev) => {
        const next: Record<string, EditableQuestion> = { ...prev, [created.id]: created };
        for (const [id, np] of posById) {
          const item = next[id];
          if (item) next[id] = { ...item, position: np };
        }
        return next;
      });
      setFilter("all");
      setSearch("");
      setEditingIds((prev) => ({ ...prev, [created.id]: true }));
      await queryClient.invalidateQueries({ queryKey: ["admin-paper-question-stats"] });
      toast.success(`Added blank question at Q${clamped + 1}.`);
      window.setTimeout(() => {
        document.getElementById(`review-q-${created.id}`)?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }, 40);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add question.");
    } finally {
      setBulkStatus(null);
    }
  }

  async function confirmDeleteQuestion() {
    if (!deletingTarget) return;
    const { row: target, displayNumber } = deletingTarget;
    setBulkStatus("Deleting…");
    try {
      const { error } = await supabase.from("questions").delete().eq("id", target.id);
      if (error) throw error;

      const targetIndex = rows.findIndex((r) => r.id === target.id);
      const remaining = rows.filter((r) => r.id !== target.id);
      const shiftedUpdates =
        targetIndex >= 0
          ? remaining
              .slice(targetIndex)
              .map((r, offset) => ({ id: r.id, position: targetIndex + offset + 1 }))
          : [];
      if (shiftedUpdates.length > 0) {
        await persistPositionsBatch(shiftedUpdates);
      }

      const posById = new Map(shiftedUpdates.map((item) => [item.id, item.position]));
      setRows(
        remaining.map((r) => {
          const np = posById.get(r.id);
          return np !== undefined ? { ...r, position: np } : r;
        }),
      );
      setSavedById((prev) => {
        const next = { ...prev };
        delete next[target.id];
        for (const [id, np] of posById) {
          const item = next[id];
          if (item) next[id] = { ...item, position: np };
        }
        return next;
      });
      setDeletingTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["admin-paper-question-stats"] });
      toast.success(`Deleted Q${displayNumber}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete question.");
    } finally {
      setBulkStatus(null);
    }
  }

  async function commitPublish(nextPublished: boolean) {
    if (!paper) return;
    const { error } = await supabase
      .from("papers")
      .update({ published: nextPublished })
      .eq("id", paper.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    await refetchPaper();
    toast.success(nextPublished ? "Paper published to Library." : "Paper unpublished.");
  }

  async function togglePublish() {
    if (!paper) return;
    if (!paper.published) {
      const missing = rows.filter((r) => !hasGradingKey(r)).length;
      if (missing > 0) {
        toast.error(`${missing} question(s) still have no correct answer marked.`);
        return;
      }
      if (unverifiedCount > 0) {
        setPublishWarningOpen(true);
        return;
      }
    }
    await commitPublish(!paper.published);
  }

  const verifiedCount = rows.filter((r) => r.verified).length;
  const unverifiedCount = rows.length - verifiedCount;
  const missingKeyCount = rows.filter((r) => !hasGradingKey(r)).length;

  const indexedRows = useMemo(
    () => rows.map((row, index) => ({ row, displayNumber: index + 1 })),
    [rows],
  );

  const filteredEntries = useMemo(() => {
    const query = search.trim().toLowerCase();
    return indexedRows.filter(({ row, displayNumber }) => {
      if (!matchesReviewFilter(row, filter)) return false;
      if (!query) return true;
      if (`q${displayNumber}` === query || String(displayNumber) === query) return true;
      if (row.text.toLowerCase().includes(query)) return true;
      return row.options.some((opt) => opt.toLowerCase().includes(query));
    });
  }, [filter, indexedRows, search]);

  function jumpToQuestion(rowId: string) {
    const visible = filteredEntries.some((entry) => entry.row.id === rowId);
    if (!visible) {
      setFilter("all");
      setSearch("");
    }
    window.setTimeout(
      () => {
        document.getElementById(`review-q-${rowId}`)?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      },
      visible ? 0 : 40,
    );
  }

  if (loading || !role) {
    return (
      <div className="min-h-screen bg-background">
        <AppHeader role={role} email={user?.email} />
        <main className="mx-auto max-w-4xl px-4 py-8 text-sm text-muted-foreground sm:px-5 sm:py-10">
          Loading paper review…
        </main>
      </div>
    );
  }

  if (role !== "admin") {
    return (
      <div className="min-h-screen bg-background">
        <AppHeader role={role} email={user?.email} />
        <main className="mx-auto max-w-5xl px-4 py-8 text-sm text-destructive sm:px-5 sm:py-10">
          Only admin accounts can review papers.
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <AppHeader role={role} email={user?.email} />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-5 sm:py-10">
        <p className="label-eyebrow">Admin mode · Extraction review</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-serif text-3xl tracking-tight">{paper?.title ?? "Paper"}</h1>
              {paper ? (
                <span
                  className={
                    paper.published
                      ? "rounded-full bg-accent-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-accent"
                      : "rounded-full bg-warning-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-warning"
                  }
                >
                  {paper.published ? "Published" : "Draft"}
                </span>
              ) : null}
            </div>
            <p className="mt-1 font-mono text-xs text-muted-foreground">
              {rows.length} questions · {verifiedCount}/{rows.length} verified
              {missingKeyCount > 0 ? ` · ${missingKeyCount} missing key` : ""} ·{" "}
              {paper?.duration_minutes} min
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
            <label className="inline-flex h-9 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-md border border-input px-3 text-sm hover:bg-muted">
              {attaching ?? "Attach original PDF"}
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                disabled={!!attaching}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void attachPdf(f);
                  e.target.value = "";
                }}
              />
            </label>
            <Button variant="outline" size="sm" onClick={() => setViewerPage(null)}>
              Original pages
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link to="/test/$paperId" params={{ paperId }} search={{ mode: "practice" }}>
                <Eye aria-hidden="true" />
                Preview as student
              </Link>
            </Button>
            <Button
              size="sm"
              onClick={togglePublish}
              variant={paper?.published ? "secondary" : "default"}
            >
              {paper?.published ? "Unpublish" : "Publish paper"}
            </Button>
          </div>
        </div>

        {attachedPageCount === 0 && copyablePageSources.length > 0 ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-secondary/40 px-3.5 py-2.5 text-xs">
            <span className="text-muted-foreground">
              No original pages attached here yet. Reuse pages from another paper or attach a PDF
              above.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Source paper to copy original pages from"
                value={copySourceId}
                onChange={(e) => setCopySourceId(e.target.value)}
                className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
                disabled={!!attaching}
              >
                <option value="">Choose paper…</option>
                {copyablePageSources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.title} ({src.pageCount} pages)
                  </option>
                ))}
              </select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!copySourceId || !!attaching}
                onClick={() => void handleCopyPagesFromSource()}
              >
                {attaching === "Copying pages…" ? "Copying…" : "Copy pages"}
              </Button>
            </div>
          </div>
        ) : null}

        <section className="panel mt-6 space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Filter review questions by status"
              className="flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  { key: "all", label: `All (${rows.length})` },
                  { key: "needs_review", label: `Needs review (${unverifiedCount})` },
                  { key: "verified", label: `Verified (${verifiedCount})` },
                  { key: "missing_key", label: `Missing key (${missingKeyCount})` },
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

            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search questions…"
              ariaLabel="Search questions in paper"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={bulkStatus !== null}
                onClick={() => void insertQuestionAt(rows.length)}
              >
                <Plus aria-hidden="true" />
                Add question
              </Button>
              <Button
                type="button"
                size="sm"
                variant={dirtyRows.length > 0 ? "default" : "outline"}
                disabled={bulkStatus !== null || dirtyRows.length === 0}
                onClick={() => void handleSaveAllDirty()}
              >
                <Save aria-hidden="true" />
                {bulkStatus === "Saving edits…" ? "Saving…" : `Save edits (${dirtyRows.length})`}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={bulkStatus !== null || verifiableUnverifiedCount === 0}
                onClick={() => void handleVerifyRemaining()}
              >
                <CheckCheck aria-hidden="true" />
                {bulkStatus === "Verifying…"
                  ? "Verifying…"
                  : `Verify all with key (${verifiableUnverifiedCount})`}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={bulkStatus !== null || formattableCount === 0}
                onClick={handleFormatAllOcr}
              >
                <Sparkles aria-hidden="true" />
                Format OCR ({formattableCount})
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={editAll ? "secondary" : "ghost"}
                onClick={() => setEditAll((v) => !v)}
                aria-pressed={editAll}
              >
                <Pencil aria-hidden="true" />
                {editAll ? "Formatted view" : "Edit raw all"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setMapOpen((open) => !open)}
                aria-expanded={mapOpen}
              >
                {mapOpen ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
                {mapOpen ? "Hide jump strip" : `Question map (${rows.length})`}
              </Button>
            </div>
          </div>

          {mapOpen && rows.length > 0 ? (
            <div className="space-y-2 border-t border-border pt-3">
              <div
                role="navigation"
                aria-label="Question jump strip"
                className="grid grid-cols-[repeat(auto-fill,minmax(2.35rem,1fr))] gap-1.5"
              >
                {indexedRows.map(({ row, displayNumber }) => {
                  const dirty = isQuestionDirty(row, savedById[row.id]);
                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => jumpToQuestion(row.id)}
                      aria-label={`Jump to question ${displayNumber}`}
                      title={`Q${displayNumber}${!hasGradingKey(row) ? " (Missing key)" : row.verified ? " (Verified)" : " (Needs review)"}${dirty ? " · Unsaved" : ""}`}
                      className={`h-8 rounded border font-mono text-xs tabular-nums transition-colors ${getJumpButtonClass(row, dirty)}`}
                    >
                      {displayNumber}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-accent" /> Verified
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-warning" /> Needs review
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-destructive" /> Missing key
                </span>
              </div>
            </div>
          ) : null}
        </section>

        <div className="mt-6 space-y-4">
          {rows.length === 0 ? (
            <div className="panel p-6 text-sm text-muted-foreground">
              No questions in this paper yet. Click <strong>Add question</strong> above to create
              one.
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="panel flex flex-wrap items-center justify-between gap-3 p-6 text-sm text-muted-foreground">
              <span>No questions match this filter.</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setFilter("all");
                  setSearch("");
                }}
              >
                Show all ({rows.length})
              </Button>
            </div>
          ) : null}

          {filteredEntries.map(({ row, displayNumber }) => {
            const dirty = isQuestionDirty(row, savedById[row.id]);
            const isEditing = editAll || Boolean(editingIds[row.id]) || !row.text.trim();
            const rowFormatted = isEditing
              ? formatOcrQuestionForStorage(row.text, row.options)
              : null;

            return (
              <div
                key={row.id}
                id={`review-q-${row.id}`}
                className="panel min-w-0 scroll-mt-20 p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-muted-foreground">
                      Q{displayNumber}
                    </span>
                    {row.question_type === "msq" ? (
                      <span className="rounded-full border border-border bg-secondary px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-foreground">
                        MSQ
                      </span>
                    ) : row.question_type === "nat" ? (
                      <span className="rounded-full border border-border bg-secondary px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-foreground">
                        NAT
                      </span>
                    ) : null}
                    {!isEditing && row.source_page ? (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        · p. {row.source_page}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {dirty ? (
                      <span className="rounded-full border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
                        Unsaved
                      </span>
                    ) : null}
                    {!hasGradingKey(row) ? (
                      <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-[11px] font-medium text-destructive">
                        Missing key
                      </span>
                    ) : null}
                    <span
                      className={
                        row.verified
                          ? "rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-accent"
                          : "rounded-full bg-warning-soft px-2.5 py-0.5 text-[11px] font-medium text-warning"
                      }
                    >
                      {row.verified ? "Verified" : "Needs review"}
                    </span>
                  </div>
                </div>

                {isEditing ? (
                  <>
                    <QuestionTextEditor
                      value={row.text}
                      options={row.options}
                      onChange={(nextText) => patchRow(row.id, { text: nextText })}
                      canAutoFormat={Boolean(rowFormatted?.changed)}
                      onAutoFormat={() => {
                        if (rowFormatted?.changed) {
                          patchRow(row.id, {
                            text: rowFormatted.text,
                            options: rowFormatted.options,
                          });
                        }
                      }}
                    />
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="text-xs text-muted-foreground">Original page</span>
                      <Input
                        type="number"
                        min={1}
                        className="h-8 w-20"
                        value={row.source_page ?? ""}
                        onChange={(e) =>
                          patchRow(row.id, {
                            source_page: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setViewerPage(row.source_page)}
                      >
                        View
                      </Button>
                      {row.source_page && !splitFigureNotice(row.text).figureNotice ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            patchRow(row.id, {
                              text: `${row.text.trimEnd()}\n\n[Figure: shown on the original paper's page ${row.source_page}]`,
                            })
                          }
                        >
                          + Flag figure
                        </Button>
                      ) : null}
                    </div>

                    <QuestionOptionsEditor
                      options={row.options}
                      correctIndex={row.correct_index}
                      correctIndices={row.correct_indices}
                      questionType={row.question_type}
                      natAnswerMin={row.nat_answer_min}
                      natAnswerMax={row.nat_answer_max}
                      onChangeOptions={(next) => patchRow(row.id, { options: next })}
                      onChangeCorrectIndex={(optionIndex) =>
                        patchRow(row.id, { correct_index: optionIndex })
                      }
                      onChangeCorrectIndices={(nextIndices) =>
                        patchRow(row.id, { correct_indices: nextIndices })
                      }
                      onChangeQuestionType={(nextType) =>
                        patchRow(row.id, {
                          question_type: nextType,
                          ...(nextType === "nat"
                            ? { options: [], correct_index: null, correct_indices: null }
                            : nextType === "msq"
                              ? {
                                  options: row.options.length > 0 ? row.options : ["", "", "", ""],
                                  correct_index: null,
                                  correct_indices:
                                    row.correct_indices ??
                                    (row.correct_index !== null ? [row.correct_index] : null),
                                  nat_answer_min: null,
                                  nat_answer_max: null,
                                }
                              : {
                                  options: row.options.length > 0 ? row.options : ["", "", "", ""],
                                  correct_index:
                                    row.correct_index ?? row.correct_indices?.[0] ?? null,
                                  correct_indices: null,
                                  nat_answer_min: null,
                                  nat_answer_max: null,
                                }),
                        })
                      }
                      onChangeNatRange={(min, max) =>
                        patchRow(row.id, { nat_answer_min: min, nat_answer_max: max })
                      }
                    />
                  </>
                ) : (
                  <>
                    <div className="mt-3">
                      <FormattedQuestion
                        text={row.text}
                        options={row.options}
                        sourcePage={row.source_page}
                        onOpenOriginalPage={() => setViewerPage(row.source_page)}
                        compact
                      />
                    </div>
                    <FormattedOptionsPicker
                      options={row.options}
                      correctIndex={row.correct_index}
                      correctIndices={row.correct_indices}
                      questionType={row.question_type}
                      natAnswerMin={row.nat_answer_min}
                      natAnswerMax={row.nat_answer_max}
                      onChangeCorrectIndex={(optionIndex) =>
                        patchRow(row.id, { correct_index: optionIndex })
                      }
                      onChangeCorrectIndices={(nextIndices) =>
                        patchRow(row.id, { correct_indices: nextIndices })
                      }
                      onChangeNatRange={(min, max) =>
                        patchRow(row.id, { nat_answer_min: min, nat_answer_max: max })
                      }
                    />
                  </>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    disabled={bulkStatus !== null}
                    onClick={() => void saveSingleQuestion(row, displayNumber)}
                  >
                    Save &amp; verify
                  </Button>
                  {!editAll ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setEditingIds((prev) => ({ ...prev, [row.id]: !prev[row.id] }))
                      }
                    >
                      {isEditing ? (
                        <>
                          <Check aria-hidden="true" />
                          Done editing
                        </>
                      ) : (
                        <>
                          <Pencil aria-hidden="true" />
                          Edit text
                        </>
                      )}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={bulkStatus !== null}
                    onClick={() => void insertQuestionAt(displayNumber)}
                  >
                    <Plus aria-hidden="true" />
                    Insert after
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={bulkStatus !== null}
                    onClick={() => setDeletingTarget({ row, displayNumber })}
                  >
                    Delete
                  </Button>
                  <span className="ml-auto flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
                    marks
                    <Input
                      className="h-8 w-16"
                      type="number"
                      min={1}
                      value={row.marks}
                      onChange={(e) => patchRow(row.id, { marks: Number(e.target.value) || 1 })}
                    />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </main>
      {viewerPage !== undefined ? (
        <PageViewer
          key={String(viewerPage)}
          paperId={paperId}
          initialPage={viewerPage}
          referencedPages={referencedPages}
          onDeletePages={handleDeleteOriginalPages}
          onClose={() => setViewerPage(undefined)}
        />
      ) : null}

      <AlertDialog
        open={deletingTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingTarget(null);
        }}
      >
        <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Q{deletingTarget?.displayNumber}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes Q{deletingTarget?.displayNumber} from{" "}
              <strong className="font-medium text-foreground">{paper?.title}</strong> and renumbers
              subsequent questions.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={bulkStatus !== null}
              onClick={() => void confirmDeleteQuestion()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {bulkStatus === "Deleting…" ? "Deleting…" : "Delete question"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={publishWarningOpen} onOpenChange={setPublishWarningOpen}>
        <AlertDialogContent className="w-[calc(100vw-2rem)] max-w-md rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>Publish with unverified questions?</AlertDialogTitle>
            <AlertDialogDescription>
              {unverifiedCount} of {rows.length} questions are still marked{" "}
              <strong className="font-medium text-foreground">Needs review</strong>. Students will
              be able to sit this paper immediately in the Library.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep reviewing</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setPublishWarningOpen(false);
                void commitPublish(true);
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
