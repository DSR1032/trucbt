import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type ExtractedQuestion = {
  text: string;
  options: string[];
  correctIndex: number | null;
  marks: number;
  confidence: number | null;
};

export type ExamQuestion = {
  id: string;
  position: number;
  text: string;
  options: string[];
  marks: number;
};

const extractSchema = z.object({
  pages: z.array(z.string()).min(1).max(12),
});

const AI_MODEL = "google/gemini-3-flash-preview";

/** Admin-only: run OCR + structuring over rendered PDF pages. */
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
      "Read the exam paper page images and return every question you can find.",
      "Return STRICT JSON only, no markdown, in the shape:",
      '{"questions":[{"text":"...","options":["...","..."],"correctIndex":0,"marks":1,"confidence":0.95}]}',
      "Rules: options is an array of answer choices (empty array if the paper has none).",
      "correctIndex is the 0-based index of the correct option only if the paper states an answer key; otherwise null.",
      "marks defaults to 1 unless the paper states marks. confidence is your OCR confidence 0-1.",
      "Preserve the original question order across pages. Fix obvious OCR typos.",
    ].join(" ");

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
          {
            role: "user",
            content: [
              { type: "text", text: "Extract all questions from these exam paper pages." },
              ...data.pages.map((url) => ({ type: "image_url", image_url: { url } })),
            ],
          },
        ],
      }),
    });

    if (response.status === 429) throw new Error("Extraction is rate limited right now. Try again shortly.");
    if (response.status === 402) throw new Error("AI credits are exhausted for this workspace.");
    if (!response.ok) {
      console.error("AI gateway error", response.status, await response.text());
      throw new Error("Could not read that PDF. Try a clearer scan.");
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = payload.choices?.[0]?.message?.content ?? "";
    const jsonText = raw.replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();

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
      .select("id, position, text, options, marks")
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
