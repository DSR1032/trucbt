export type PlainMathNode =
  | { type: "text"; value: string }
  | { type: "katex"; latex: string }
  | { type: "sup"; base: string; sup: string }
  | { type: "sub"; base: string; sub: string }
  | { type: "over"; text: string; sub?: string }
  | { type: "hat"; base: string; sub: string };

const UNICODE_SUP_MAP: Record<string, string> = {
  "⁰": "0",
  "¹": "1",
  "²": "2",
  "³": "3",
  "⁴": "4",
  "⁵": "5",
  "⁶": "6",
  "⁷": "7",
  "⁸": "8",
  "⁹": "9",
  "⁺": "+",
  "⁻": "-",
  ⁿ: "n",
  ˣ: "x",
  ᵗ: "t",
};

const UNICODE_SUP_CHARS = Object.keys(UNICODE_SUP_MAP).join("");
const UNICODE_SUP_RE = new RegExp(`[${UNICODE_SUP_CHARS}]+`, "g");

function normalizeUnicodeSup(raw: string): string {
  return raw.replace(new RegExp(`[${UNICODE_SUP_CHARS}]`, "g"), (ch) => UNICODE_SUP_MAP[ch] ?? ch);
}

/** Converts an ASCII/Unicode mathematical expression fragment into valid KaTeX LaTeX. */
export function plainExprToLatex(raw: string): string {
  let out = raw.trim();
  out = out.replace(UNICODE_SUP_RE, (sup) => `^{${normalizeUnicodeSup(sup)}}`);
  out = out.replace(
    /\b(\d{1,3})\/(\d{1,3})\b/g,
    (_m, a: string, b: string) => `\\tfrac{${a}}{${b}}`,
  );

  out = out
    .replace(/−/g, "-")
    .replace(/×/g, "\\times ")
    .replace(/[·•]/g, "\\cdot ")
    .replace(/∠/g, "\\angle ")
    .replace(/°/g, "^\\circ")
    .replace(/∞/g, "\\infty ")
    .replace(/≤/g, "\\le ")
    .replace(/≥/g, "\\ge ")
    .replace(/≠/g, "\\ne ")
    .replace(/≈/g, "\\approx ")
    .replace(/∇/g, "\\nabla ")
    .replace(/∮/g, "\\oint ")
    .replace(/∫/g, "\\int ")
    .replace(/π/g, "\\pi ")
    .replace(/ω/g, "\\omega ")
    .replace(/θ/g, "\\theta ")
    .replace(/φ/g, "\\phi ")
    .replace(/α/g, "\\alpha ")
    .replace(/β/g, "\\beta ")
    .replace(/γ/g, "\\gamma ")
    .replace(/δ/g, "\\delta ")
    .replace(/ε/g, "\\varepsilon ")
    .replace(/µ/g, "\\mu ")
    .replace(/σ/g, "\\sigma ")
    .replace(/λ/g, "\\lambda ")
    .replace(/τ/g, "\\tau ")
    .replace(/√\(([^()]+)\)/g, (_m, inner: string) => `\\sqrt{${inner}}`)
    .replace(
      /√([+-]?\d+(?:\.\d+)?|[A-Za-z](?:_[A-Za-z0-9]+|[0-9])?)/g,
      (_m, atom: string) => `\\sqrt{${atom}}`,
    )
    .replace(/(?<![A-Za-z])(sin|cos|tan|exp|log|ln)(?=[\s(\d\\A-Za-z])/g, "\\$1 ")
    .replace(/(?<![A-Za-z])N0(?![0-9])/g, "N_0")
    .replace(/(?<![A-Za-z])I0(?![0-9])/g, "I_0")
    .replace(/(?<![A-Za-z])Z0(?![0-9])/g, "Z_0")
    .replace(/(?<![A-Za-z])r\\pi(?![A-Za-z0-9])/g, "r_\\pi")
    .replace(/(?<![A-Za-z])([au])([xyz])(?![A-Za-z0-9])/g, "$1_$2")
    .replace(/(?<![A-Za-z])([VRICLZhqaDNMxyfrps])([0-9])(?![0-9])/g, "$1_$2");

  out = out.replace(/\^\(([^()]+)\)/g, "^{$1}");
  return out.replace(/\s{2,}/g, " ").trim();
}

function findMatchingParen(src: string, openIdx: number, openCh = "(", closeCh = ")"): number {
  if (src[openIdx] !== openCh) return -1;
  let depth = 0;
  for (let i = openIdx; i < src.length; i++) {
    if (src[i] === openCh) depth++;
    else if (src[i] === closeCh) {
      depth--;
      if (depth === 0) return i;
    } else if (src[i] === "\n") {
      return -1;
    }
  }
  return -1;
}

/** Parses MATLAB-style semicolon matrix `[r1; r2]` at `pos`. */
function trySemicolonMatrix(src: string, pos: number): { end: number; latex: string } | null {
  if (src[pos] !== "[") return null;
  const closeIdx = src.indexOf("]", pos + 1);
  if (closeIdx === -1 || closeIdx - pos > 120) return null;
  const inner = src.slice(pos + 1, closeIdx);
  if (inner.includes("\n") || !inner.includes(";")) return null;
  if (/^Figure:/i.test(inner.trim())) return null;

  const rawRows = inner
    .split(";")
    .map((r) => r.trim())
    .filter(Boolean);
  if (rawRows.length < 2 || rawRows.length > 6) return null;

  const useComma = rawRows.some((r) => r.includes(","));
  const rows = rawRows.map((row) =>
    (useComma ? row.split(",") : row.split(/\s+/)).map((c) => c.trim()).filter(Boolean),
  );
  const cols = rows[0]?.length ?? 0;
  if (cols < 1 || cols > 6) return null;

  const valid = rows.every(
    (r) =>
      r.length === cols &&
      r.every((cell) =>
        /^[+-−]?(?:\d+(?:\.\d+)?(?:\s*[A-Za-zΩΩµ°∠]+)?|[A-Za-z0-9_∠°+\-−./]+)$/.test(cell),
      ),
  );
  if (!valid) return null;

  const formatCell = (cell: string) => {
    const unitMatch = /^([+-−]?\d+(?:\.\d+)?)\s+([A-Za-zΩΩµ]+)$/.exec(cell);
    if (unitMatch && unitMatch[1] && unitMatch[2]) {
      return `${unitMatch[1].replace(/−/g, "-")}\\,\\text{${unitMatch[2]}}`;
    }
    return plainExprToLatex(cell);
  };

  const body = rows.map((r) => r.map(formatCell).join(" & ")).join(" \\\\ ");
  return { end: closeIdx + 1, latex: `\\begin{bmatrix} ${body} \\end{bmatrix}` };
}

/** Parses single-row vector `[0 0.5]` immediately in `=...[0 0.5]x`. */
function tryInlineRowVector(src: string, pos: number): { end: number; latex: string } | null {
  if (src[pos] !== "[") return null;
  const before = src.slice(Math.max(0, pos - 6), pos).trimEnd();
  if (!before.endsWith("=")) return null;
  const closeIdx = src.indexOf("]", pos + 1);
  if (closeIdx === -1 || closeIdx - pos > 40) return null;
  const after = src[closeIdx + 1] ?? "";
  if (!/^[A-Za-z]/.test(after)) return null;
  const inner = src.slice(pos + 1, closeIdx).trim();
  if (!inner || inner.includes(";") || inner.includes(",")) return null;
  const cells = inner.split(/\s+/);
  if (cells.length < 2 || cells.length > 6) return null;
  if (!cells.every((c) => /^[+-−]?\d+(?:\.\d+)?$/.test(c))) return null;
  const body = cells.map((c) => c.replace(/−/g, "-")).join(" & ");
  return { end: closeIdx + 1, latex: `\\begin{bmatrix} ${body} \\end{bmatrix}` };
}

const VALID_UNIT_BOUNDARY_RE = /^[\s=+\-−×·(,[{;:]$/;

/** Parses `(expr)^exp` or `(expr)ⁿ` where the base is a balanced parenthesized expression. */
function tryBracketExponent(src: string, pos: number): { end: number; latex: string } | null {
  if (src[pos] !== "(") return null;
  if (pos > 0 && !VALID_UNIT_BOUNDARY_RE.test(src[pos - 1] ?? "")) return null;
  const close = findMatchingParen(src, pos);
  if (close === -1) return null;

  const baseInner = src.slice(pos + 1, close);

  // Case 1: Unicode superscript run right after closing paren, e.g. `(1/2)ⁿ`
  const uniMatch = new RegExp(`^[${UNICODE_SUP_CHARS}]+`).exec(src.slice(close + 1));
  if (uniMatch) {
    return {
      end: close + 1 + uniMatch[0].length,
      latex: `(${plainExprToLatex(baseInner)})^{${normalizeUnicodeSup(uniMatch[0])}}`,
    };
  }

  if (src[close + 1] !== "^") return null;

  const afterCaret = close + 2;
  let expEnd = -1;
  let rawExp = "";
  if (src[afterCaret] === "(") {
    const expClose = findMatchingParen(src, afterCaret);
    if (expClose === -1) return null;
    expEnd = expClose + 1;
    rawExp = src.slice(afterCaret + 1, expClose);
  } else if (src[afterCaret] === "{") {
    const expClose = src.indexOf("}", afterCaret + 1);
    if (expClose === -1) return null;
    expEnd = expClose + 1;
    rawExp = src.slice(afterCaret + 1, expClose);
  } else if (src[afterCaret] === "|") {
    const expClose = src.indexOf("|", afterCaret + 1);
    if (expClose === -1) return null;
    expEnd = expClose + 1;
    rawExp = src.slice(afterCaret, expClose + 1);
  } else {
    const m = /^[+-−]?[A-Za-z0-9.\u2212-]+/.exec(src.slice(afterCaret));
    if (!m) return null;
    expEnd = afterCaret + m[0].length;
    rawExp = m[0];
  }

  return {
    end: expEnd,
    latex: `(${plainExprToLatex(baseInner)})^{${plainExprToLatex(rawExp)}}`,
  };
}

/** Parses an algebraic numerator/denominator rational expression `num/den` starting at `pos`. */
function tryRationalFraction(src: string, pos: number): { end: number; latex: string } | null {
  if (pos > 0 && !VALID_UNIT_BOUNDARY_RE.test(src[pos - 1] ?? "")) return null;

  let cursor = pos;
  const prefixMatch =
    /^(?:(?:sin|cos|tan)\b|√\((?:[^()]+|\([^()]*\))+\)|√(?:\d+|[A-Za-z])|\d+(?:\.\d+)?[A-Za-z]?(?:[²³])?|[A-Za-z](?:[²³]|_[A-Za-z0-9]+)?)/.exec(
      src.slice(cursor),
    );
  let hasOuterParen = false;
  if (prefixMatch && src[cursor + prefixMatch[0].length] === "(") {
    cursor += prefixMatch[0].length;
  } else if (src[cursor] === "(") {
    // Allow chained outer parentheses
  } else if (prefixMatch) {
    cursor += prefixMatch[0].length;
  } else {
    return null;
  }

  while (src[cursor] === "(") {
    const close = findMatchingParen(src, cursor);
    if (close === -1) return null;
    hasOuterParen = true;
    cursor = close + 1;
    while (cursor < src.length && UNICODE_SUP_MAP[src.charAt(cursor)]) cursor++;
  }

  if (cursor === pos || src[cursor] !== "/" || src[cursor + 1] === "/") return null;
  const rawNum = src.slice(pos, cursor);
  cursor++;

  const isRadicalNum = rawNum.startsWith("√");
  if (!hasOuterParen && !isRadicalNum && !/^\d+(?:\.\d+)?$/.test(rawNum)) {
    if (!(src[cursor] === "(" && /^\d+[A-Za-z]$/.test(rawNum))) {
      return null;
    }
  }

  const denStart = cursor;
  let denHasParen = false;
  if (src[cursor] === "(") {
    const close = findMatchingParen(src, cursor);
    if (close === -1) return null;
    denHasParen = true;
    cursor = close + 1;
    while (src[cursor] === "(") {
      const nextClose = findMatchingParen(src, cursor);
      if (nextClose === -1) return null;
      cursor = nextClose + 1;
    }
    while (cursor < src.length && UNICODE_SUP_MAP[src.charAt(cursor)]) cursor++;
    if (src[cursor] === "^") {
      if (src[cursor + 1] === "(") {
        const expClose = findMatchingParen(src, cursor + 1);
        if (expClose !== -1) cursor = expClose + 1;
      } else {
        const mExp = /^\^[+-−]?[A-Za-z0-9]+/.exec(src.slice(cursor));
        if (mExp) cursor += mExp[0].length;
      }
    }
  } else {
    const denAtom =
      /^(?:√\((?:[^()]+|\([^()]*\))+\)|√(?:\d+|[A-Za-z])|\d*π|\d+√\d+|1\+j\b|\d+(?:\.\d+)?|ω(?![A-Za-z0-9]))/.exec(
        src.slice(cursor),
      );
    if (!denAtom) return null;
    cursor += denAtom[0].length;
    if (
      src[cursor] === "/" ||
      (/[A-Za-z.]/.test(src[cursor] ?? "") && src[cursor - 1] !== "π" && src[cursor - 1] !== "ω")
    ) {
      return null;
    }
  }

  if (src[cursor] === "/") return null;
  const rawDen = src.slice(denStart, cursor);
  if (
    !hasOuterParen &&
    !denHasParen &&
    !isRadicalNum &&
    /^\d+$/.test(rawNum) &&
    /^\d+$/.test(rawDen)
  ) {
    return { end: cursor, latex: `\\tfrac{${rawNum}}{${rawDen}}` };
  }

  const stripOuter = (s: string) => {
    if (s.startsWith("(") && s.endsWith(")")) {
      const close = findMatchingParen(s, 0);
      if (close === s.length - 1) return s.slice(1, -1);
    }
    return s;
  };

  const cleanNum = plainExprToLatex(stripOuter(rawNum));
  const cleanDen = plainExprToLatex(stripOuter(rawDen));
  if (!cleanNum || !cleanDen) return null;
  return { end: cursor, latex: `\\frac{${cleanNum}}{${cleanDen}}` };
}

function tryStructuredAt(src: string, pos: number): { end: number; latex: string } | null {
  const ch = src[pos];
  if (!ch) return null;
  if (ch === "[") {
    return trySemicolonMatrix(src, pos) ?? tryInlineRowVector(src, pos);
  }
  if (ch === "(") {
    return tryBracketExponent(src, pos) ?? tryRationalFraction(src, pos);
  }
  if (
    ch === "√" ||
    (ch >= "0" && ch <= "9") ||
    (ch >= "A" && ch <= "Z") ||
    (ch >= "a" && ch <= "z")
  ) {
    return tryRationalFraction(src, pos);
  }
  return null;
}

const PLAIN_TOKEN_SRC = [
  // 1. Leibniz derivative: d²n/dx², dy/dx, dx/dt
  String.raw`\b(?<derivNum>d(?:²|\^2)?[A-Za-z])\/(?<derivDen>d[A-Za-z](?:²|\^2)?)(?![A-Za-z0-9])`,
  // 2. Limit: lim t→∞
  String.raw`\blim\s+(?<limVar>[A-Za-z])→(?<limVal>∞|[+-−]?\d+)(?![A-Za-z0-9])`,
  // 3. Inverse Laplace L⁻¹[
  String.raw`\b(?<laplace>L⁻¹)(?=\[)`,
  // 4. Dotted derivative: ẋ1, ẋ
  String.raw`(?<![A-Za-z0-9])(?<dotVar>x\u0307|\u1e8b)(?<dotSub>[0-9]?)(?![A-Za-z0-9])`,
  // 5. Square root with parens or atom
  String.raw`√(?:\((?<sqrtParen>(?:[^()]+|\([^()]*\))+)\)|(?<sqrtAtom>[+-−]?\d+(?:\.\d+)?|[A-Za-z](?:_[A-Za-z0-9]+|[0-9])?))`,
  // 6. Flip-flop Q̄A, Q̄B overline+subscript
  String.raw`\b(?<qbarBase>[A-Z])[\u0304\u0305]+(?<qbarSub>[A-Z0-9])\b`,
  // 7. Combining overline: X̅, XYZ̅
  String.raw`(?<over>[A-Za-z0-9]+[\u0304\u0305]+)`,
  // 8. Unit-vector hat notation: `aˆ x`, `â x`, `â x`
  String.raw`(?<hatBase>[a-zA-Z])\s*\u02c6\s*(?<hatSub>[xyzrn\u03b8\u03c6])`,
  String.raw`\u00e2\s*(?<aHatSub>[xyzrn])`,
  // 9. Explicit caret exponent (multi-digit or single/word base, balanced parens/braces/|n|)
  String.raw`(?<supBase>\d+(?:\.\d+)?|[A-Za-z0-9\]])\^(?<supVal>\((?:[^()\n]+|\([^()\n]*\))+\)|\{[^}]+\}|\|[^|\n]+\||[+-−]?[A-Za-z0-9.\u2212-]+)`,
  // 10. Unicode superscript run attached to number, identifier, or Greek base (z⁻¹, 10¹⁶, cm², π², cos⁴, eᵗ)
  String.raw`(?<usupBase>\d+(?:\.\d+)?|[A-Za-z]+|[\u0370-\u03ff\]])(?<usupVal>[${UNICODE_SUP_CHARS}]+)`,
  // 11. Explicit underscore subscript: `h_1`, `V_{GS}`
  String.raw`(?<subBase>[A-Za-z\u03b8\u03c9\u03b5\u03bc\u03c3])_(?<subVal>\{[^}]+\}|[A-Za-z0-9]+)`,
  // 12. Exponential power with Unicode minus / hyphen: `e−5t`, `e −2s`, `e −t`
  String.raw`\be\s*(?<expSign>[\u2212-])\s*(?<expVal>\d*[A-Za-z]{1,2}|\d+)(?=\s|$|[.,;)+(\u2212-])`,
  // 13. Polynomial term pair `a4 x4` and coefficient-variable powers `3x2`, `5s2`
  String.raw`\b(?<polyA>a)(?<polyDeg>\d)\s+(?<polyX>x)(?<polyExp>[2-9])\b`,
  String.raw`\b(?<coeffNum>\d+)(?<coeffVar>[xyzst])(?<coeffPow>[2-9])(?=[+\-−=)\s]|$)`,
  // 14. Unit squares after slash: `/V2`, `/cm2`
  String.raw`(?<unitSlash>\/)(?<unitSym>cm|m|V|s)(?<unitExp>2|3)\b`,
  // 15. Logarithm base `log23`, `log2`, `log10`
  String.raw`\b(?<logFn>log)(?<logBase>2(?=3\b)|(?:2|10)(?=\b|\())`,
  // 16. Unit vector components (Unicode subscript `aₓ`, leading digit `8ax`, or `ux/uy/uz`)
  String.raw`(?<uniVec>a)\u2093`,
  String.raw`(?:(?<=\d)(?<vecA>a)|(?<![A-Za-z0-9])(?<vecU>u))(?<vecAxis>[xyz])(?![A-Za-z0-9])`,
  // 17. Unambiguous scientific & circuit subscripts (including flip-flop DA/DB/QA/QB & Unicode `rπ`)
  String.raw`(?<![A-Za-z0-9])(?<namedSub>(?:V(?:out|in|th|cc|ee|dd|ss|gs|ds|be|ce|ac|dc|TN|TH|GS|DS|BE|CE|CC|EE|DD|SS|Z|B|L1|BEon|CEsat|Tp|Tn|p|o|i|x)|R(?:out|in|th|eq|x|s|[LDESBCAF])|C(?:ox|gs|gd|ds|[Ec])|I(?:out|in|Load|DC|CO|[LCBDS])|N[AEBD0]|D[AB]|Q[AB]|k(?:[npfN]|_?[NP])|g[m]|r\u03c0|S_[XYN]|Rx|f(?:3dB|[cm])|\u00b5(?:r|0|n(?![A-Za-z]))|[\u03b2\u03b5\u03b8\u03c9][riLtc0-9n]|[VRICLZhqaDNMxyrsHfSc][0-9](?!\d)|i[1-6](?!\d)|Q[0-9](?!\d)))(?![A-Za-z0-9])`,
].join("|");

/** Tokenizes a plain text (non-LaTeX) segment into structured math/typography nodes. */
export function tokenizePlainMath(segment: string): PlainMathNode[] {
  const nodes: PlainMathNode[] = [];
  const tokenRegex = new RegExp(PLAIN_TOKEN_SRC, "g");
  let textStart = 0;
  let i = 0;

  const flushText = (end: number) => {
    if (end > textStart) {
      nodes.push({ type: "text", value: segment.slice(textStart, end) });
    }
  };

  while (i < segment.length) {
    const headHit = tryStructuredAt(segment, i);
    if (headHit) {
      flushText(i);
      nodes.push({ type: "katex", latex: headHit.latex });
      i = headHit.end;
      textStart = i;
      continue;
    }

    tokenRegex.lastIndex = i;
    const match = tokenRegex.exec(segment);
    const limit = match ? match.index : segment.length;

    // Monotonically scan `[`, `(`, `√`, digits, etc. strictly before next regex hit
    let matchedStructured = false;
    for (let k = i + 1; k < limit; k++) {
      const hit = tryStructuredAt(segment, k);
      if (hit) {
        flushText(k);
        nodes.push({ type: "katex", latex: hit.latex });
        i = hit.end;
        textStart = i;
        matchedStructured = true;
        break;
      }
    }
    if (matchedStructured) continue;
    if (!match) break;

    flushText(match.index);
    const g = match.groups ?? {};

    if (g["derivNum"] && g["derivDen"]) {
      const num = g["derivNum"].replace(/²|\^2/g, "^2");
      const den = g["derivDen"].replace(/²|\^2/g, "^2");
      nodes.push({ type: "katex", latex: `\\frac{${num}}{${den}}` });
    } else if (g["limVar"] && g["limVal"]) {
      const val = g["limVal"].replace("∞", "\\infty").replace(/−/g, "-");
      nodes.push({ type: "katex", latex: `\\lim_{${g["limVar"]} \\to ${val}}` });
    } else if (g["laplace"]) {
      nodes.push({ type: "katex", latex: "\\mathcal{L}^{-1}" });
    } else if (g["dotVar"]) {
      const sub = g["dotSub"] ? `_${g["dotSub"]}` : "";
      nodes.push({ type: "katex", latex: `\\dot{x}${sub}` });
    } else if (g["sqrtParen"] || g["sqrtAtom"]) {
      const inner = plainExprToLatex(g["sqrtParen"] ?? g["sqrtAtom"] ?? "");
      nodes.push({ type: "katex", latex: `\\sqrt{${inner}}` });
    } else if (g["qbarBase"] && g["qbarSub"]) {
      nodes.push({ type: "over", text: g["qbarBase"], sub: g["qbarSub"] });
    } else if (g["over"]) {
      nodes.push({ type: "over", text: g["over"].replace(/[\u0304\u0305]+/g, "") });
    } else if (g["hatBase"] && g["hatSub"]) {
      nodes.push({ type: "hat", base: g["hatBase"], sub: g["hatSub"] });
    } else if (g["aHatSub"]) {
      nodes.push({ type: "hat", base: "a", sub: g["aHatSub"] });
    } else if (g["supBase"] && g["supVal"]) {
      const base = g["supBase"];
      const val = g["supVal"];
      const cleanVal =
        (val.startsWith("{") && val.endsWith("}")) || (val.startsWith("(") && val.endsWith(")"))
          ? val.slice(1, -1)
          : val;
      if (base === "e" && /[()ωπμαβθ−-]/.test(cleanVal)) {
        nodes.push({ type: "katex", latex: `e^{${plainExprToLatex(cleanVal)}}` });
      } else {
        nodes.push({ type: "sup", base, sup: cleanVal });
      }
    } else if (g["usupBase"] && g["usupVal"]) {
      nodes.push({
        type: "sup",
        base: g["usupBase"],
        sup: normalizeUnicodeSup(g["usupVal"]),
      });
    } else if (g["subBase"] && g["subVal"]) {
      const val = g["subVal"];
      const cleanVal = val.startsWith("{") && val.endsWith("}") ? val.slice(1, -1) : val;
      nodes.push({ type: "sub", base: g["subBase"], sub: cleanVal });
    } else if (g["expSign"] && g["expVal"]) {
      nodes.push({ type: "sup", base: "e", sup: g["expSign"] + g["expVal"] });
    } else if (g["polyA"] && g["polyDeg"] && g["polyX"] && g["polyExp"]) {
      nodes.push({ type: "sub", base: g["polyA"], sub: g["polyDeg"] });
      nodes.push({ type: "text", value: " " });
      nodes.push({ type: "sup", base: g["polyX"], sup: g["polyExp"] });
    } else if (g["coeffNum"] && g["coeffVar"] && g["coeffPow"]) {
      nodes.push({ type: "sup", base: g["coeffNum"] + g["coeffVar"], sup: g["coeffPow"] });
    } else if (g["unitSlash"] && g["unitSym"] && g["unitExp"]) {
      nodes.push({ type: "sup", base: g["unitSlash"] + g["unitSym"], sup: g["unitExp"] });
    } else if (g["logFn"] && g["logBase"]) {
      nodes.push({ type: "sub", base: "log", sub: g["logBase"] });
    } else if (g["uniVec"]) {
      nodes.push({ type: "sub", base: g["uniVec"], sub: "x" });
    } else if ((g["vecA"] || g["vecU"]) && g["vecAxis"]) {
      nodes.push({ type: "sub", base: (g["vecA"] ?? g["vecU"])!, sub: g["vecAxis"] });
    } else if (g["namedSub"]) {
      const token = g["namedSub"];
      if (token.includes("_")) {
        const [b, s] = token.split("_");
        nodes.push({ type: "sub", base: b!, sub: s! });
      } else {
        nodes.push({ type: "sub", base: token.slice(0, 1), sub: token.slice(1) });
      }
    } else {
      nodes.push({ type: "text", value: match[0] });
    }

    i = match.index + match[0].length;
    textStart = i;
  }

  flushText(segment.length);
  return nodes;
}
