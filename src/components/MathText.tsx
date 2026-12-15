import { Fragment, useMemo, type ReactNode } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { tokenizePlainMath } from "@/lib/plain-math";

type MathTextProps = {
  text: string;
  className?: string;
};

const MATH_DELIMITER =
  /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$(?!\$)[^$\n]+?(?<!\\)\$)/g;

const BLOCK_KATEX_RE = /\\begin\{(?:[bpvV]?matrix|cases|array|aligned)/;
const TALL_KATEX_RE = /\\(?:frac|dfrac|int|iint|iiint|oint|sum|prod|lim|begin)\b|\\sqrt/;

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

function renderInlineKatex(latex: string, key: string | number, fallback = latex): ReactNode {
  const html = typeset(latex, false);
  if (!html) return <span key={key}>{fallback}</span>;
  const hasMatrix = BLOCK_KATEX_RE.test(latex);
  const isTall = !hasMatrix && TALL_KATEX_RE.test(latex);
  return (
    <span
      key={key}
      className={
        hasMatrix
          ? "inline-block max-w-full overflow-x-auto align-middle"
          : isTall
            ? "inline-block max-w-full align-middle"
            : "inline max-w-full"
      }
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function renderPlainSegment(segment: string, keyPrefix: string): ReactNode {
  if (!segment) return null;
  const tokens = tokenizePlainMath(segment);
  return tokens.map((tok, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (tok.type) {
      case "text":
        return <Fragment key={key}>{tok.value}</Fragment>;
      case "katex":
        return renderInlineKatex(tok.latex, key);
      case "hat":
        return (
          <span key={key} className="inline-flex items-baseline whitespace-nowrap">
            <span>{tok.base === "a" ? "\u00e2" : `${tok.base}\u0302`}</span>
            <sub className="text-[0.72em]">{tok.sub}</sub>
          </span>
        );
      case "over":
        return (
          <Fragment key={key}>
            <span className="inline-block border-t border-current pt-[1px] leading-[1.08]">
              {tok.text}
            </span>
            {tok.sub ? <sub className="text-[0.72em]">{tok.sub}</sub> : null}
          </Fragment>
        );
      case "sup":
        return (
          <Fragment key={key}>
            {tok.base}
            <sup className="text-[0.72em]">{tok.sup}</sup>
          </Fragment>
        );
      case "sub":
        return (
          <Fragment key={key}>
            {tok.base}
            <sub className="text-[0.72em]">{tok.sub}</sub>
          </Fragment>
        );
    }
  });
}

export function MathText({ text, className }: MathTextProps) {
  const rendered = useMemo(() => {
    const parts = text.split(MATH_DELIMITER);
    return parts.map((part, index) => {
      if (!part) return null;

      const displayMode = part.startsWith("$$") || part.startsWith("\\[");
      const isMath = displayMode || part.startsWith("\\(") || part.startsWith("$");
      if (!isMath) {
        return <Fragment key={index}>{renderPlainSegment(part, `p${index}`)}</Fragment>;
      }

      const latex = part.slice(
        displayMode || part.startsWith("\\(") ? 2 : 1,
        displayMode || part.startsWith("\\(") ? -2 : -1,
      );
      if (displayMode) {
        const html = typeset(latex, true);
        if (!html) return <span key={index}>{part}</span>;
        return (
          <span
            key={index}
            className="my-2 block overflow-x-auto py-1"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      }

      return renderInlineKatex(latex, index, part);
    });
  }, [text]);

  return <span className={`break-words whitespace-pre-wrap ${className ?? ""}`}>{rendered}</span>;
}
