import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { sanitizeQuestionTimes } from "@/lib/analytics";
import { formatOcrQuestionForStorage } from "@/lib/question-format";
import {
  gradeQuestions,
  isIntegerColumnError,
  isMissingColumnError,
  normalizeExamMode,
  normalizeNegativeMarking,
  normalizeOptionIndices,
  normalizeQuestionType,
  type ExamMode,
  type ExamAnswer,
  type ExamScoreBreakdown,
  type NegativeMarkingMode,
  type QuestionType,
  type QuestionOutcome,
} from "@/lib/scoring";

export type ExtractedQuestion = {
  text: string;
  options: string[];
  correctIndex: number | null;
  correctIndices: number[] | null;
  questionType: QuestionType;
  natAnswerMin: number | null;
  natAnswerMax: number | null;
  marks: number;
  confidence: number | null;
  page?: number | null;
};

export type ExamQuestion = {
  id: string;
  position: number;
  text: string;
  options: string[];
  questionType: QuestionType;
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
  negativeMarking: NegativeMarkingMode;
};

export type ExamPaperInfo = {
  id: string;
  title: string;
  subject: string | null;
  duration_minutes: number;
  published: boolean;
  negativeMarking: NegativeMarkingMode;
};

export type ReviewQuestionItem = {
  id: string;
  position: number;
  text: string;
  options: string[];
  questionType: QuestionType;
  natAnswerMin: number | null;
  natAnswerMax: number | null;
  correctIndex: number | null;
  correctIndices: number[] | null;
  givenAnswer: ExamAnswer | null;
  marks: number;
  earnedMarks: number;
  outcome: QuestionOutcome;
  source_page: number | null;
  timeSpentSeconds: number | null;
};

export type AttemptReviewPayload = {
  attempt: {
    id: string;
    paperId: string;
    startedAt: string;
    submittedAt: string;
    timeTakenSeconds: number;
    examMode: ExamMode;
    negativeMarking: NegativeMarkingMode;
  };
  paper: {
    id: string;
    title: string;
    subject: string | null;
    durationMinutes: number;
    negativeMarking: NegativeMarkingMode;
  };
  summary: Omit<ExamScoreBreakdown, "resultsByQuestionId">;
  items: ReviewQuestionItem[];
};

const extractSchema = z
  .object({
    pages: z.array(z.string()).max(4).optional(),
    pageNumbers: z.array(z.number().int().min(1)).max(4).optional(),
    text: z.string().max(60000).optional(),
  })
  .refine((v) => (v.pages && v.pages.length > 0) || (v.text && v.text.trim().length > 0), {
    message: "Nothing to extract.",
  });

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => Number.parseInt(p, 10));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a = 0, b = 0] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 169 && b === 254) return true; // Link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // Private
  if (a === 192 && b === 0 && (nums[2] === 0 || nums[2] === 2)) return true;
  if (a === 192 && b === 168) return true; // Private
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a === 198 && b === 51 && nums[2] === 100) return true;
  if (a === 203 && b === 0 && nums[2] === 113) return true;
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrReservedIp(rawAddress: string): boolean {
  const addr = rawAddress.replace(/^\[|\]$/g, "").toLowerCase();
  if (!addr) return true;
  if (addr.includes(".")) {
    // Handle IPv4-mapped IPv6 literals such as ::ffff:127.0.0.1
    const v4Part = addr.startsWith("::ffff:") ? addr.slice(7) : addr;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(v4Part)) return isPrivateOrReservedIpv4(v4Part);
  }
  if (addr.startsWith("::ffff:")) {
    const rest = addr.slice(7);
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
    if (hexMatch) {
      const hi = Number.parseInt(hexMatch[1] ?? "0", 16);
      const lo = Number.parseInt(hexMatch[2] ?? "0", 16);
      const v4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateOrReservedIpv4(v4);
    }
  }
  if (addr === "::" || addr === "::1" || addr === "0:0:0:0:0:0:0:0" || addr === "0:0:0:0:0:0:0:1") {
    return true;
  }
  if (/^f[cd][0-9a-f]{2}:/.test(addr)) return true; // Unique local fc00::/7
  if (/^fe[89ab][0-9a-f]:/.test(addr)) return true; // Link-local fe80::/10
  if (/^ff[0-9a-f]{2}:/.test(addr)) return true; // Multicast ff00::/8
  return false;
}

async function assertSafePublicUrl(url: URL): Promise<void> {
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Only http and https web links are supported.");
  }
  if (url.username || url.password) {
    throw new Error("Links with embedded credentials are not allowed.");
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new Error("Only standard web ports (80 and 443) are allowed.");
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".home.arpa")
  ) {
    throw new Error("Private or local addresses are not allowed.");
  }
  const bareHost = hostname.replace(/^\[|\]$/g, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(bareHost) || bareHost.includes(":")) {
    if (isPrivateOrReservedIp(bareHost)) {
      throw new Error("Private or local IP addresses are not allowed.");
    }
    return;
  }
  // Best-effort DNS lookup on Node runtimes (gracefully skipped on edge runtimes without node:dns).
  try {
    const dns = await import("node:dns/promises");
    const records = await dns.lookup(bareHost, { all: true, verbatim: true });
    if (records.some((record) => isPrivateOrReservedIp(record.address))) {
      throw new Error("That link resolves to a private or local address.");
    }
  } catch (err) {
    if (err instanceof Error && /private or local/i.test(err.message)) {
      throw err;
    }
  }
}

const MAX_FETCH_BYTES = 3_000_000;
const MAX_FETCH_REDIRECTS = 3;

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
    try {
      let currentUrl = url;
      let res: Response | null = null;
      for (let hop = 0; hop <= MAX_FETCH_REDIRECTS; hop += 1) {
        await assertSafePublicUrl(currentUrl);
        res = await fetch(currentUrl.toString(), {
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
          },
          redirect: "manual",
          signal: AbortSignal.timeout(10_000),
        });
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get("location");
          if (!location || hop === MAX_FETCH_REDIRECTS) {
            return { html: "", error: "That link redirected too many times." };
          }
          currentUrl = new URL(location, currentUrl);
          continue;
        }
        break;
      }
      if (!res) return { html: "", error: "Could not open that link." };
      if (res.status === 401 || res.status === 403)
        return {
          html: "",
          error:
            "That site blocked the request or needs a login. Open the test, press Ctrl+S, and upload the saved file.",
        };
      if (res.status === 404)
        return { html: "", error: "That page wasn't found (404). Check the link." };
      if (!res.ok) return { html: "", error: `The page answered with status ${res.status}.` };
      const contentType = res.headers.get("content-type") ?? "";
      if (contentType && !/text\/html|application\/xhtml\+xml|text\/plain/i.test(contentType)) {
        return { html: "", error: "Only public HTML web pages can be imported from a link." };
      }
      const contentLength = Number.parseInt(res.headers.get("content-length") ?? "", 10);
      if (Number.isFinite(contentLength) && contentLength > MAX_FETCH_BYTES * 2) {
        return { html: "", error: "That page is too large to import from a link." };
      }
      const html = (await res.text()).slice(0, MAX_FETCH_BYTES);
      if (/cf-challenge|Just a moment\.\.\.|challenge-platform/i.test(html) && html.length < 30000)
        return {
          html: "",
          error:
            "That site uses a bot check. Open the test, press Ctrl+S, and upload the saved file.",
        };
      return { html, error: null };
    } catch (err) {
      if (
        err instanceof Error &&
        /not allowed|Only http and https|Only standard web ports|private or local/i.test(
          err.message,
        )
      ) {
        return { html: "", error: err.message };
      }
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
      "Read the supplied exam paper content (page images or text from a web test page) and return EVERY real question in order, never skipping or summarising any (skip only empty/stub index rows such as 'Section GA, Question 1 (MCQ)').",
      "Return STRICT JSON only, no markdown fences, in the shape:",
      '{"questions":[{"text":"...","options":["...","..."],"questionType":"mcq","correctIndex":0,"correctIndices":null,"natAnswerMin":null,"natAnswerMax":null,"marks":1,"confidence":0.95,"page":1}]}',
      "Rules:",
      "- Format ALL mathematical expressions, symbols, fractions (\\\\frac), matrices (\\\\begin{bmatrix}...\\\\end{bmatrix}), piecewise functions (\\\\begin{cases}...\\\\end{cases}), roots (\\\\sqrt), vectors, subscripts, superscripts, and equation options in KaTeX-compatible LaTeX using $...$ inline or $$...$$ display blocks.",
      "- Never transcribe labels, axis values, component names, or node letters from inside figures/diagrams/circuits into the question stem. Instead, append a separate paragraph [Figure: shown on the original paper's page N] where N is the page number.",
      "- For questions with diagram/plot choices that cannot be written in text/LaTeX, use options ['Option A (see original page)', 'Option B (see original page)', 'Option C (see original page)', 'Option D (see original page)'].",
      "- Preserve 'Common Data for Questions ...:' or 'Statement for Linked Answer Questions ...:' at the top, followed by the passage and \\n\\n before the question stem.",
      "- Use questionType='nat' with options=[] for Numerical Answer Type (fill-in-the-blank) questions, and set natAnswerMin/natAnswerMax if an answer key table is shown (else null). Use questionType='msq' for Multiple Select Questions (where one or more options may be correct) with options without A/B/C/D prefixes and correctIndices as a sorted array of 0-based indices (or null if no key is shown). Use questionType='mcq' with options without A/B/C/D prefixes for single-choice multiple-choice questions.",
      "- correctIndex is 0..3 only for mcq when an explicit answer key is present; otherwise null. Set marks from section headers or question marks, and set page to the supplied 1-based page number.",
      "- Ignore headers, footers, page borders, and navigation buttons.",
    ].join(" ");

    const userContent =
      data.pages && data.pages.length > 0
        ? [
            {
              type: "text",
              text: "Extract all questions from these exam paper pages. Use the page numbers labeled before each image.",
            },
            ...data.pages.flatMap((url, idx) => {
              const pageNo = data.pageNumbers?.[idx];
              return [
                ...(pageNo ? [{ type: "text" as const, text: `Page ${pageNo}:` }] : []),
                { type: "image_url" as const, image_url: { url } },
              ];
            }),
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
            correctIndices: z.array(z.number().int().min(0)).nullable().default(null),
            questionType: z.enum(["mcq", "msq", "nat"]).default("mcq"),
            natAnswerMin: z.number().finite().nullable().default(null),
            natAnswerMax: z.number().finite().nullable().default(null),
            marks: z.number().int().min(1).default(1),
            confidence: z.number().nullable().default(null),
            page: z.number().int().min(1).nullable().optional(),
          }),
        )
        .default([]),
    });

    const result = shape.parse(parsed);
    const defaultPage = data.pageNumbers?.length === 1 ? data.pageNumbers[0] : null;
    const stubRe = /^\s*Section\s+[A-Za-z0-9-]+,\s*Question\s+\d+\s*\((?:MCQ|MSQ|NAT)\)\s*$/i;
    return {
      questions: result.questions
        .filter((question) => !stubRe.test(question.text.trim()))
        .map((question) => {
          const isNat = question.questionType === "nat";
          const isMsq = question.questionType === "msq";
          const rawOptions = isNat ? [] : question.options;
          const formatted = formatOcrQuestionForStorage(question.text, rawOptions);
          const min = isNat ? (question.natAnswerMin ?? question.natAnswerMax ?? null) : null;
          const max = isNat ? (question.natAnswerMax ?? question.natAnswerMin ?? null) : null;
          const validRange = min !== null && max !== null && min <= max;
          const correctIndices = isMsq
            ? normalizeOptionIndices(
                question.correctIndices ??
                  (question.correctIndex !== null ? [question.correctIndex] : null),
              )
            : null;
          return {
            text: formatted.text,
            options: formatted.options,
            correctIndex: isNat || isMsq ? null : question.correctIndex,
            correctIndices,
            questionType: question.questionType,
            natAnswerMin: validRange ? min : null,
            natAnswerMax: validRange ? max : null,
            marks: question.marks,
            confidence: question.confidence,
            page: question.page ?? defaultPage ?? null,
          };
        }),
    };
  });

/** Signed-in students/admins: published papers with question counts and total marks (no answer keys). */
export const getPublishedPaperSummaries = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<{ papers: PublishedPaperSummary[] }> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let papers: Array<{
      id: string;
      title: string;
      subject: string | null;
      duration_minutes: number;
      created_at: string;
      negative_marking?: string | null;
    }> | null = null;

    const { data: fullPapers, error: papersError } = await supabaseAdmin
      .from("papers")
      .select("id, title, subject, duration_minutes, created_at, negative_marking")
      .eq("published", true)
      .order("created_at", { ascending: false });

    if (papersError && isMissingColumnError(papersError)) {
      const { data: fallbackPapers, error: fallbackError } = await supabaseAdmin
        .from("papers")
        .select("id, title, subject, duration_minutes, created_at")
        .eq("published", true)
        .order("created_at", { ascending: false });
      if (fallbackError) throw fallbackError;
      papers = fallbackPapers;
    } else if (papersError) {
      throw papersError;
    } else {
      papers = fullPapers;
    }

    if (!papers || papers.length === 0) return { papers: [] };

    const paperIds = papers.map((p) => p.id);
    const stats = new Map<string, { count: number; marks: number }>();
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const { data: questions, error: questionsError } = await supabaseAdmin
        .from("questions")
        .select("paper_id, marks")
        .in("paper_id", paperIds)
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (questionsError) throw questionsError;
      for (const q of questions ?? []) {
        const current = stats.get(q.paper_id) ?? { count: 0, marks: 0 };
        current.count += 1;
        current.marks += q.marks;
        stats.set(q.paper_id, current);
      }
      if (!questions || questions.length < pageSize) break;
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
          negativeMarking: normalizeNegativeMarking(p.negative_marking),
        };
      }),
    };
  });

/** Signed-in students/admins: questions for a published paper (or draft for admins), without keys. */
export const getExamQuestions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ paperId: z.string().uuid() }).parse(input))
  .handler(
    async ({ data, context }): Promise<{ paper: ExamPaperInfo; questions: ExamQuestion[] }> => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

      let paper: {
        id: string;
        title: string;
        subject: string | null;
        duration_minutes: number;
        published: boolean;
        negative_marking?: string | null;
      } | null = null;

      const { data: fullPaper, error: paperError } = await supabaseAdmin
        .from("papers")
        .select("id, title, subject, duration_minutes, published, negative_marking")
        .eq("id", data.paperId)
        .maybeSingle();

      if (paperError && isMissingColumnError(paperError)) {
        const { data: fallbackPaper, error: fallbackError } = await supabaseAdmin
          .from("papers")
          .select("id, title, subject, duration_minutes, published")
          .eq("id", data.paperId)
          .maybeSingle();
        if (fallbackError) throw fallbackError;
        paper = fallbackPaper;
      } else if (paperError) {
        throw paperError;
      } else {
        paper = fullPaper;
      }

      if (!paper) throw new Error("This paper is not available.");
      if (!paper.published) {
        const { data: isAdmin } = await context.supabase.rpc("has_role", {
          _user_id: context.userId,
          _role: "admin",
        });
        if (!isAdmin) throw new Error("This paper is not available.");
      }

      const { data: rows, error } = await supabaseAdmin
        .from("questions")
        .select("id, position, text, options, question_type, marks, source_page")
        .eq("paper_id", data.paperId)
        .order("position", { ascending: true });
      if (error) throw error;

      return {
        paper: {
          id: paper.id,
          title: paper.title,
          subject: paper.subject,
          duration_minutes: paper.duration_minutes,
          published: paper.published,
          negativeMarking: normalizeNegativeMarking(paper.negative_marking),
        },
        questions: (rows ?? []).map((row) => ({
          id: row.id,
          position: row.position,
          text: row.text,
          options: Array.isArray(row.options) ? (row.options as string[]) : [],
          questionType: normalizeQuestionType(row.question_type),
          marks: row.marks,
          source_page: row.source_page,
        })),
      };
    },
  );

/** Signed-in: grade an attempt server-side and store the result. */
export const submitAttempt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        attemptId: z.string().uuid(),
        answers: z.record(
          z.string(),
          z.union([
            z.number().int(),
            z.array(z.number().int().min(0)).max(20),
            z
              .string()
              .max(100)
              .regex(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i),
          ]),
        ),
        examMode: z.enum(["exam", "practice"]).optional(),
        questionTimes: z.record(z.string(), z.number()).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let attempt: {
      id: string;
      user_id: string;
      paper_id: string;
      started_at: string;
      submitted_at: string | null;
      exam_mode?: string | null;
      negative_marking?: string | null;
    } | null = null;

    const { data: fullAttempt, error: attemptError } = await supabaseAdmin
      .from("attempts")
      .select("id, user_id, paper_id, started_at, submitted_at, exam_mode, negative_marking")
      .eq("id", data.attemptId)
      .maybeSingle();

    if (attemptError && isMissingColumnError(attemptError)) {
      const { data: fallbackAttempt, error: fallbackError } = await supabaseAdmin
        .from("attempts")
        .select("id, user_id, paper_id, started_at, submitted_at")
        .eq("id", data.attemptId)
        .maybeSingle();
      if (fallbackError) throw fallbackError;
      attempt = fallbackAttempt;
    } else if (attemptError) {
      throw attemptError;
    } else {
      attempt = fullAttempt as unknown as typeof attempt;
    }

    if (!attempt || attempt.user_id !== context.userId) throw new Error("Attempt not found.");
    if (attempt.submitted_at) return { attemptId: attempt.id, alreadySubmitted: true };

    let paperNegativeMarking: NegativeMarkingMode = normalizeNegativeMarking(
      attempt.negative_marking,
    );
    const { data: paperRow, error: paperErr } = await supabaseAdmin
      .from("papers")
      .select("negative_marking")
      .eq("id", attempt.paper_id)
      .maybeSingle();
    if (!paperErr && paperRow) {
      paperNegativeMarking = normalizeNegativeMarking(paperRow.negative_marking);
    } else if (paperErr && !isMissingColumnError(paperErr)) {
      throw paperErr;
    }

    // Always honor the persisted attempt.exam_mode when present so clients cannot
    // switch a timed exam to practice mode at submission time to drop penalties.
    const effectiveExamMode = normalizeExamMode(attempt.exam_mode ?? data.examMode);
    const effectiveNegativeMarking = paperNegativeMarking;

    let questions: Array<{
      id: string;
      correct_index: number | null;
      correct_indices?: number[] | null;
      question_type: string;
      nat_answer_min: number | null;
      nat_answer_max: number | null;
      marks: number;
    }> | null = null;

    const { data: fullQuestions, error: questionsError } = await supabaseAdmin
      .from("questions")
      .select(
        "id, correct_index, correct_indices, question_type, nat_answer_min, nat_answer_max, marks",
      )
      .eq("paper_id", attempt.paper_id);
    if (questionsError && isMissingColumnError(questionsError)) {
      const { data: fallbackQuestions, error: fallbackErr } = await supabaseAdmin
        .from("questions")
        .select("id, correct_index, question_type, nat_answer_min, nat_answer_max, marks")
        .eq("paper_id", attempt.paper_id);
      if (fallbackErr) throw fallbackErr;
      questions = fallbackQuestions;
    } else if (questionsError) {
      throw questionsError;
    } else {
      questions = fullQuestions;
    }

    const breakdown = gradeQuestions({
      questions: (questions ?? []).map((q) => ({
        ...q,
        question_type: normalizeQuestionType(q.question_type),
        correct_indices: normalizeOptionIndices(q.correct_indices),
      })),
      answers: data.answers,
      negativeMarking: effectiveNegativeMarking,
      examMode: effectiveExamMode,
    });

    const submittedAt = new Date();
    const timeTaken = Math.max(
      0,
      Math.round((submittedAt.getTime() - new Date(attempt.started_at).getTime()) / 1000),
    );
    const sanitizedQuestionTimes = sanitizeQuestionTimes(data.questionTimes);

    const fields0004 = {
      answers: data.answers,
      submitted_at: submittedAt.toISOString(),
      score: breakdown.netScore,
      total_marks: breakdown.totalMarks,
      correct_count: breakdown.correctCount,
      time_taken_seconds: timeTaken,
      exam_mode: effectiveExamMode,
      negative_marking: effectiveNegativeMarking,
    };

    const fields0000 = {
      answers: data.answers,
      submitted_at: submittedAt.toISOString(),
      score: Math.round(breakdown.netScore),
      total_marks: Math.round(breakdown.totalMarks),
      correct_count: breakdown.correctCount,
      time_taken_seconds: timeTaken,
    };

    const { error: updateError } = await supabaseAdmin
      .from("attempts")
      .update({
        ...fields0004,
        question_times: sanitizedQuestionTimes,
      } as never)
      .eq("id", attempt.id);

    if (updateError) {
      if (isMissingColumnError(updateError)) {
        // Retry without 0005 question_times while preserving 0004 mode/negative-marking columns.
        const { error: error0004 } = await supabaseAdmin
          .from("attempts")
          .update(fields0004)
          .eq("id", attempt.id);

        if (error0004) {
          if (isMissingColumnError(error0004) || isIntegerColumnError(error0004)) {
            const { error: fallbackUpdateError } = await supabaseAdmin
              .from("attempts")
              .update(fields0000)
              .eq("id", attempt.id);
            if (fallbackUpdateError) throw fallbackUpdateError;
          } else {
            throw error0004;
          }
        }
      } else if (isIntegerColumnError(updateError)) {
        const { error: fallbackUpdateError } = await supabaseAdmin
          .from("attempts")
          .update(fields0000)
          .eq("id", attempt.id);
        if (fallbackUpdateError) throw fallbackUpdateError;
      } else {
        throw updateError;
      }
    }

    return { attemptId: attempt.id, alreadySubmitted: false };
  });

/** Signed-in owner/admin: full question-by-question solution breakdown after submission. */
export const getAttemptReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ attemptId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<AttemptReviewPayload> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let attempt: {
      id: string;
      user_id: string;
      paper_id: string;
      started_at: string;
      submitted_at: string | null;
      answers: unknown;
      time_taken_seconds: number | null;
      exam_mode?: string | null;
      negative_marking?: string | null;
      question_times?: unknown;
    } | null = null;

    const { data: fullAttempt, error: attemptError } = await supabaseAdmin
      .from("attempts")
      // Select the row so optional timing fields remain forward-compatible with
      // generated types and older database schemas.
      .select("*")
      .eq("id", data.attemptId)
      .maybeSingle();

    if (attemptError && isMissingColumnError(attemptError)) {
      const { data: attempt0004, error: error0004 } = await supabaseAdmin
        .from("attempts")
        .select(
          "id, user_id, paper_id, started_at, submitted_at, answers, time_taken_seconds, exam_mode, negative_marking",
        )
        .eq("id", data.attemptId)
        .maybeSingle();

      if (error0004 && isMissingColumnError(error0004)) {
        const { data: fallbackAttempt, error: fallbackError } = await supabaseAdmin
          .from("attempts")
          .select("id, user_id, paper_id, started_at, submitted_at, answers, time_taken_seconds")
          .eq("id", data.attemptId)
          .maybeSingle();
        if (fallbackError) throw fallbackError;
        attempt = fallbackAttempt;
      } else if (error0004) {
        throw error0004;
      } else {
        // The generated database types may predate the optional question_times column.
        attempt = attempt0004 as unknown as typeof attempt;
      }
    } else if (attemptError) {
      throw attemptError;
    } else {
      attempt = fullAttempt;
    }

    if (!attempt) throw new Error("Attempt not found.");

    if (attempt.user_id !== context.userId) {
      const { data: isAdmin } = await context.supabase.rpc("has_role", {
        _user_id: context.userId,
        _role: "admin",
      });
      if (!isAdmin) throw new Error("Attempt not found.");
    }

    if (!attempt.submitted_at) {
      throw new Error("Complete and submit the test before reviewing solutions.");
    }

    let paper: {
      id: string;
      title: string;
      subject: string | null;
      duration_minutes: number;
      negative_marking?: string | null;
    } | null = null;

    const { data: fullPaper, error: paperError } = await supabaseAdmin
      .from("papers")
      .select("id, title, subject, duration_minutes, negative_marking")
      .eq("id", attempt.paper_id)
      .maybeSingle();

    if (paperError && isMissingColumnError(paperError)) {
      const { data: fallbackPaper, error: fallbackError } = await supabaseAdmin
        .from("papers")
        .select("id, title, subject, duration_minutes")
        .eq("id", attempt.paper_id)
        .maybeSingle();
      if (fallbackError) throw fallbackError;
      paper = fallbackPaper;
    } else if (paperError) {
      throw paperError;
    } else {
      paper = fullPaper;
    }

    if (!paper) throw new Error("Paper not found.");

    let questionRows: Array<{
      id: string;
      position: number;
      text: string;
      options: unknown;
      correct_index: number | null;
      correct_indices?: number[] | null;
      question_type: string;
      nat_answer_min: number | null;
      nat_answer_max: number | null;
      marks: number;
      source_page: number | null;
    }> | null = null;

    const { data: fullQuestionRows, error: questionsError } = await supabaseAdmin
      .from("questions")
      .select(
        "id, position, text, options, correct_index, correct_indices, question_type, nat_answer_min, nat_answer_max, marks, source_page",
      )
      .eq("paper_id", attempt.paper_id)
      .order("position", { ascending: true });
    if (questionsError && isMissingColumnError(questionsError)) {
      const { data: fallbackQuestionRows, error: fallbackErr } = await supabaseAdmin
        .from("questions")
        .select(
          "id, position, text, options, correct_index, question_type, nat_answer_min, nat_answer_max, marks, source_page",
        )
        .eq("paper_id", attempt.paper_id)
        .order("position", { ascending: true });
      if (fallbackErr) throw fallbackErr;
      questionRows = fallbackQuestionRows;
    } else if (questionsError) {
      throw questionsError;
    } else {
      questionRows = fullQuestionRows;
    }

    const answers =
      attempt.answers && typeof attempt.answers === "object" && !Array.isArray(attempt.answers)
        ? (attempt.answers as Record<string, ExamAnswer>)
        : {};

    const examMode = normalizeExamMode(attempt.exam_mode);
    const paperNegativeMarking = normalizeNegativeMarking(paper.negative_marking);
    const attemptNegativeMarking =
      attempt.negative_marking && attempt.negative_marking !== "none"
        ? normalizeNegativeMarking(attempt.negative_marking)
        : paperNegativeMarking;

    const questions = (questionRows ?? []).map((q) => ({
      id: q.id,
      position: q.position,
      text: q.text,
      options: Array.isArray(q.options) ? (q.options as string[]) : [],
      question_type: normalizeQuestionType(q.question_type),
      nat_answer_min: q.nat_answer_min,
      nat_answer_max: q.nat_answer_max,
      correct_index: q.correct_index,
      correct_indices: normalizeOptionIndices(q.correct_indices),
      marks: q.marks,
      source_page: q.source_page,
    }));

    const questionTimes = sanitizeQuestionTimes(attempt.question_times);
    const { resultsByQuestionId, ...summary } = gradeQuestions({
      questions,
      answers,
      negativeMarking: attemptNegativeMarking,
      examMode,
    });

    const items: ReviewQuestionItem[] = questions.map((q) => {
      const graded = resultsByQuestionId[q.id];
      return {
        id: q.id,
        position: q.position,
        text: q.text,
        options: q.options,
        correctIndex: q.correct_index,
        correctIndices: q.correct_indices,
        givenAnswer: graded?.givenAnswer ?? null,
        questionType: q.question_type,
        natAnswerMin: q.nat_answer_min,
        natAnswerMax: q.nat_answer_max,
        marks: q.marks,
        earnedMarks: graded?.earnedMarks ?? 0,
        outcome: graded?.outcome ?? "unanswered",
        source_page: q.source_page,
        timeSpentSeconds: questionTimes[q.id] ?? null,
      };
    });

    return {
      attempt: {
        id: attempt.id,
        paperId: attempt.paper_id,
        startedAt: attempt.started_at,
        submittedAt: attempt.submitted_at,
        timeTakenSeconds: attempt.time_taken_seconds ?? 0,
        examMode,
        negativeMarking: attemptNegativeMarking,
      },
      paper: {
        id: paper.id,
        title: paper.title,
        subject: paper.subject,
        durationMinutes: paper.duration_minutes,
        negativeMarking: paperNegativeMarking,
      },
      summary,
      items,
    };
  });
