import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type ExtractedQuestion = {
  text: string;
  options: string[];
  correctIndex: number | null;
  marks: number;
  confidence: number | null;
  page?: number | null;
};

export type ExamQuestion = {
  id: string;
  position: number;
  text: string;
  options: string[];
  marks: number;
  source_page: number | null;
};

export type PublishedPaperSummary = {
  id: string;
  title: string;
  subject: string | null;
  duration_minutes: number;
  created_at: string;
  questionCount: number;
  totalMarks: number;
};

const extractSchema = z
  .object({
    pages: z.array(z.string()).max(4).optional(),
    text: z.string().max(60000).optional(),
  })
  .refine((v) => (v.pages && v.pages.length > 0) || (v.text && v.text.trim().length > 0), {
    message: "Nothing to extract.",
  });

/** Admin-only: fetch a public web page's HTML so the browser can parse it. */
export const fetchPageHtml = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ url: z.string().min(3).max(2000) }).parse(input))
  .handler(async ({ data, context }): Promise<{ html: string; error: string | null }> => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) throw new Error("Only admins can import papers.");
    let raw = data.url.trim();
    if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return { html: "", error: "That doesn't look like a valid web link." };
    }
    if (!["http:", "https:"].includes(url.protocol))
      return { html: "", error: "Only web links are supported." };
    try {
      const res = await fetch(url.toString(), {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
        redirect: "follow",
      });
      if (res.status === 401 || res.status === 403)
        return {
          html: "",
          error:
            "That site blocked the request or needs a login. Open the test, press Ctrl+S, and upload the saved file.",
        };
      if (res.status === 404)
        return { html: "", error: "That page wasn't found (404). Check the link." };
      if (!res.ok) return { html: "", error: `The page answered with status ${res.status}.` };
      const html = await res.text();
      if (/cf-challenge|Just a moment\.\.\.|challenge-platform/i.test(html) && html.length < 30000)
        return {
          html: "",
          error:
            "That site uses a bot check. Open the test, press Ctrl+S, and upload the saved file.",
        };
      return { html: html.slice(0, 3_000_000), error: null };
    } catch (err) {
      console.error("fetchPageHtml failed", err);
      return {
        html: "",
        error: "Could not open that link. Save the page and upload the file instead.",
      };
    }
  });

const AI_MODEL = "google/gemini-3-flash-preview";

/** Admin-only: run OCR (page images) or parsing (page text) over one chunk of a paper. */
export const extractQuestionsFromPages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => extractSchema.parse(input))
  .handler(async ({ data, context }): Promise<{ questions: ExtractedQuestion[] }> => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    if (!isAdmin) throw new Error("Only admins can extract question papers.");

    const apiKey = process.env["LOVABLE_API_KEY"];
    if (!apiKey) throw new Error("AI extraction is not configured.");

    const systemPrompt = [
      "You are an OCR and exam-paper parsing engine.",
      "Read the supplied exam paper content (page images or text from a web test page) and return EVERY question, never skipping or summarising any.",
      "Return STRICT JSON only, no markdown, in the shape:",
      '{"questions":[{"text":"...","options":["...","..."],"correctIndex":0,"marks":1,"confidence":0.95}]}',
      "Rules: options is an array of answer choices without their A/B/C/D labels (empty array if none).",
      "correctIndex is the 0-based index of the correct option only if the content clearly states an answer key; otherwise null.",
      "marks defaults to 1 unless stated. confidence is your reading confidence 0-1.",
      "Ignore instructions, headers, navigation, buttons and footers. Skip a question only if it is cut off at the very start of the content with no text. Preserve order.",
    ].join(" ");

    const userContent =
      data.pages && data.pages.length > 0
        ? [
            { type: "text", text: "Extract all questions from these exam paper pages." },
            ...data.pages.map((url) => ({ type: "image_url", image_url: { url } })),
          ]
        : `Extract all questions from this exam page text:\n\n${data.text}`;

    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: AI_MODEL,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
      }),
    });

    if (response.status === 429)
      throw new Error("Extraction is rate limited right now. Try again shortly.");
    if (response.status === 402) throw new Error("AI credits are exhausted for this workspace.");
    if (!response.ok) {
      console.error("AI gateway error", response.status, await response.text());
      throw new Error("Could not read that PDF. Try a clearer scan.");
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = payload.choices?.[0]?.message?.content ?? "";
    const jsonText = raw
      .replace(/^```(?:json)?/i, "")
      .replace(/```$/i, "")
      .trim();

    let parsed: { questions?: unknown };
    try {
      parsed = JSON.parse(jsonText) as { questions?: unknown };
    } catch {
      const match = jsonText.match(/\{[\s\S]*\}/);
      if (!match) throw new Error("No questions could be read from that PDF.");
      parsed = JSON.parse(match[0]) as { questions?: unknown };
    }

    const shape = z.object({
      questions: z
        .array(
          z.object({
            text: z.string().min(1),
            options: z.array(z.string()).default([]),
            correctIndex: z.number().int().nullable().default(null),
            marks: z.number().int().min(1).default(1),
            confidence: z.number().nullable().default(null),
          }),
        )
        .default([]),
    });

    const result = shape.parse(parsed);
    return { questions: result.questions };
  });

/** Signed-in students/admins: published papers with question counts and total marks (no answer keys). */
export const getPublishedPaperSummaries = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<{ papers: PublishedPaperSummary[] }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: papers, error: papersError } = await supabaseAdmin
      .from("papers")
      .select("id, title, subject, duration_minutes, created_at")
      .eq("published", true)
      .order("created_at", { ascending: false });
    if (papersError) throw papersError;
    if (!papers || papers.length === 0) return { papers: [] };

    const paperIds = papers.map((p) => p.id);
    const { data: questions, error: questionsError } = await supabaseAdmin
      .from("questions")
      .select("paper_id, marks")
      .in("paper_id", paperIds);
    if (questionsError) throw questionsError;

    const stats = new Map<string, { count: number; marks: number }>();
    for (const q of questions ?? []) {
      const current = stats.get(q.paper_id) ?? { count: 0, marks: 0 };
      current.count += 1;
      current.marks += q.marks;
      stats.set(q.paper_id, current);
    }

    return {
      papers: papers.map((p) => {
        const entry = stats.get(p.id) ?? { count: 0, marks: 0 };
        return {
          id: p.id,
          title: p.title,
          subject: p.subject,
          duration_minutes: p.duration_minutes,
          created_at: p.created_at,
          questionCount: entry.count,
          totalMarks: entry.marks,
        };
      }),
    };
  });

/** Signed-in students/admins: questions for a published paper, without the answer key. */
export const getExamQuestions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ paperId: z.string().uuid() }).parse(input))
  .handler(async ({ data }): Promise<{ questions: ExamQuestion[] }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: paper, error: paperError } = await supabaseAdmin
      .from("papers")
      .select("id, published")
      .eq("id", data.paperId)
      .maybeSingle();
    if (paperError) throw paperError;
    if (!paper || !paper.published) throw new Error("This paper is not available.");

    const { data: rows, error } = await supabaseAdmin
      .from("questions")
      .select("id, position, text, options, marks, source_page")
      .eq("paper_id", data.paperId)
      .order("position", { ascending: true });
    if (error) throw error;

    return {
      questions: (rows ?? []).map((row) => ({
        id: row.id,
        position: row.position,
        text: row.text,
        options: Array.isArray(row.options) ? (row.options as string[]) : [],
        marks: row.marks,
        source_page: row.source_page,
      })),
    };
  });

/** Signed-in: grade an attempt server-side and store the result. */
export const submitAttempt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        attemptId: z.string().uuid(),
        answers: z.record(z.string(), z.number().int()),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: attempt, error: attemptError } = await supabaseAdmin
      .from("attempts")
      .select("id, user_id, paper_id, started_at, submitted_at")
      .eq("id", data.attemptId)
      .maybeSingle();
    if (attemptError) throw attemptError;
    if (!attempt || attempt.user_id !== context.userId) throw new Error("Attempt not found.");
    if (attempt.submitted_at) return { attemptId: attempt.id, alreadySubmitted: true };

    const { data: questions, error: questionsError } = await supabaseAdmin
      .from("questions")
      .select("id, correct_index, marks")
      .eq("paper_id", attempt.paper_id);
    if (questionsError) throw questionsError;

    let score = 0;
    let correctCount = 0;
    let totalMarks = 0;
    for (const question of questions ?? []) {
      totalMarks += question.marks;
      const given = data.answers[question.id];
      if (question.correct_index !== null && given === question.correct_index) {
        score += question.marks;
        correctCount += 1;
      }
    }

    const submittedAt = new Date();
    const timeTaken = Math.max(
      0,
      Math.round((submittedAt.getTime() - new Date(attempt.started_at).getTime()) / 1000),
    );

    const { error: updateError } = await supabaseAdmin
      .from("attempts")
      .update({
        answers: data.answers,
        submitted_at: submittedAt.toISOString(),
        score,
        total_marks: totalMarks,
        correct_count: correctCount,
        time_taken_seconds: timeTaken,
      })
      .eq("id", attempt.id);
    if (updateError) throw updateError;

    return { attemptId: attempt.id, alreadySubmitted: false };
  });
