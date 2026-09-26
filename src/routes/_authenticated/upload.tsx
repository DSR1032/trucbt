import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { renderPdfPages } from "@/lib/pdf";
import { extractQuestionsFromPages, type ExtractedQuestion } from "@/lib/exam.functions";
import { OPTION_LETTERS } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/upload")({
  head: () => ({
    meta: [
      { title: "Upload a paper — Quillmark" },
      { name: "description", content: "Upload a question paper PDF and extract its questions." },
      { property: "og:title", content: "Upload a paper — Quillmark" },
      { property: "og:description", content: "Upload a question paper PDF and extract its questions." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: UploadPage,
});

function UploadPage() {
  const { role, user } = useSession();
  const navigate = useNavigate();
  const extract = useServerFn(extractQuestionsFromPages);

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [duration, setDuration] = useState(30);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [questions, setQuestions] = useState<ExtractedQuestion[]>([]);

  async function handleExtract() {
    if (!file) return;
    setBusy(true);
    setStatus("Reading the PDF pages…");
    try {
      const pages = await renderPdfPages(file);
      if (pages.length === 0) throw new Error("That PDF has no readable pages.");
      setStatus(`Running OCR on ${pages.length} page${pages.length > 1 ? "s" : ""}…`);
      const result = await extract({ data: { pages } });
      setQuestions(result.questions);
      setStatus(`${result.questions.length} questions found. Review them below.`);
      if (!title) setTitle(file.name.replace(/\.pdf$/i, ""));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Extraction failed.");
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  function updateQuestion(index: number, patch: Partial<ExtractedQuestion>) {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  }

  async function handleSave() {
    if (!user) return;
    if (!title.trim()) {
      toast.error("Give the paper a title.");
      return;
    }
    setBusy(true);
    try {
      const { data: paper, error } = await supabase
        .from("papers")
        .insert({
          title: title.trim(),
          subject: subject.trim() || null,
          duration_minutes: duration,
          source_filename: file?.name ?? null,
          created_by: user.id,
        })
        .select("id")
        .single();
      if (error) throw error;

      const rows = questions.map((q, index) => ({
        paper_id: paper.id,
        position: index + 1,
        text: q.text,
        options: q.options,
        correct_index: q.correctIndex,
        marks: q.marks,
        ocr_confidence: q.confidence,
      }));
      if (rows.length > 0) {
        const { error: insertError } = await supabase.from("questions").insert(rows);
        if (insertError) throw insertError;
      }

      toast.success("Paper saved. Review and publish it when ready.");
      navigate({ to: "/papers/$paperId", params: { paperId: paper.id } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the paper.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <AppHeader role={role} email={user?.email} />
      <main className="mx-auto max-w-5xl px-5 py-10">
        <p className="label-eyebrow">Admin mode · New paper</p>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">Upload a question paper</h1>

        {role !== "admin" ? (
          <p className="mt-6 text-sm text-destructive">Only admin accounts can upload papers.</p>
        ) : (
          <>
            <div className="mt-7 grid gap-5 lg:grid-cols-[1fr_1fr]">
              <div className="panel p-6">
                <Label htmlFor="pdf" className="text-xs text-muted-foreground">
                  Question paper PDF
                </Label>
                <Input
                  id="pdf"
                  type="file"
                  accept="application/pdf"
                  className="mt-2"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
                <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                  Up to 8 pages are read per upload.
                </p>
                <Button className="mt-4 w-full" disabled={!file || busy} onClick={handleExtract}>
                  {busy ? "Working…" : "Run OCR"}
                </Button>
                {status ? <p className="mt-3 text-sm text-muted-foreground">{status}</p> : null}
              </div>

              <div className="panel space-y-4 p-6">
                <div className="space-y-1.5">
                  <Label htmlFor="title" className="text-xs text-muted-foreground">
                    Paper title
                  </Label>
                  <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="subject" className="text-xs text-muted-foreground">
                    Subject
                  </Label>
                  <Input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="duration" className="text-xs text-muted-foreground">
                    Time limit (minutes)
                  </Label>
                  <Input
                    id="duration"
                    type="number"
                    min={1}
                    value={duration}
                    onChange={(e) => setDuration(Number(e.target.value) || 1)}
                  />
                </div>
              </div>
            </div>

            {questions.length > 0 ? (
              <div className="mt-10">
                <div className="flex items-center justify-between">
                  <h2 className="font-serif text-2xl tracking-tight">Review extracted questions</h2>
                  <Button onClick={handleSave} disabled={busy}>
                    Save paper
                  </Button>
                </div>

                <div className="mt-5 space-y-4">
                  {questions.map((question, index) => (
                    <div key={index} className="panel p-5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs text-muted-foreground">
                          Q{index + 1}
                        </span>
                        {question.confidence !== null ? (
                          <span className="font-mono text-[11px] text-muted-foreground">
                            confidence {Math.round(question.confidence * 100)}%
                          </span>
                        ) : null}
                      </div>
                      <Textarea
                        className="mt-3"
                        rows={2}
                        value={question.text}
                        onChange={(e) => updateQuestion(index, { text: e.target.value })}
                      />
                      <div className="mt-3 space-y-2">
                        {question.options.map((option, optionIndex) => (
                          <div key={optionIndex} className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateQuestion(index, { correctIndex: optionIndex })}
                              className={
                                question.correctIndex === optionIndex
                                  ? "grid size-7 shrink-0 place-items-center rounded-full bg-accent font-mono text-xs text-accent-foreground"
                                  : "grid size-7 shrink-0 place-items-center rounded-full border border-border font-mono text-xs text-muted-foreground"
                              }
                            >
                              {OPTION_LETTERS[optionIndex]}
                            </button>
                            <Input
                              value={option}
                              onChange={(e) =>
                                updateQuestion(index, {
                                  options: question.options.map((o, i) =>
                                    i === optionIndex ? e.target.value : o,
                                  ),
                                })
                              }
                            />
                          </div>
                        ))}
                        <button
                          type="button"
                          className="font-mono text-[11px] text-accent hover:underline"
                          onClick={() =>
                            updateQuestion(index, { options: [...question.options, ""] })
                          }
                        >
                          + add option
                        </button>
                      </div>
                      {question.correctIndex === null ? (
                        <p className="mt-3 font-mono text-[11px] text-warning">
                          Pick the correct option — unanswered questions score zero.
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
