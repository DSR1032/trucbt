import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { MathText } from "@/components/MathText";
import { PageViewer } from "@/components/PageViewer";
import { QuestionOptionsEditor } from "@/components/QuestionOptionsEditor";
import { renderPdfPages } from "@/lib/pdf";
import { useQueryClient } from "@tanstack/react-query";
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
import { Textarea } from "@/components/ui/textarea";
import { splitFigureNotice } from "@/lib/format";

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
  marks: number;
  verified: boolean;
  source_page: number | null;
};

function PaperReview() {
  const { paperId } = Route.useParams();
  const { role, user, loading } = useSession();
  const [rows, setRows] = useState<EditableQuestion[]>([]);
  const [viewerPage, setViewerPage] = useState<number | null | undefined>(undefined);
  const [attaching, setAttaching] = useState<string | null>(null);
  const [publishWarningOpen, setPublishWarningOpen] = useState(false);
  const queryClient = useQueryClient();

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
      await queryClient.invalidateQueries({ queryKey: ["paper-page-list", paperId] });
      await queryClient.invalidateQueries({ queryKey: ["paper-page", paperId] });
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
        .select("id, position, text, options, correct_index, marks, verified, source_page")
        .eq("paper_id", paperId)
        .order("position", { ascending: true });
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (!questions) return;
    setRows(
      questions.map((q) => ({
        id: q.id,
        position: q.position,
        text: q.text,
        options: Array.isArray(q.options) ? (q.options as string[]) : [],
        correct_index: q.correct_index,
        marks: q.marks,
        verified: q.verified,
        source_page: q.source_page,
      })),
    );
  }, [questions]);

  function patch(index: number, next: Partial<EditableQuestion>) {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...next } : row)));
  }

  async function saveQuestion(row: EditableQuestion) {
    const { error } = await supabase
      .from("questions")
      .update({
        text: row.text,
        options: row.options,
        correct_index: row.correct_index,
        marks: row.marks,
        verified: true,
        source_page: row.source_page,
      })
      .eq("id", row.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, verified: true } : r)));
    toast.success("Question saved.");
  }

  async function deleteQuestion(id: string) {
    const { error } = await supabase.from("questions").delete().eq("id", id);
    if (error) {
      toast.error(error.message);
      return;
    }
    setRows((prev) => prev.filter((r) => r.id !== id));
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
      const missing = rows.filter((r) => r.correct_index === null).length;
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
          <h1 className="min-w-0 font-serif text-3xl tracking-tight">{paper?.title ?? "Paper"}</h1>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
            <span className="w-full font-mono text-xs text-muted-foreground sm:w-auto">
              {rows.length} questions · {verifiedCount}/{rows.length} verified ·{" "}
              {paper?.duration_minutes} min
            </span>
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
            <Button variant="outline" onClick={() => setViewerPage(null)}>
              Original pages
            </Button>
            <Button onClick={togglePublish} variant={paper?.published ? "secondary" : "default"}>
              {paper?.published ? "Unpublish" : "Publish paper"}
            </Button>
          </div>
        </div>

        <div className="mt-7 space-y-4">
          {rows.map((row, index) => (
            <div key={row.id} className="panel min-w-0 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs text-muted-foreground">Q{index + 1}</span>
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

              <Textarea
                className="mt-3"
                rows={2}
                value={row.text}
                onChange={(e) => patch(index, { text: e.target.value })}
              />
              <div className="mt-3 border-t border-border pt-3 font-serif leading-relaxed">
                <MathText text={row.text} />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">Original page</span>
                <Input
                  type="number"
                  min={1}
                  className="h-8 w-20"
                  value={row.source_page ?? ""}
                  onChange={(e) =>
                    patch(index, { source_page: e.target.value ? Number(e.target.value) : null })
                  }
                />
                <Button size="sm" variant="outline" onClick={() => setViewerPage(row.source_page)}>
                  View
                </Button>
                {row.source_page && !splitFigureNotice(row.text).figureNotice ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      patch(index, {
                        text: `${row.text.trimEnd()}\n[Figure: shown on the original paper's page ${row.source_page}]`,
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
                onChangeOptions={(next) => patch(index, { options: next })}
                onChangeCorrectIndex={(optionIndex) => patch(index, { correct_index: optionIndex })}
              />

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={() => saveQuestion(row)}>
                  Save &amp; verify
                </Button>
                <Button size="sm" variant="outline" onClick={() => deleteQuestion(row.id)}>
                  Delete
                </Button>
                <span className="ml-auto flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
                  marks
                  <Input
                    className="h-8 w-16"
                    type="number"
                    min={1}
                    value={row.marks}
                    onChange={(e) => patch(index, { marks: Number(e.target.value) || 1 })}
                  />
                </span>
              </div>
            </div>
          ))}
        </div>
      </main>
      {viewerPage !== undefined ? (
        <PageViewer
          key={String(viewerPage)}
          paperId={paperId}
          initialPage={viewerPage}
          onClose={() => setViewerPage(undefined)}
        />
      ) : null}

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
