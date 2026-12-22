import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Check, Pencil, Sparkles, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { FormattedQuestion } from "@/components/FormattedQuestion";
import { NegativeMarkingSelect } from "@/components/NegativeMarkingSelect";
import { PageViewer } from "@/components/PageViewer";
import { FormattedOptionsPicker, QuestionTextEditor } from "@/components/QuestionEditorFields";
import { QuestionOptionsEditor } from "@/components/QuestionOptionsEditor";
import {
  hasGradingKey,
  isMissingColumnError,
  normalizeNatRangeForSave,
  normalizeOptionIndices,
  type NegativeMarkingMode,
} from "@/lib/scoring";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { renderPdfPages } from "@/lib/pdf";
import { formatOcrQuestionForStorage } from "@/lib/question-format";
import {
  extractQuestionsFromPages,
  fetchPageHtml,
  type ExtractedQuestion,
} from "@/lib/exam.functions";
import { htmlToText, chunkText, dedupeQuestions } from "@/lib/html";
import { parseStructuredCbt } from "@/lib/cbt-parse";

export const Route = createFileRoute("/_authenticated/upload")({
  head: () => ({
    meta: [
      { title: "Upload a paper — TruCBT" },
      { name: "description", content: "Upload a question paper PDF and extract its questions." },
      { property: "og:title", content: "Upload a paper — TruCBT" },
      {
        property: "og:description",
        content: "Upload a question paper PDF and extract its questions.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: UploadPage,
});

function UploadPage() {
  const { role, user, loading } = useSession();
  const navigate = useNavigate();
  const extract = useServerFn(extractQuestionsFromPages);
  const fetchHtml = useServerFn(fetchPageHtml);

  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [duration, setDuration] = useState(30);
  const [negativeMarking, setNegativeMarking] = useState<NegativeMarkingMode>("none");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [questions, setQuestions] = useState<ExtractedQuestion[]>([]);

  const [url, setUrl] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [pageImages, setPageImages] = useState<Record<number, string>>({});
  const [editingIndices, setEditingIndices] = useState<Record<number, boolean>>({});
  const [viewerPage, setViewerPage] = useState<number | null | undefined>(undefined);

  async function runChunks(
    chunks: Array<{ pages?: string[]; pageNumbers?: number[]; text?: string }>,
    label: (i: number) => string,
  ) {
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
    const final = dedupeQuestions(all).map((q) => {
      if (q.questionType === "nat") {
        const formatted = formatOcrQuestionForStorage(q.text, []);
        return { ...q, text: formatted.text, options: [] };
      }
      const formatted = formatOcrQuestionForStorage(q.text, q.options);
      return { ...q, text: formatted.text, options: formatted.options };
    });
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
      if (/gate/i.test(structured.title)) setNegativeMarking("one_third");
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

  function selectPaperFile(candidate: File | null) {
    if (!candidate) {
      setFile(null);
      return;
    }
    const valid =
      /\.(pdf|html?)$/i.test(candidate.name) ||
      candidate.type === "application/pdf" ||
      candidate.type === "text/html";
    if (!valid) {
      toast.error("Please choose a PDF or saved HTML file.");
      return;
    }
    setFile(candidate);
  }

  async function handleExtract() {
    if (!file) return;
    setBusy(true);
    setQuestions([]);
    setPageImages({});
    setEditingIndices({});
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
        const chunks: Array<{ pages: string[]; pageNumbers: number[] }> = [];
        for (let i = 0; i < pages.length; i += 2) {
          const slice = pages.slice(i, i + 2);
          chunks.push({
            pages: slice,
            pageNumbers: slice.map((_, idx) => i + idx + 1),
          });
        }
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
    setEditingIndices({});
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
      let paper: { id: string } | null = null;
      const { data: fullPaper, error } = await supabase
        .from("papers")
        .insert({
          title: title.trim(),
          subject: subject.trim() || null,
          duration_minutes: duration,
          negative_marking: negativeMarking,
          source_filename: sourceName ?? file?.name ?? null,
          created_by: user.id,
        })
        .select("id")
        .single();
      if (error && isMissingColumnError(error)) {
        const { data: fallbackPaper, error: fallbackError } = await supabase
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
        if (fallbackError) throw fallbackError;
        paper = fallbackPaper;
      } else if (error) {
        throw error;
      } else {
        paper = fullPaper;
      }
      if (!paper) throw new Error("Could not save the paper.");

      const rows = questions.map((q, index) => {
        if (q.questionType === "nat") {
          const range = normalizeNatRangeForSave(q.natAnswerMin, q.natAnswerMax);
          if (!range.valid) {
            throw new Error(`Q${index + 1}: NAT minimum cannot exceed maximum.`);
          }
          return {
            paper_id: paper.id,
            position: index + 1,
            text: q.text,
            options: [],
            correct_index: null,
            correct_indices: null,
            question_type: "nat" as const,
            nat_answer_min: range.min,
            nat_answer_max: range.max,
            marks: q.marks,
            ocr_confidence: q.confidence,
            source_page: q.page ?? null,
          };
        }
        if (q.questionType === "msq") {
          return {
            paper_id: paper.id,
            position: index + 1,
            text: q.text,
            options: q.options,
            correct_index: null,
            correct_indices: normalizeOptionIndices(q.correctIndices),
            question_type: "msq" as const,
            nat_answer_min: null,
            nat_answer_max: null,
            marks: q.marks,
            ocr_confidence: q.confidence,
            source_page: q.page ?? null,
          };
        }
        return {
          paper_id: paper.id,
          position: index + 1,
          text: q.text,
          options: q.options,
          correct_index: q.correctIndex,
          correct_indices: null,
          question_type: "mcq" as const,
          nat_answer_min: null,
          nat_answer_max: null,
          marks: q.marks,
          ocr_confidence: q.confidence,
          source_page: q.page ?? null,
        };
      });
      if (rows.length > 0) {
        const { error: insertError } = await supabase.from("questions").insert(rows);
        if (insertError && isMissingColumnError(insertError)) {
          if (rows.some((r) => r.question_type === "msq")) {
            throw new Error(
              "Live DB is missing MSQ support (migration 0007_add_msq_question_answers.sql). Apply migration 0007 in Lovable Cloud before uploading papers with MSQ questions.",
            );
          }
          const legacyRows = rows.map(({ correct_indices: _omit, ...rest }) => rest);
          const { error: fallbackInsertErr } = await supabase.from("questions").insert(legacyRows);
          if (fallbackInsertErr) throw fallbackInsertErr;
        } else if (insertError) {
          throw insertError;
        }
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
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-5 sm:py-10">
        <p className="label-eyebrow">Admin mode · New paper</p>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">Upload a question paper</h1>

        {loading || !role ? (
          <p className="mt-6 text-sm text-muted-foreground">Loading…</p>
        ) : role !== "admin" ? (
          <p className="mt-6 text-sm text-destructive">Only admin accounts can upload papers.</p>
        ) : (
          <>
            <div className="mt-7 grid gap-5 lg:grid-cols-[1fr_1fr]">
              <div className="panel min-w-0 p-5 sm:p-6">
                <Label htmlFor="pdf" className="text-xs text-muted-foreground">
                  Question paper file (PDF or saved web page)
                </Label>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    const dropped = e.dataTransfer.files[0] ?? null;
                    selectPaperFile(dropped);
                  }}
                  className={
                    dragging
                      ? "mt-2 flex flex-col items-center justify-center rounded-lg border border-dashed border-accent bg-accent-soft/60 px-4 py-5 text-center transition-colors"
                      : "mt-2 flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-secondary/30 px-4 py-5 text-center transition-colors hover:border-accent/50"
                  }
                >
                  <Upload className="size-5 text-muted-foreground" aria-hidden="true" />
                  {file ? (
                    <div className="mt-2 flex max-w-full items-center gap-2">
                      <span className="truncate text-sm font-medium text-foreground">
                        {file.name}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                        ({Math.max(1, Math.round(file.size / 1024))} KB)
                      </span>
                      <button
                        type="button"
                        onClick={() => selectPaperFile(null)}
                        aria-label="Remove selected file"
                        className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                      >
                        <X className="size-3.5" />
                      </button>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-muted-foreground">
                      Drag and drop a PDF or HTML file here, or{" "}
                      <label
                        htmlFor="pdf"
                        className="cursor-pointer font-medium text-accent hover:underline"
                      >
                        browse
                      </label>
                    </p>
                  )}
                  <input
                    id="pdf"
                    type="file"
                    accept="application/pdf,.pdf,.html,.htm,text/html"
                    className="sr-only"
                    onChange={(e) => selectPaperFile(e.target.files?.[0] ?? null)}
                  />
                </div>
                <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                  PDFs up to 80 pages, read 2 pages at a time.
                </p>
                <Button className="mt-3 w-full" disabled={!file || busy} onClick={handleExtract}>
                  {busy ? "Working…" : "Extract questions"}
                </Button>

                <div className="my-5 flex items-center gap-3 text-[11px] uppercase tracking-wider text-muted-foreground">
                  <span className="h-px flex-1 bg-border" /> or{" "}
                  <span className="h-px flex-1 bg-border" />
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
                <Button
                  variant="outline"
                  className="mt-3 w-full"
                  disabled={!url.trim() || busy}
                  onClick={handleExtractUrl}
                >
                  Fetch link & extract
                </Button>
                <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                  If the link needs a login, save the page (Ctrl+S) and upload the file instead.
                </p>

                {status ? <p className="mt-3 text-sm text-muted-foreground">{status}</p> : null}
                {progress !== null ? (
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full bg-primary transition-all"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                ) : null}
              </div>

              <div className="panel min-w-0 space-y-4 p-5 sm:p-6">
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
                  <Input
                    id="subject"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                  />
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
                <NegativeMarkingSelect
                  id="upload-negative-marking"
                  value={negativeMarking}
                  onChange={setNegativeMarking}
                />
              </div>
            </div>

            {questions.length > 0 ? (
              <div className="mt-10">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-serif text-2xl tracking-tight">Review extracted questions</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        let updated = 0;
                        setQuestions((prev) =>
                          prev.map((q) => {
                            const formatted = formatOcrQuestionForStorage(q.text, q.options);
                            if (!formatted.changed) return q;
                            updated += 1;
                            return { ...q, text: formatted.text, options: formatted.options };
                          }),
                        );
                        toast.info(
                          updated > 0
                            ? `Formatted ${updated} question(s).`
                            : "Questions are already cleanly formatted.",
                        );
                      }}
                    >
                      <Sparkles aria-hidden="true" />
                      Format OCR
                    </Button>
                    <Button onClick={handleSave} disabled={busy}>
                      Save paper
                    </Button>
                  </div>
                </div>

                <div className="mt-5 space-y-4">
                  {questions.map((question, index) => {
                    const isEditing = Boolean(editingIndices[index]);
                    const formatted = isEditing
                      ? formatOcrQuestionForStorage(question.text, question.options)
                      : null;
                    return (
                      <div key={index} className="panel min-w-0 p-4 sm:p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs text-muted-foreground">
                            Q{index + 1}
                            {question.page ? ` · p. ${question.page}` : ""}
                          </span>
                          <div className="flex items-center gap-2">
                            {question.confidence !== null ? (
                              <span className="font-mono text-[11px] text-muted-foreground">
                                confidence {Math.round(question.confidence * 100)}%
                              </span>
                            ) : null}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setEditingIndices((prev) => ({ ...prev, [index]: !prev[index] }))
                              }
                            >
                              {isEditing ? (
                                <>
                                  <Check aria-hidden="true" />
                                  Done
                                </>
                              ) : (
                                <>
                                  <Pencil aria-hidden="true" />
                                  Edit text
                                </>
                              )}
                            </Button>
                          </div>
                        </div>

                        {isEditing ? (
                          <>
                            <QuestionTextEditor
                              value={question.text}
                              options={question.options}
                              onChange={(nextText) => updateQuestion(index, { text: nextText })}
                              canAutoFormat={Boolean(formatted?.changed)}
                              onAutoFormat={() => {
                                if (formatted?.changed) {
                                  updateQuestion(index, {
                                    text: formatted.text,
                                    options: formatted.options,
                                  });
                                }
                              }}
                            />
                            {question.page && pageImages[question.page] ? (
                              <div className="mt-3">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setViewerPage(question.page ?? null)}
                                >
                                  View original page (p. {question.page})
                                </Button>
                              </div>
                            ) : null}
                            <QuestionOptionsEditor
                              options={question.options}
                              correctIndex={question.correctIndex}
                              correctIndices={question.correctIndices}
                              questionType={question.questionType}
                              natAnswerMin={question.natAnswerMin}
                              natAnswerMax={question.natAnswerMax}
                              onChangeOptions={(next) => updateQuestion(index, { options: next })}
                              onChangeCorrectIndex={(optionIndex) =>
                                updateQuestion(index, { correctIndex: optionIndex })
                              }
                              onChangeCorrectIndices={(nextIndices) =>
                                updateQuestion(index, { correctIndices: nextIndices })
                              }
                              onChangeQuestionType={(nextType) =>
                                updateQuestion(index, {
                                  questionType: nextType,
                                  ...(nextType === "nat"
                                    ? { options: [], correctIndex: null, correctIndices: null }
                                    : nextType === "msq"
                                      ? {
                                          options:
                                            question.options.length > 0
                                              ? question.options
                                              : ["", "", "", ""],
                                          correctIndex: null,
                                          correctIndices:
                                            question.correctIndices ??
                                            (question.correctIndex !== null
                                              ? [question.correctIndex]
                                              : null),
                                          natAnswerMin: null,
                                          natAnswerMax: null,
                                        }
                                      : {
                                          options:
                                            question.options.length > 0
                                              ? question.options
                                              : ["", "", "", ""],
                                          correctIndex:
                                            question.correctIndex ??
                                            question.correctIndices?.[0] ??
                                            null,
                                          correctIndices: null,
                                          natAnswerMin: null,
                                          natAnswerMax: null,
                                        }),
                                })
                              }
                              onChangeNatRange={(min, max) =>
                                updateQuestion(index, { natAnswerMin: min, natAnswerMax: max })
                              }
                            />
                          </>
                        ) : (
                          <>
                            <div className="mt-3">
                              <FormattedQuestion
                                text={question.text}
                                options={question.options}
                                sourcePage={question.page ?? null}
                                onOpenOriginalPage={
                                  question.page && pageImages[question.page]
                                    ? () => setViewerPage(question.page ?? null)
                                    : undefined
                                }
                                compact
                              />
                            </div>
                            <FormattedOptionsPicker
                              options={question.options}
                              correctIndex={question.correctIndex}
                              correctIndices={question.correctIndices}
                              questionType={question.questionType}
                              natAnswerMin={question.natAnswerMin}
                              natAnswerMax={question.natAnswerMax}
                              onChangeCorrectIndex={(optionIndex) =>
                                updateQuestion(index, { correctIndex: optionIndex })
                              }
                              onChangeCorrectIndices={(nextIndices) =>
                                updateQuestion(index, { correctIndices: nextIndices })
                              }
                              onChangeNatRange={(min, max) =>
                                updateQuestion(index, { natAnswerMin: min, natAnswerMax: max })
                              }
                            />
                          </>
                        )}

                        {!hasGradingKey({
                          id: String(index),
                          marks: question.marks,
                          correct_index: question.correctIndex,
                          correct_indices: question.correctIndices,
                          question_type: question.questionType,
                          nat_answer_min: question.natAnswerMin,
                          nat_answer_max: question.natAnswerMax,
                        }) ? (
                          <p className="mt-3 font-mono text-[11px] text-warning">
                            {question.questionType === "nat"
                              ? "Set the accepted numerical answer range — unkeyed questions are ungraded."
                              : question.questionType === "msq"
                                ? "Select all correct options — unkeyed questions are ungraded."
                                : "Pick the correct option — unanswered questions score zero."}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </>
        )}
      </main>
      {viewerPage !== undefined ? (
        <PageViewer
          key={String(viewerPage)}
          localPages={pageImages}
          initialPage={viewerPage}
          onClose={() => setViewerPage(undefined)}
        />
      ) : null}
    </div>
  );
}
