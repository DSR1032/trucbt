import katex from "katex";
import "katex/dist/katex.min.css";

type MathTextProps = {
  text: string;
  className?: string;
};

const MATH_DELIMITER =
  /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|(?<!\\)\$(?!\$)[^$\n]+?(?<!\\)\$)/g;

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

export function MathText({ text, className }: MathTextProps) {
  const parts = text.split(MATH_DELIMITER);

  return (
    <span className={`break-words whitespace-pre-wrap ${className ?? ""}`}>
      {parts.map((part, index) => {
        if (!part) return null;

        const displayMode = part.startsWith("$$") || part.startsWith("\\[");
        const isMath = displayMode || part.startsWith("\\(") || part.startsWith("$");
        if (!isMath) return <span key={index}>{part}</span>;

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
