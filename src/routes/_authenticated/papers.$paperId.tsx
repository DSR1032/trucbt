import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { MathText } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { OPTION_LETTERS } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/papers/$paperId")({
  head: () => ({
    meta: [
      { title: "Review questions — Quillmark" },
      { name: "description", content: "Review and edit the questions extracted from a paper." },
      { property: "og:title", content: "Review questions — Quillmark" },
      { property: "og:description", content: "Review and edit the questions extracted from a paper." },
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
};

function PaperReview() {
  const { paperId } = Route.useParams();
  const { role, user } = useSession();
  const [rows, setRows] = useState<EditableQuestion[]>([]);

  const { data: paper, refetch: refetchPaper } = useQuery({
    queryKey: ["paper", paperId],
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
    queryFn: async () => {
      const { data, error } = await supabase
        .from("questions")
        .select("id, position, text, options, correct_index, marks, verified")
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

  async function togglePublish() {
    if (!paper) return;
    const missing = rows.filter((r) => r.correct_index === null).length;
    if (!paper.published && missing > 0) {
      toast.error(`${missing} question(s) still have no correct answer marked.`);
      return;
    }
    await supabase.from("papers").update({ published: !paper.published }).eq("id", paper.id);
    await refetchPaper();
  }

  if (role && role !== "admin") {
    return (
      <div className="min-h-screen bg-background">
        <AppHeader role={role} email={user?.email} />
        <main className="mx-auto max-w-5xl px-5 py-10 text-sm text-destructive">
          Only admin accounts can review papers.
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <AppHeader role={role} email={user?.email} />
      <main className="mx-auto max-w-4xl px-5 py-10">
        <p className="label-eyebrow">Admin mode · Extraction review</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <h1 className="font-serif text-3xl tracking-tight">{paper?.title ?? "Paper"}</h1>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">
              {rows.length} questions · {paper?.duration_minutes} min
            </span>
            <Button onClick={togglePublish} variant={paper?.published ? "secondary" : "default"}>
              {paper?.published ? "Unpublish" : "Publish paper"}
            </Button>
          </div>
        </div>

        <div className="mt-7 space-y-4">
          {rows.map((row, index) => (
            <div key={row.id} className="panel p-5">
              <div className="flex items-center justify-between">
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

              <div className="mt-3 space-y-2">
                {row.options.map((option, optionIndex) => (
                  <div key={optionIndex} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => patch(index, { correct_index: optionIndex })}
                      className={
                        row.correct_index === optionIndex
                          ? "grid size-7 shrink-0 place-items-center rounded-full bg-accent font-mono text-xs text-accent-foreground"
                          : "grid size-7 shrink-0 place-items-center rounded-full border border-border font-mono text-xs text-muted-foreground"
                      }
                    >
                      {OPTION_LETTERS[optionIndex]}
                    </button>
                    <Input
                      value={option}
                      onChange={(e) =>
                        patch(index, {
                          options: row.options.map((o, i) =>
                            i === optionIndex ? e.target.value : o,
                          ),
                        })
                      }
                    />
                    <span className="min-w-0 text-sm">
                      <MathText text={option} />
                    </span>
                  </div>
                ))}
                <button
                  type="button"
                  className="font-mono text-[11px] text-accent hover:underline"
                  onClick={() => patch(index, { options: [...row.options, ""] })}
                >
                  + add option
                </button>
              </div>

              <div className="mt-4 flex items-center gap-2">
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
    </div>
  );
}
