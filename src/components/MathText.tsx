import { Fragment, type ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

type MathTextProps = {
  text: string;
  className?: string;
};

const MATH_DELIMITER =
  /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$(?!\$)[^$\n]+?(?<!\\)\$)/g;

/** Safe typographic math token matcher for plain OCR segments without `$...$` delimiters. */
const PLAIN_MATH_TOKEN = new RegExp(
  [
    // 1. Unit-vector hat notation: `aˆ x`, `â x`, `â x`
    String.raw`(?<hatBase>[a-zA-Z])\s*\u02c6\s*(?<hatSub>[xyzrn\u03b8\u03c6])`,
    String.raw`\u00e2\s*(?<aHatSub>[xyzrn])`,
    // 2. Boolean/bar combining overline: `X̅`, `XYZ̅`, `z̅`
    String.raw`(?<over>[A-Za-z0-9]+[\u0304\u0305]+)`,
    // 3. Explicit caret exponent: `x^2`, `10^4`, `e^{-2s}`
    String.raw`(?<supBase>[A-Za-z0-9\)\]])\^(?<supVal>\{[^}]+\}|[+-]?[A-Za-z0-9.\u2212-]+)`,
    // 4. Explicit underscore subscript: `h_1`, `V_{GS}`
    String.raw`(?<subBase>[A-Za-z\u03b8\u03c9\u03b5\u03bc\u03c3])_(?<subVal>\{[^}]+\}|[A-Za-z0-9]+)`,
    // 5. Exponential power with Unicode minus / hyphen: `e−5t`, `e −2s`, `e −t`
    String.raw`\be\s*(?<expSign>[\u2212-])\s*(?<expVal>\d*[A-Za-z]{1,2}|\d+)(?=\s|$|[.,;)+(\u2212-])`,
    // 6. Polynomial term pair normalized cleanly: `a4 x4` -> a₄ x⁴
    String.raw`\b(?<polyA>a)(?<polyDeg>\d)\s+(?<polyX>x)(?<polyExp>[2-9])\b`,
    // 7. Unit squares after slash: `/V2`, `/cm2`
    String.raw`(?<unitSlash>\/)(?<unitSym>cm|m|V|s)(?<unitExp>2|3)\b`,
    // 8. Unambiguous scientific & circuit subscripts (case-sensitive to avoid words like IS/ID/IN)
    String.raw`(?<![A-Za-z0-9])(?<namedSub>(?:V(?:out|in|th|cc|ee|dd|ss|gs|ds|be|ce|TN|TH|GS|DS|BE|CE|CC|EE|DD|SS|Z|B|L1)|R(?:out|in|th|eq|[LDESBCAF])|C(?:ox|gs|gd|ds)|I(?:out|in|Load|L)|gm|kN|log(?:2|10)|[\u03b5\u03b8\u03c9][riLt0-9n]|[VRICLZhqaDN][0-9]|i[1-6]|Q[0-9](?!\d)))\b`,
  ].join("|"),
  "g",
);

function typeset(latex: string, displayMode: boolean) {
  try {
    return katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      strict: "ignore",
      trust: false,
    });
  } catch {
    return null;
  }
}

function stripBraces(value: string): string {
  return value.startsWith("{") && value.endsWith("}") ? value.slice(1, -1) : value;
}

function renderPlainSegment(segment: string, keyPrefix: string): ReactNode {
  if (!segment) return null;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let tokenIndex = 0;

  PLAIN_MATH_TOKEN.lastIndex = 0;
  for (
    let match = PLAIN_MATH_TOKEN.exec(segment);
    match !== null;
    match = PLAIN_MATH_TOKEN.exec(segment)
  ) {
    if (match.index > cursor) {
      nodes.push(segment.slice(cursor, match.index));
    }

    const tokenKey = `${keyPrefix}-${tokenIndex++}`;
    const g = match.groups ?? {};

    if (g["hatBase"] && g["hatSub"]) {
      nodes.push(
        <span key={tokenKey} className="inline-flex items-baseline whitespace-nowrap">
          <span>{g["hatBase"]}&#x0302;</span>
          <sub className="text-[0.72em]">{g["hatSub"]}</sub>
        </span>,
      );
    } else if (g["aHatSub"]) {
      nodes.push(
        <span key={tokenKey} className="inline-flex items-baseline whitespace-nowrap">
          <span>&#x00e2;</span>
          <sub className="text-[0.72em]">{g["aHatSub"]}</sub>
        </span>,
      );
    } else if (g["over"]) {
      const cleanLetters = g["over"].replace(/[\u0304\u0305]+/g, "");
      nodes.push(
        <span
          key={tokenKey}
          className="inline-block border-t border-current pt-[1px] leading-[1.08]"
        >
          {cleanLetters}
        </span>,
      );
    } else if (g["supBase"] && g["supVal"]) {
      nodes.push(
        <Fragment key={tokenKey}>
          {g["supBase"]}
          <sup className="text-[0.72em]">{stripBraces(g["supVal"])}</sup>
        </Fragment>,
      );
    } else if (g["subBase"] && g["subVal"]) {
      nodes.push(
        <Fragment key={tokenKey}>
          {g["subBase"]}
          <sub className="text-[0.72em]">{stripBraces(g["subVal"])}</sub>
        </Fragment>,
      );
    } else if (g["expSign"] && g["expVal"]) {
      nodes.push(
        <Fragment key={tokenKey}>
          e<sup className="text-[0.72em]">{g["expSign"] + g["expVal"]}</sup>
        </Fragment>,
      );
    } else if (g["polyA"] && g["polyDeg"] && g["polyX"] && g["polyExp"]) {
      nodes.push(
        <Fragment key={tokenKey}>
          {g["polyA"]}
          <sub className="text-[0.72em]">{g["polyDeg"]}</sub> {g["polyX"]}
          <sup className="text-[0.72em]">{g["polyExp"]}</sup>
        </Fragment>,
      );
    } else if (g["unitSlash"] && g["unitSym"] && g["unitExp"]) {
      nodes.push(
        <Fragment key={tokenKey}>
          {g["unitSlash"]}
          {g["unitSym"]}
          <sup className="text-[0.72em]">{g["unitExp"]}</sup>
        </Fragment>,
      );
    } else if (g["namedSub"]) {
      const token = g["namedSub"];
      const splitAt = token.startsWith("log") ? 3 : 1;
      nodes.push(
        <Fragment key={tokenKey}>
          {token.slice(0, splitAt)}
          <sub className="text-[0.72em]">{token.slice(splitAt)}</sub>
        </Fragment>,
      );
    } else {
      nodes.push(match[0]);
    }

    cursor = match.index + match[0].length;
  }

  if (cursor < segment.length) {
    nodes.push(segment.slice(cursor));
  }
  return nodes;
}

export function MathText({ text, className }: MathTextProps) {
  const parts = text.split(MATH_DELIMITER);

  return (
    <span className={`break-words whitespace-pre-wrap ${className ?? ""}`}>
      {parts.map((part, index) => {
        if (!part) return null;

        const displayMode = part.startsWith("$$") || part.startsWith("\\[");
        const isMath = displayMode || part.startsWith("\\(") || part.startsWith("$");
        if (!isMath) {
          return <Fragment key={index}>{renderPlainSegment(part, `p${index}`)}</Fragment>;
        }

        const latex = displayMode
          ? part.slice(2, -2)
          : part.startsWith("\\(")
            ? part.slice(2, -2)
            : part.slice(1, -1);
        const html = typeset(latex, displayMode);
        if (!html) return <span key={index}>{part}</span>;

        return (
          <span
            key={index}
            className={
              displayMode
                ? "my-3 block overflow-x-auto py-1"
                : "inline-block max-w-full align-middle"
            }
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </span>
  );
}
