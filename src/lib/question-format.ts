import { splitFigureNotice } from "@/lib/format";

export type QuestionPassage = {
  kind: "common_data" | "linked_answer";
  title: string;
  body: string;
};

export type FormattedQuestionBlock =
  { kind: "paragraph"; text: string } | { kind: "code"; lines: string[] };

export type ParsedFormattedQuestion = {
  passage: QuestionPassage | null;
  blocks: FormattedQuestionBlock[];
  figureNotice: string | null;
  ocrBleedNote: string | null;
  embeddedOptionsNote: string | null;
  hasOriginalPageOptions: boolean;
  hasDuplicateOptions: boolean;
  hasComplexMatrixScan: boolean;
  needsOriginalPage: boolean;
};

const EXPLICIT_MATH_RE =
  /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$(?!\$)[^$\n]+?(?<!\\)\$)/g;

const SEE_ORIGINAL_OPTION_RE = /^\s*Option\s+[A-Z0-9]+\s*\(see original page\)\s*$/i;

const PASSAGE_PREFIX_RE =
  /^(Common Data(?:\s+for\s+Questions?\s+[A-Za-z0-9,\s&and-]+)?|Statement\s+for\s+Linked\s+Answer\s+Questions?(?:\s+[A-Za-z0-9,\s&and-]+)?|Linked\s+Answer\s+Questions?(?:\s+[A-Za-z0-9,\s&and-]+)?)\s*:\s*/i;

const STATEMENT_QUESTION_SPLIT_RE =
  /^(Statement\s*:\s*[\s\S]+?[.!?])\s+(Which\s+one\s+of\s+the\s+following[\s\S]*)$/i;

const LEADING_BLEED_RE =
  /^([^.?!]{1,40}\(\s*A\s*\)[\s\S]{1,220}?\(\s*D\s*\)\s*\S+(?:\s+\S+){0,6}?)\s+((?:A\s+polynomial|An?\s+[a-z]{3,}|The\s+[a-z]{3,}|Consider\s+(?:the|a)|For\s+(?:the|a)|If\s+the|Let\s+[A-Za-z]|Two\s+[a-z]{3,}|Which\s+one\s+of|Find\s+the)\b[\s\S]+)$/;

const TRAILING_OPTIONS_RE = /\b(?:is|are|be|given by)\s+((?:\([A-D]\)\s+[\s\S]+){2,})$/i;

const ASM_STATEMENT_RE =
  /^(?:[A-Z0-9_]+:\s*)?(?:MVI|MOV|LXI|LDA|STA|LHLD|SHLD|LDAX|STAX|ADD|ADC|SUB|SBB|ADI|ACI|SUI|SBI|INR|DCR|INX|DCX|DAD|ANA|ANI|ORA|ORI|XRA|XRI|CMP|CPI|JMP|JNZ|JZ|JC|JNC|JP|JM|CALL|RET|PUSH|POP|HLT|NOP|OUT|IN|RAL|RAR|RLC|RRC|XCHG|SPHL)\b/i;

const ASM_RUN_RE =
  /((?:(?:[A-Z0-9_]+:\s*)?(?:MVI|MOV|LXI|LDA|STA|LHLD|SHLD|LDAX|STAX|ADD|ADC|SUB|SBB|ADI|ACI|SUI|SBI|INR|DCR|INX|DCX|DAD|ANA|ANI|ORA|ORI|XRA|XRI|CMP|CPI|JMP|JNZ|JZ|JC|JNC|JP|JM|CALL|RET|PUSH|POP|HLT|NOP|OUT|IN|RAL|RAR|RLC|RRC|XCHG|SPHL)\b[^;\n]{0,36};\s*){3,})/gi;

function mapNonMathSegments(text: string, transform: (segment: string) => string): string {
  const parts = text.split(EXPLICIT_MATH_RE);
  return parts
    .map((part) => {
      if (!part) return "";
      const isMath =
        part.startsWith("$$") ||
        part.startsWith("\\[") ||
        part.startsWith("\\(") ||
        part.startsWith("$");
      return isMath ? part : transform(part);
    })
    .join("");
}

/** Converts single-block Unicode PDF matrix glyphs (....) into KaTeX bmatrix blocks. */
function convertUnicodeMatrices(segment: string, inline = false): string {
  return segment.replace(/[^]*?[]*/g, (rawMatch) => {
    const cleaned = rawMatch.replace(/\r?\n/g, " ");
    const rawSegments = cleaned
      .split(/[]+/)
      .map((part) => part.replace(/[\s]+/g, " ").trim())
      .filter(Boolean);

    if (rawSegments.length < 2) return rawMatch;

    const rows = rawSegments.map((row) => row.split(/\s+/).filter(Boolean));
    const colCount = rows[0]?.length ?? 0;
    if (colCount < 1 || colCount > 6) return rawMatch;

    const uniform = rows.every(
      (cells) =>
        cells.length === colCount &&
        cells.every((cell) => /^[+-−]?(?:\d+(?:\.\d+)?|[A-Za-z0-9_+\-−]+)$/.test(cell)),
    );
    if (!uniform) return rawMatch;

    const body = rows
      .map((cells) => cells.map((c) => c.replace(/−/g, "-")).join(" & "))
      .join(" \\\\ ");
    const latex = `\\begin{bmatrix} ${body} \\end{bmatrix}`;
    return inline ? `$${latex}$` : `\n$$${latex}$$\n`;
  });
}

/** Converts PDF curly-brace piecewise blocks (......) into KaTeX cases when unambiguous. */
function convertPiecewiseBlocks(segment: string): string {
  return segment.replace(
    /\s*([^\n]+?)\s+([A-Za-z][A-Za-z0-9_()*\s]{0,18}=)\s*\s*\s*([+-−]?\d+(?:\.\d+)?\s+(?:otherwise|elsewhere)|[^\n]+?)(?=\s+(?:Assuming|where|for|and|The|Find|Calculate|If|dy\b)|$)/g,
    (_full, branch1Raw: string, lhsRaw: string, branch2Raw: string) => {
      const splitBranch = (branch: string) => {
        const m = /^([+-−]?\d+(?:\.\d+)?|[A-Za-z0-9_()+-]+)\s+(.+)$/.exec(branch.trim());
        if (!m) return null;
        const val = (m[1] ?? "").replace(/−/g, "-");
        const condRaw = (m[2] ?? "").replace(/−/g, "-").trim();
        const cond = /^[A-Za-z]+(?:\s+[A-Za-z]+)*$/.test(condRaw) ? `\\text{${condRaw}}` : condRaw;
        return `${val}, & ${cond}`;
      };

      const lhs = lhsRaw.replace(/\s+/g, "").replace(/=$/, "");
      const line1 = splitBranch(branch1Raw);
      const line2 = splitBranch(branch2Raw);
      if (!line1 || !line2) return _full;
      return `\n$$${lhs} = \\begin{cases} ${line1} \\\\ ${line2} \\end{cases}$$\n`;
    },
  );
}

/** Cleans common PDF-to-text OCR spacing and vector-arrow noise without altering numeric values. */
export function cleanOcrSegment(segment: string, options?: { inline?: boolean }): string {
  let out = segment.replace(/\r\n/g, "\n");
  out = convertUnicodeMatrices(out, options?.inline ?? false);
  out = convertPiecewiseBlocks(out);

  return mapNonMathSegments(out, (plain) =>
    plain
      // Strip repeated isolated "r" glyphs left by PDF vector arrows (\vec{A} -> A r r).
      .replace(/(?:\s+r){2,}(?=\s|$|[.,;:?)])/g, "")
      .replace(/^r\s+(?=[A-Z])/g, "")
      // Normalize horizontal whitespace while preserving explicit line breaks and spaces next to $math$.
      .replace(/[ \t\u00a0]{2,}/g, " ")
      // Tighten spaced function calls & parenthesized math tokens like G (s ) -> G(s), h1 (t ) -> h1(t).
      .replace(
        /\(\s+([A-Za-z0-9δθωφαβγπµ+\-−/*^.]+(?:\s+[+\-−]\s+[A-Za-z0-9δθωπ.]+)?)\s+\)/g,
        "($1)",
      )
      .replace(/\(\s+([A-Za-z0-9δθωφαβγπ]+)\)/g, "($1)")
      .replace(/\(([A-Za-z0-9δθωφαβγπ]+)\s+\)/g, "($1)")
      .replace(
        /\b([A-Za-zδθω][A-Za-z0-9]{0,3})\s+\(([stxyzfvnk0-9](?:\s*[+\-−]\s*[A-Za-z0-9]+)?)\)/g,
        "$1($2)",
      )
      // Normalize spaced comparison operators like k> 0 -> k > 0.
      .replace(/([A-Za-z0-9)])>\s+0\b/g, "$1 > 0")
      .replace(/\s+([,.;:?])/g, "$1")
      .replace(/\s*∣∣\s*|\s*\|\|\s*/g, "\n\n"),
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Cleans an individual MCQ option label without removing signs, numbers, or units. */
export function cleanOptionText(option: string): string {
  const cleaned = cleanOcrSegment(option, { inline: true }).replace(/\n+/g, " ").trim();
  return cleaned || option.trim();
}

/** Formats standalone Common Data / Linked Answer blocks and statement/question transitions cleanly. */
function splitParagraphBlocks(text: string): FormattedQuestionBlock[] {
  const blocks: FormattedQuestionBlock[] = [];

  const pushProse = (prose: string) => {
    const trimmed = prose.trim();
    if (!trimmed) return;
    for (const chunk of trimmed.split(/\n{2,}/)) {
      const normalized = chunk.trim();
      if (!normalized) continue;
      const statementSplit = STATEMENT_QUESTION_SPLIT_RE.exec(normalized);
      if (statementSplit) {
        const stmt = (statementSplit[1] ?? "").trim();
        const q = (statementSplit[2] ?? "").trim();
        if (stmt) blocks.push({ kind: "paragraph", text: stmt });
        if (q) blocks.push({ kind: "paragraph", text: q });
        continue;
      }
      blocks.push({ kind: "paragraph", text: normalized });
    }
  };

  let cursor = 0;
  ASM_RUN_RE.lastIndex = 0;
  for (let match = ASM_RUN_RE.exec(text); match !== null; match = ASM_RUN_RE.exec(text)) {
    const codeText = match[1] ?? match[0];
    const start = match.index;
    const before = text.slice(cursor, start);
    const codeLines = codeText
      .split(";")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => `${line};`);

    if (codeLines.length >= 3 && codeLines.every((line) => ASM_STATEMENT_RE.test(line))) {
      pushProse(before);
      blocks.push({ kind: "code", lines: codeLines });
      cursor = start + match[0].length;
    }
  }

  pushProse(text.slice(cursor));
  return blocks;
}

/** Checks whether multiple non-empty options collapsed to identical text in OCR. */
export function detectDuplicateOptions(options: ReadonlyArray<string>): boolean {
  const cleaned = options
    .map((opt) => cleanOptionText(opt).toLowerCase())
    .filter((opt) => opt.length > 0 && !SEE_ORIGINAL_OPTION_RE.test(opt));
  if (cleaned.length <= 1) return false;
  return new Set(cleaned).size < cleaned.length;
}

/** Checks whether any option tells the user to inspect the original page scan. */
export function detectOriginalPageOptions(options: ReadonlyArray<string>): boolean {
  return options.some((opt) => SEE_ORIGINAL_OPTION_RE.test(opt));
}

/** Parses raw OCR/LaTeX question text and options into a structured, formattable view model. */
export function parseFormattedQuestion(
  rawText: string,
  options: ReadonlyArray<string> = [],
): ParsedFormattedQuestion {
  const { cleanText, figureNotice } = splitFigureNotice(rawText);
  const hasOriginalPageOptions = detectOriginalPageOptions(options);
  const hasDuplicateOptions = detectDuplicateOptions(options);

  let working = cleanOcrSegment(cleanText);
  let passage: QuestionPassage | null = null;

  const passageHeader = PASSAGE_PREFIX_RE.exec(working);
  if (passageHeader) {
    const rawTitle = (passageHeader[1] ?? "").trim();
    const afterHeader = working.slice(passageHeader[0].length);
    const paraSplitIdx = afterHeader.indexOf("\n\n");
    if (paraSplitIdx !== -1) {
      const passageBody = afterHeader.slice(0, paraSplitIdx).trim();
      const restStem = afterHeader.slice(paraSplitIdx + 2).trim();
      if (passageBody && restStem) {
        passage = {
          kind: /linked/i.test(rawTitle) ? "linked_answer" : "common_data",
          title: rawTitle,
          body: passageBody,
        };
        working = restStem;
      }
    }
  }

  let ocrBleedNote: string | null = null;
  if (!passage && options.length > 0) {
    const bleed = LEADING_BLEED_RE.exec(working);
    if (bleed) {
      const candidateBleed = (bleed[1] ?? "").trim();
      const candidateStem = (bleed[2] ?? "").trim();
      if (candidateBleed && candidateStem.length >= 25) {
        ocrBleedNote = candidateBleed;
        working = candidateStem;
      }
    }
  }

  let embeddedOptionsNote: string | null = null;
  if (hasOriginalPageOptions) {
    const trailing = TRAILING_OPTIONS_RE.exec(working);
    if (trailing) {
      const tail = (trailing[1] ?? "").trim();
      if (/\(A\)/.test(tail) && /\(B\)/.test(tail)) {
        embeddedOptionsNote = tail;
        working = working.slice(0, working.length - tail.length).trim();
      }
    }
  }

  const blocks = splitParagraphBlocks(working);
  const hasComplexMatrixScan =
    /[]/.test(working) || options.some((opt) => /[]/.test(opt));
  const needsOriginalPage =
    figureNotice !== null || hasOriginalPageOptions || hasDuplicateOptions || hasComplexMatrixScan;

  return {
    passage,
    blocks,
    figureNotice,
    ocrBleedNote,
    embeddedOptionsNote,
    hasOriginalPageOptions,
    hasDuplicateOptions,
    hasComplexMatrixScan,
    needsOriginalPage,
  };
}

/**
 * Formats noisy OCR text into a clean multi-block editable string for persistence when the
 * admin explicitly runs "Format OCR" (keeping existing `$LaTeX$` and `[Figure: ...]` notices).
 */
export function formatOcrQuestionForStorage(
  rawText: string,
  options: ReadonlyArray<string> = [],
): { text: string; options: string[]; changed: boolean } {
  const parsed = parseFormattedQuestion(rawText, options);
  const parts: string[] = [];

  if (parsed.passage) {
    parts.push(`${parsed.passage.title}:\n${parsed.passage.body}`);
  }
  if (parsed.ocrBleedNote) {
    parts.push(parsed.ocrBleedNote);
  }
  for (const block of parsed.blocks) {
    parts.push(block.kind === "code" ? block.lines.join("\n") : block.text);
  }
  if (parsed.embeddedOptionsNote) {
    parts.push(parsed.embeddedOptionsNote);
  }
  if (parsed.figureNotice) {
    parts.push(`[Figure: ${parsed.figureNotice}]`);
  }

  const nextText = parts.join("\n\n").trim();
  const nextOptions = options.map((opt) => cleanOptionText(opt));
  const changed =
    nextText !== rawText.trim() || nextOptions.some((opt, idx) => opt !== (options[idx] ?? ""));

  return { text: nextText || rawText, options: nextOptions, changed };
}
