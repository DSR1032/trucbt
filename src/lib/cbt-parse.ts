import { formatOcrQuestionForStorage } from "@/lib/question-format";
import { hasGradingKey, normalizeOptionIndices, type QuestionType } from "@/lib/scoring";

/**
 * Structured CBT import: reads question papers saved as standalone CBT pages
 * whose questions live in script data (not rendered DOM), so extraction is
 * exact rather than AI-guessed.
 *
 * Two supported layouts:
 *  1. RAW format (2010–2013 style):
 *     const RAW=`3|?|0|Question text|Option 1|Option 2|Option 3|Option 4`
 *     line = page|answer (A–D or "?")|figure flag|text|options…
 *  2. questions array (2007–2009 style):
 *     const questions = [{ id, page, fig, common?, text, options: [...], ans, noNeg? }, …]
 */

export type StructuredCbtQuestion = {
  text: string;
  options: string[];
  correctIndex: number | null;
  correctIndices: number[] | null;
  questionType: QuestionType;
  natAnswerMin: number | null;
  natAnswerMax: number | null;
  marks: number;
  confidence: number | null;
  /** Page of the original paper the question sits on. */
  page: number | null;
};

export type StructuredCbt = {
  title: string;
  subject: string | null;
  durationMinutes: number;
  questions: StructuredCbtQuestion[];
  /** Questions whose file carries no answer key ("?"). */
  unknownAnswers: number;
  notes: string[];
  /** Original page scans embedded in the file (page number → image data URL). */
  pages: Record<number, string>;
};

const CONFIDENT = 1;

function extractTitle(html: string): string | null {
  const m = /<title>([^<]*)<\/title>/i.exec(html);
  if (!m) return null;
  return (m[1] ?? "").replace(/\s*[–—-]\s*(Interactive CBT Mode|CBT Mock)\s*$/i, "").trim() || null;
}

function deriveSubject(title: string | null): string | null {
  if (!title) return null;
  if (/gate/i.test(title) && /\bEC\b/.test(title)) return "GATE EC";
  return null;
}

/* ---------- 2010–2013 RAW format ---------- */

function parseRawFormat(html: string): StructuredCbt | null {
  const m = /const\s+RAW\s*=\s*`([^`]*)`/.exec(html);
  if (!m) return null;
  const lines = (m[1] ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.includes("|"));

  const questions: StructuredCbtQuestion[] = [];
  let figureCount = 0;
  for (const line of lines) {
    const parts = line.split("|");
    // page|answer|fig|text|option… — need the text plus at least two options.
    if (parts.length < 6) continue;
    const page = (parts[0] ?? "").trim();
    const answer = (parts[1] ?? "").trim();
    const fig = (parts[2] ?? "").trim() === "1";
    const text = (parts[3] ?? "").trim();
    const options = parts.slice(4).map((o) => o.trim());
    if (!text || options.some((o) => !o)) continue;
    const normalizedAnswer = answer.toUpperCase();
    const isMultiKey = /^[A-D](?:\s*,\s*[A-D])+$/i.test(normalizedAnswer);
    const correctIndices = isMultiKey
      ? normalizeOptionIndices(
          normalizedAnswer.split(",").map((letter) => "ABCD".indexOf(letter.trim())),
        )
      : null;
    const correctIndex =
      !isMultiKey && /^[A-D]$/.test(normalizedAnswer) ? "ABCD".indexOf(normalizedAnswer) : null;
    const position = questions.length + 1;
    const marks = position <= 25 || (position >= 56 && position <= 60) ? 1 : 2;
    const formatted = formatOcrQuestionForStorage(text, options);
    questions.push({
      text: fig
        ? `${formatted.text}\n\n[Figure: shown on the original paper's page ${page}]`
        : formatted.text,
      options: formatted.options,
      correctIndex,
      correctIndices,
      questionType: isMultiKey ? "msq" : "mcq",
      natAnswerMin: null,
      natAnswerMax: null,
      marks,
      confidence: CONFIDENT,
      page: Number.parseInt(page, 10) || null,
    });
    if (fig) figureCount += 1;
  }
  if (questions.length < 5) return null;

  const title = extractTitle(html) ?? "Imported CBT paper";
  const unknownAnswers = questions.filter(
    (q) =>
      !hasGradingKey({
        id: "",
        marks: q.marks,
        correct_index: q.correctIndex,
        correct_indices: q.correctIndices,
        question_type: q.questionType,
        nat_answer_min: q.natAnswerMin,
        nat_answer_max: q.natAnswerMax,
      }),
  ).length;
  const notes = [
    figureCount > 0
      ? `${figureCount} question(s) refer to figures from the original paper — open them with "View original page".`
      : null,
    unknownAnswers > 0
      ? `${unknownAnswers} question(s) have no answer key in the file — set their correct options during review.`
      : null,
  ].filter((n): n is string => n !== null);

  return {
    title,
    subject: deriveSubject(title),
    durationMinutes: 180,
    questions,
    unknownAnswers,
    notes,
    pages: {},
  };
}

/* ---------- 2007–2009 questions-array format ---------- */

type ParseResult = { value: unknown; next: number };

function skipWs(src: string, i: number): number {
  while (i < src.length) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i += 1;
      continue;
    }
    if (c === "/" && src[i + 1] === "/") {
      const end = src.indexOf("\n", i);
      if (end < 0) return src.length;
      i = end + 1;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end < 0 ? src.length : end + 2;
      continue;
    }
    break;
  }
  return i;
}

function parseJsString(src: string, i: number, quote: string): ParseResult {
  let out = "";
  i += 1;
  while (i < src.length) {
    const c = src[i];
    if (c === "\\") {
      const n = src[i + 1];
      // A JavaScript string continuation removes the backslash and line break.
      if (n === "\r" && src[i + 2] === "\n") {
        i += 3;
        continue;
      }
      if (n === "\n" || n === "\r") {
        i += 2;
        continue;
      }
      if (n === "u") {
        const code = Number.parseInt(src.slice(i + 2, i + 6), 16);
        if (!Number.isNaN(code)) out += String.fromCharCode(code);
        i += 6;
      } else if (n === "x") {
        const code = Number.parseInt(src.slice(i + 2, i + 4), 16);
        if (!Number.isNaN(code)) out += String.fromCharCode(code);
        i += 4;
      } else {
        out +=
          n === "n"
            ? "\n"
            : n === "t"
              ? "\t"
              : n === "r"
                ? "\r"
                : n === "b"
                  ? "\b"
                  : n === "f"
                    ? "\f"
                    : n === "v"
                      ? "\v"
                      : n;
        i += 2;
      }
      continue;
    }
    if (c === quote) return { value: out, next: i + 1 };
    out += c;
    i += 1;
  }
  throw new Error("Unterminated string in questions array");
}

function parseJsValue(src: string, i: number): ParseResult {
  i = skipWs(src, i);
  const c = src[i];
  if (c === '"' || c === "'" || c === "`") return parseJsString(src, i, c);
  if (c === "[") {
    const arr: unknown[] = [];
    i += 1;
    for (;;) {
      i = skipWs(src, i);
      if (src[i] === "]") return { value: arr, next: i + 1 };
      const item = parseJsValue(src, i);
      arr.push(item.value);
      i = skipWs(src, item.next);
      if (src[i] === ",") {
        i += 1;
        continue;
      }
      if (src[i] === "]") return { value: arr, next: i + 1 };
      throw new Error(`Expected , or ] in array at index ${i}`);
    }
  }
  if (c === "{") {
    const obj: Record<string, unknown> = {};
    i += 1;
    for (;;) {
      i = skipWs(src, i);
      if (src[i] === "}") return { value: obj, next: i + 1 };
      let key: string;
      if (src[i] === '"' || src[i] === "'" || src[i] === "`") {
        const quote = src[i] as string;
        const r = parseJsString(src, i, quote);
        key = r.value as string;
        i = r.next;
      } else {
        const m = /^([A-Za-z_$][\w$]*|\d+)/.exec(src.slice(i));
        if (!m) throw new Error(`Expected property key at index ${i}`);
        key = m[0];
        i += m[0].length;
      }
      i = skipWs(src, i);
      if (src[i] !== ":") throw new Error(`Expected : after key "${key}" at index ${i}`);
      const val = parseJsValue(src, i + 1);
      obj[key] = val.value;
      i = skipWs(src, val.next);
      if (src[i] === ",") {
        i += 1;
        continue;
      }
      if (src[i] === "}") return { value: obj, next: i + 1 };
      throw new Error(`Expected , or } after "${key}" at index ${i}`);
    }
  }
  const num = /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
  if (num) return { value: Number(num[0]), next: i + num[0].length };
  if (src.startsWith("true", i)) return { value: true, next: i + 4 };
  if (src.startsWith("false", i)) return { value: false, next: i + 5 };
  if (src.startsWith("null", i)) return { value: null, next: i + 4 };
  throw new Error(`Unexpected token at index ${i}: ${src.slice(i, i + 24)}`);
}

function parseQuestionArray(html: string): StructuredCbt | null {
  const m = /const\s+questions\s*=\s*\[/.exec(html);
  if (!m) return null;
  const bracket = m.index + m[0].length - 1;
  let items: unknown;
  try {
    items = parseJsValue(html, bracket).value;
  } catch {
    return null;
  }
  if (!Array.isArray(items)) return null;

  const questions: StructuredCbtQuestion[] = [];
  let figureCount = 0;
  let commonCount = 0;
  for (const item of items) {
    if (typeof item !== "object" || item === null) continue;
    const q = item as Record<string, unknown>;
    const rawText = q["text"];
    const rawOptions = q["options"];
    if (typeof rawText !== "string" || !Array.isArray(rawOptions)) continue;
    const options = rawOptions.filter((o): o is string => typeof o === "string");
    const rawType = q["question_type"] ?? q["type"];
    const questionType: QuestionType =
      typeof rawType === "string" && /^(nat|numeric|numerical)$/i.test(rawType.trim())
        ? "nat"
        : typeof rawType === "string" && /^(msq|multi|multiple)$/i.test(rawType.trim())
          ? "msq"
          : "mcq";
    if (options.length === 0 && questionType !== "nat") continue;

    const rawId = q["id"];
    const id = typeof rawId === "number" ? rawId : questions.length + 1;
    const rawCommon = q["common"];
    const common = typeof rawCommon === "string" ? rawCommon.trim() : "";
    const fig = q["fig"] === true;
    const rawPage = q["page"];
    const page = typeof rawPage === "number" ? rawPage : null;
    const rawAns = q["ans"];
    const rawCorrectIndices = q["correct_indices"] ?? q["correctIndices"];
    const rawMin = q["nat_answer_min"] ?? q["answer_min"];
    const rawMax = q["nat_answer_max"] ?? q["answer_max"];
    const explicitMin = typeof rawMin === "number" ? rawMin : null;
    const explicitMax = typeof rawMax === "number" ? rawMax : null;
    const numericAnswer = typeof rawAns === "number" && Number.isFinite(rawAns) ? rawAns : null;
    const correctIndex =
      questionType === "mcq" && typeof rawAns === "number" && rawAns >= 0 ? rawAns : null;
    const correctIndices =
      questionType === "msq"
        ? normalizeOptionIndices(
            rawCorrectIndices ??
              (Array.isArray(rawAns) ? rawAns : typeof rawAns === "number" ? [rawAns] : null),
          )
        : null;
    const natAnswerMin =
      questionType === "nat" ? (explicitMin ?? explicitMax ?? numericAnswer) : null;
    const natAnswerMax =
      questionType === "nat" ? (explicitMax ?? explicitMin ?? numericAnswer) : null;
    const rawMarks = q["marks"];
    const marks =
      typeof rawMarks === "number" && Number.isFinite(rawMarks) && rawMarks >= 1
        ? Math.round(rawMarks)
        : items.length === 65
          ? id <= 5 || (id >= 11 && id <= 35)
            ? 1
            : 2
          : id <= 20
            ? 1
            : 2;

    const rawCombined = common ? `${common}\n\n${rawText.trim()}` : rawText.trim();
    if (common) commonCount += 1;
    const formatted = formatOcrQuestionForStorage(rawCombined, options);
    let text = formatted.text;
    if (fig && page) {
      text += `\n\n[Figure: shown on the original paper's page ${page}]`;
      figureCount += 1;
    }
    questions.push({
      text,
      options: formatted.options,
      correctIndex,
      correctIndices,
      questionType,
      natAnswerMin,
      natAnswerMax,
      marks,
      confidence: CONFIDENT,
      page,
    });
  }
  if (questions.length < 5) return null;

  const title = extractTitle(html) ?? "Imported CBT paper";
  const unknownAnswers = questions.filter(
    (q) =>
      !hasGradingKey({
        id: "",
        marks: q.marks,
        correct_index: q.correctIndex,
        correct_indices: q.correctIndices,
        question_type: q.questionType,
        nat_answer_min: q.natAnswerMin,
        nat_answer_max: q.natAnswerMax,
      }),
  ).length;
  const notes = [
    figureCount > 0
      ? `${figureCount} question(s) refer to figures from the original paper — open them with "View original page".`
      : null,
    commonCount > 0
      ? `${commonCount} question(s) share common data blocks, kept at the top of their text.`
      : null,
    unknownAnswers > 0
      ? `${unknownAnswers} question(s) have no answer key in the file — set their correct options during review.`
      : null,
  ].filter((n): n is string => n !== null);

  return {
    title,
    subject: deriveSubject(title),
    durationMinutes: 180,
    questions,
    unknownAnswers,
    notes,
    pages: {},
  };
}

/** Returns null when the HTML is not one of the supported structured CBT layouts. */
export function parseStructuredCbt(html: string): StructuredCbt | null {
  const parsed = parseRawFormat(html) ?? parseQuestionArray(html);
  if (!parsed) return null;
  return { ...parsed, pages: extractPageImages(html) };
}

/** Reads the `const PG = {"2": "data:image/jpeg;base64,…"}` map of page scans, if present. */
export function extractPageImages(html: string): Record<number, string> {
  const m = /const\s+PG\s*=\s*(\{[^}]*\})/.exec(html);
  const out: Record<number, string> = {};
  if (!m) return out;
  try {
    const obj = JSON.parse(m[1] ?? "{}") as Record<string, unknown>;
    for (const [k, v] of Object.entries(obj)) {
      const n = Number.parseInt(k, 10);
      if (
        Number.isFinite(n) &&
        typeof v === "string" &&
        /^data:image\/(jpeg|png|webp);base64,/.test(v)
      )
        out[n] = v;
    }
  } catch {
    /* not JSON — ignore */
  }
  return out;
}
