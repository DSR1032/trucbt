import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, FileImage } from "lucide-react";
import { InlinePagePreview } from "@/components/InlinePagePreview";
import { MathText } from "@/components/MathText";
import { Button } from "@/components/ui/button";
import { cleanOptionText, parseFormattedQuestion } from "@/lib/question-format";

type FormattedOptionTextProps = {
  option: string;
};

const SEE_ORIGINAL_RE = /^\s*(Option\s+[A-Z0-9]+)\s*\(see original page\)\s*$/i;

/** Formats a single answer choice, styling "(see original page)" placeholders distinctly. */
export function FormattedOptionText({ option }: FormattedOptionTextProps) {
  const cleaned = cleanOptionText(option);
  const placeholder = SEE_ORIGINAL_RE.exec(cleaned);
  if (placeholder) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="font-medium text-foreground">{placeholder[1]}</span>
        <span className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
          see original page
        </span>
      </span>
    );
  }
  return <MathText text={cleaned} />;
}

type FormattedQuestionProps = {
  text: string;
  options?: ReadonlyArray<string> | undefined;
  sourcePage?: number | null | undefined;
  paperId?: string | undefined;
  localPageImage?: string | undefined;
  onOpenOriginalPage?: (() => void) | undefined;
  forceInlinePage?: boolean | undefined;
  autoExpandScan?: boolean | undefined;
  compact?: boolean | undefined;
  showPageControls?: boolean | undefined;
};

/**
 * Renders question statements, Common Data / Linked Answer passages, code blocks,
 * OCR math expressions, figure callouts, and optional inline original page scans
 * consistently across exam, review, quick-test, and results views.
 */
export function FormattedQuestion({
  text,
  options = [],
  sourcePage = null,
  paperId,
  localPageImage,
  onOpenOriginalPage,
  forceInlinePage = false,
  autoExpandScan = false,
  compact = false,
  showPageControls = true,
}: FormattedQuestionProps) {
  const [inlineOpen, setInlineOpen] = useState(false);

  const parsed = useMemo(() => parseFormattedQuestion(text, options), [options, text]);

  const canShowInline = Boolean(sourcePage && (paperId || localPageImage));
  const isInlineVisible =
    canShowInline &&
    (forceInlinePage || inlineOpen || (autoExpandScan && parsed.needsOriginalPage));

  return (
    <div className="space-y-3">
      {parsed.passage ? (
        <div className="rounded-lg border border-border bg-secondary/40 px-3.5 py-3">
          <p className="label-eyebrow text-accent">
            {parsed.passage.kind === "linked_answer" ? "Linked answer" : "Common data"} ·{" "}
            {parsed.passage.title}
          </p>
          <div className="mt-1.5 max-w-[65ch] break-words font-serif text-sm leading-relaxed text-foreground sm:text-[15px]">
            <MathText text={parsed.passage.body} />
          </div>
        </div>
      ) : null}

      {parsed.ocrBleedNote ? (
        <details className="rounded-md border border-border/80 bg-secondary/30 px-3 py-1.5 text-xs text-muted-foreground">
          <summary className="cursor-pointer font-mono text-[11px] select-none hover:text-foreground">
            OCR overflow text from adjacent question (click to inspect)
          </summary>
          <p className="mt-1.5 font-serif text-xs leading-relaxed text-muted-foreground">
            <MathText text={parsed.ocrBleedNote} />
          </p>
        </details>
      ) : null}

      <div
        className={
          compact
            ? "max-w-[68ch] space-y-2.5 break-words font-serif text-[15px] leading-relaxed"
            : "max-w-[62ch] space-y-3 break-words font-serif text-base leading-relaxed sm:text-lg"
        }
      >
        {parsed.blocks.map((block, index) =>
          block.kind === "code" ? (
            <pre
              key={index}
              className="overflow-x-auto rounded-lg border border-border bg-secondary/50 px-3.5 py-2.5 font-mono text-xs leading-relaxed text-foreground sm:text-[13px]"
            >
              <code>{block.lines.join("\n")}</code>
            </pre>
          ) : (
            <p key={index}>
              <MathText text={block.text} />
            </p>
          ),
        )}
      </div>

      {parsed.embeddedOptionsNote ? (
        <div className="rounded-md border border-border bg-secondary/30 px-3 py-2 text-xs text-muted-foreground">
          <span className="font-mono text-[11px] uppercase tracking-wider text-foreground">
            OCR option preview:
          </span>{" "}
          <span className="font-serif text-xs text-foreground">
            <MathText text={parsed.embeddedOptionsNote} />
          </span>
        </div>
      ) : null}

      {parsed.figureNotice ? (
        <div className="rounded-lg border border-accent/30 bg-accent-soft px-3 py-2 text-xs text-foreground">
          <span className="font-mono uppercase tracking-wider text-accent">Figure:</span>{" "}
          {parsed.figureNotice}.
          {showPageControls && sourcePage
            ? " Open the original page below to inspect the diagram."
            : ""}
        </div>
      ) : null}

      {parsed.hasDuplicateOptions ? (
        <div className="rounded-lg border border-warning/40 bg-warning-soft/60 px-3 py-2 text-xs text-foreground">
          <span className="font-mono uppercase tracking-wider text-warning">OCR signs note:</span>{" "}
          Some options look identical because signs or overbars were dropped in OCR
          {sourcePage ? ` — check page ${sourcePage} for exact notation.` : "."}
        </div>
      ) : (parsed.hasOriginalPageOptions || parsed.hasComplexMatrixScan) && !parsed.figureNotice ? (
        <div className="rounded-lg border border-accent/30 bg-accent-soft px-3 py-2 text-xs text-foreground">
          <span className="font-mono uppercase tracking-wider text-accent">Scan note:</span>{" "}
          {parsed.hasComplexMatrixScan
            ? "Multi-line matrix notation appears on the original page"
            : "Option expressions are shown on the original page"}
          {sourcePage ? ` (p. ${sourcePage}).` : "."}
        </div>
      ) : null}

      {showPageControls && (onOpenOriginalPage || canShowInline) ? (
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {onOpenOriginalPage ? (
            <Button
              type="button"
              variant={parsed.needsOriginalPage ? "secondary" : "outline"}
              size="sm"
              className={parsed.needsOriginalPage ? "border border-accent/40" : ""}
              onClick={onOpenOriginalPage}
            >
              View original page{sourcePage ? ` (p. ${sourcePage})` : ""}
            </Button>
          ) : null}
          {canShowInline && !forceInlinePage ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setInlineOpen((open) => !open)}
              aria-expanded={inlineOpen}
            >
              <FileImage className="size-3.5" aria-hidden="true" />
              {inlineOpen ? "Hide scan inline" : `Show scan inline (p. ${sourcePage})`}
              {inlineOpen ? (
                <ChevronUp className="size-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-3.5" aria-hidden="true" />
              )}
            </Button>
          ) : null}
        </div>
      ) : null}

      {isInlineVisible && sourcePage ? (
        <InlinePagePreview
          page={sourcePage}
          paperId={paperId}
          localImage={localPageImage}
          onOpenFullViewer={onOpenOriginalPage}
        />
      ) : null}
    </div>
  );
}
