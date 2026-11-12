import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { MathText } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { renderPdfPages } from "@/lib/pdf";
import { extractQuestionsFromPages, fetchPageHtml, type ExtractedQuestion } from "@/lib/exam.functions";
import { htmlToText, chunkText, dedupeQuestions } from "@/lib/html";
import { parseStructuredCbt } from "@/lib/cbt-parse";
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
  const fetchHtml = useServerFn(fetchPageHtml);

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [duration, setDuration] = useState(30);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [questions, setQuestions] = useState<ExtractedQuestion[]>([]);

  const [url, setUrl] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [pageImages, setPageImages] = useState<Record<number, string>>({});

  async function runChunks(chunks: Array<{ pages?: string[]; text?: string }>, label: (i: number) => string) {
    const all: ExtractedQuestion[] = [];
    let failed = 0;
    for (let i = 0; i < chunks.length; i += 1) {
      setStatus(`${label(i)} · ${all.length} questions so far`);
      setProgress(Math.round((i / chunks.length) * 100));
      let ok = false;
      for (let attempt = 0; attempt < 2 && !ok; attempt += 1) {
        try {
          const result = await extract({ data: chunks[i] });
          all.push(...result.questions);
          ok = true;
        } catch (error) {
          if (attempt === 1) {
            failed += 1;
            console.error("chunk failed", i, error);
          }
        }
      }
      setQuestions(dedupeQuestions([...all]));
    }
    setProgress(null);
    const final = dedupeQuestions(all);
    setQuestions(final);
    setStatus(
      `${final.length} questions found.${failed ? ` ${failed} part(s) could not be read — add any missing questions after saving.` : ""} Review them below.`,
    );
    return final;
  }

  async function extractFromHtml(html: string, name: string) {
    const structured = parseStructuredCbt(html);
    if (structured) {
      setQuestions(structured.questions);
      setPageImages(structured.pages);
      setSourceName(name);
      if (!title) setTitle(structured.title);
      if (structured.subject && !subject) setSubject(structured.subject);
      setDuration(structured.durationMinutes);
      setStatus(
        `${structured.questions.length} questions read straight from the page's saved data — exact text, options and the file's answer key.` +
          (structured.notes.length ? ` ${structured.notes.join(" ")}` : "") +
          " Review them below.",
      );
      return;
    }
    const text = htmlToText(html);
    if (text.length < 20) throw new Error("No readable text was found on that page.");
    const chunks = chunkText(text).map((t) => ({ text: t }));
    await runChunks(chunks, (i) => `Reading part ${i + 1} of ${chunks.length}`);
    setSourceName(name);
    if (!title) setTitle(name);
  }

  async function handleExtract() {
    if (!file) return;
    setBusy(true);
    setQuestions([]);
    setPageImages({});
    try {
      const isHtml = /\.html?$/i.test(file.name) || file.type === "text/html";
      if (isHtml) {
        setStatus("Reading the web page…");
        await extractFromHtml(await file.text(), file.name.replace(/\.html?$/i, ""));
      } else {
        setStatus("Reading the PDF pages…");
        const pages = await renderPdfPages(file);
        if (pages.length === 0) throw new Error("That PDF has no readable pages.");
        setPageImages(Object.fromEntries(pages.map((img, i) => [i + 1, img])));
        const chunks: Array<{ pages: string[] }> = [];
        for (let i = 0; i < pages.length; i += 2) chunks.push({ pages: pages.slice(i, i + 2) });
        await runChunks(chunks, (i) => {
          const start = i * 2 + 1;
          const end = Math.min(start + 1, pages.length);
          return `Reading pages ${start}${end > start ? `–${end}` : ""} of ${pages.length}`;
        });
        setSourceName(file.name);
        if (!title) setTitle(file.name.replace(/\.pdf$/i, ""));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Extraction failed.");
      setStatus(null);
      setProgress(null);
    } finally {
      setBusy(false);
    }
  }

  async function handleExtractUrl() {
    const link = url.trim();
    if (!link) return;
    setBusy(true);
    setQuestions([]);
    setPageImages({});
    setStatus("Opening the link…");
    try {
      const result = await fetchHtml({ data: { url: link } });
      if (result.error) throw new Error(result.error);
      let name = link;
      try {
        name = new URL(link).hostname;
      } catch {
        /* keep link */
      }
      await extractFromHtml(result.html, name);
      setSourceName(link);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not read that link.");
      setStatus(null);
      setProgress(null);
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
          source_filename: sourceName ?? file?.name ?? null,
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
        source_page: q.page ?? null,
      }));
      if (rows.length > 0) {
        const { error: insertError } = await supabase.from("questions").insert(rows);
        if (insertError) throw insertError;
      }

      const pageEntries = Object.entries(pageImages);
      for (const [pageNo, image] of pageEntries) {
        setStatus(`Saving original pages… ${pageNo}`);
        const { error: pageError } = await supabase
          .from("paper_pages")
          .insert({ paper_id: paper.id, page: Number(pageNo), image });
        if (pageError) throw pageError;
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
                  Question paper file (PDF or saved web page)
                </Label>
                <Input
                  id="pdf"
                  type="file"
                  accept="application/pdf,.pdf,.html,.htm,text/html"
                  className="mt-2"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
                <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                  PDFs up to 60 pages, read 2 pages at a time.
                </p>
                <Button className="mt-3 w-full" disabled={!file || busy} onClick={handleExtract}>
                  {busy ? "Working…" : "Extract questions"}
                </Button>

                <div className="my-5 flex items-center gap-3 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
                </div>

                <Label htmlFor="url" className="text-xs text-muted-foreground">
                  Test page link
                </Label>
                <Input
                  id="url"
                  type="text"
                  inputMode="url"
                  placeholder="https://…"
                  className="mt-2"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
                <Button variant="outline" className="mt-3 w-full" disabled={!url.trim() || busy} onClick={handleExtractUrl}>
                  Fetch link & extract
                </Button>
                <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                  If the link needs a login, save the page (Ctrl+S) and upload the file instead.
                </p>

                {status ? <p className="mt-3 text-sm text-muted-foreground">{status}</p> : null}
                {progress !== null ? (
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} />
                  </div>
                ) : null}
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
                      <div className="mt-3 border-t border-border pt-3 font-serif leading-relaxed">
                        <MathText text={question.text} />
                      </div>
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
                            <span className="min-w-0 text-sm">
                              <MathText text={option} />
                            </span>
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
