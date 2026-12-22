import { useRef } from "react";
import { Check, Sparkles } from "lucide-react";
import { FormattedOptionText, FormattedQuestion } from "@/components/FormattedQuestion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { OPTION_LETTERS } from "@/lib/format";
import {
  formatNatRange,
  formatOptionIndexList,
  normalizeOptionIndices,
  toggleAnswerIndex,
  type QuestionType,
} from "@/lib/scoring";

type FormattedOptionsPickerProps = {
  options: ReadonlyArray<string>;
  correctIndex: number | null;
  correctIndices?: number[] | null;
  questionType?: QuestionType;
  natAnswerMin?: number | null;
  natAnswerMax?: number | null;
  onChangeCorrectIndex: (index: number) => void;
  onChangeCorrectIndices?: (indices: number[] | null) => void;
  onChangeNatRange?: (min: number | null, max: number | null) => void;
};

/**
 * Clickable A/B/C/D option cards (MCQ or MSQ) or NAT range inputs with clean formatted math
 * rendering for both Admin Review and Upload Preview.
 */
export function FormattedOptionsPicker({
  options,
  correctIndex,
  correctIndices = null,
  questionType = "mcq",
  natAnswerMin = null,
  natAnswerMax = null,
  onChangeCorrectIndex,
  onChangeCorrectIndices,
  onChangeNatRange,
}: FormattedOptionsPickerProps) {
  if (questionType === "nat") {
    const rangeLabel = formatNatRange(natAnswerMin, natAnswerMax);
    return (
      <div className="mt-3 space-y-2 rounded-lg border border-border bg-secondary/20 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Numerical answer (NAT)
          </span>
          {rangeLabel ? (
            <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-accent">
              Key: {rangeLabel}
            </span>
          ) : (
            <span className="font-mono text-[11px] text-destructive">No NAT range set</span>
          )}
        </div>
        {onChangeNatRange ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-muted-foreground">
              Accepted minimum
              <Input
                type="number"
                step="any"
                value={natAnswerMin ?? ""}
                onChange={(event) =>
                  onChangeNatRange(
                    event.target.value === "" ? null : Number(event.target.value),
                    natAnswerMax,
                  )
                }
                aria-label="Accepted answer minimum"
              />
            </label>
            <label className="space-y-1 text-xs text-muted-foreground">
              Accepted maximum
              <Input
                type="number"
                step="any"
                value={natAnswerMax ?? ""}
                onChange={(event) =>
                  onChangeNatRange(
                    natAnswerMin,
                    event.target.value === "" ? null : Number(event.target.value),
                  )
                }
                aria-label="Accepted answer maximum"
              />
            </label>
          </div>
        ) : null}
      </div>
    );
  }

  if (options.length === 0) {
    return (
      <p className="mt-3 text-xs italic text-muted-foreground">
        No options listed — click Edit text to add choices if needed.
      </p>
    );
  }

  const isMsq = questionType === "msq";
  const selectedMsqIndices = normalizeOptionIndices(correctIndices) ?? [];
  const msqKeyLabel = formatOptionIndexList(selectedMsqIndices);

  return (
    <div className="mt-3 space-y-2">
      {isMsq ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Multiple select (MSQ) · Select all correct options
          </span>
          {msqKeyLabel ? (
            <span className="rounded-full bg-accent-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-accent">
              Key: {msqKeyLabel}
            </span>
          ) : (
            <span className="font-mono text-[11px] text-destructive">No options selected</span>
          )}
        </div>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((option, optionIndex) => {
          const selected = isMsq
            ? selectedMsqIndices.includes(optionIndex)
            : correctIndex === optionIndex;
          const letter = OPTION_LETTERS[optionIndex] ?? String(optionIndex + 1);
          return (
            <button
              key={optionIndex}
              type="button"
              role={isMsq ? "checkbox" : undefined}
              aria-checked={isMsq ? selected : undefined}
              onClick={() => {
                if (isMsq && onChangeCorrectIndices) {
                  onChangeCorrectIndices(
                    toggleAnswerIndex(selectedMsqIndices, optionIndex) ?? null,
                  );
                } else {
                  onChangeCorrectIndex(optionIndex);
                }
              }}
              aria-label={
                isMsq ? `Toggle option ${letter} as correct` : `Mark option ${letter} as correct`
              }
              aria-pressed={!isMsq ? selected : undefined}
              className={
                selected
                  ? "flex w-full min-w-0 items-center gap-2.5 rounded-lg border border-accent bg-accent-soft px-3 py-2 text-left transition-colors"
                  : "flex w-full min-w-0 items-center gap-2.5 rounded-lg border border-border bg-background px-3 py-2 text-left transition-colors hover:bg-secondary/60"
              }
            >
              <span
                className={
                  selected
                    ? `grid size-6 shrink-0 place-items-center ${isMsq ? "rounded-md" : "rounded-full"} bg-accent font-mono text-xs text-accent-foreground`
                    : `grid size-6 shrink-0 place-items-center ${isMsq ? "rounded-md" : "rounded-full"} border border-border font-mono text-xs text-muted-foreground`
                }
              >
                {isMsq && selected ? <Check className="size-3.5" aria-hidden="true" /> : letter}
              </span>
              <span className="min-w-0 flex-1 break-words text-sm">
                {option.trim() ? (
                  <FormattedOptionText option={option} />
                ) : (
                  <span className="italic text-muted-foreground">Empty option</span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

type SnippetDef = {
  label: string;
  title: string;
  wrap: (selected: string) => { text: string; cursorOffset: number };
};

const FORMAT_SNIPPETS: ReadonlyArray<SnippetDef> = [
  {
    label: "$…$",
    title: "Wrap selection in inline LaTeX ($...$)",
    wrap: (sel) =>
      sel ? { text: `$${sel}$`, cursorOffset: sel.length + 2 } : { text: "$$", cursorOffset: 1 },
  },
  {
    label: "$$…$$",
    title: "Wrap selection in display LaTeX block ($$...$$)",
    wrap: (sel) =>
      sel
        ? { text: `$$${sel}$$`, cursorOffset: sel.length + 4 }
        : { text: "$$$$", cursorOffset: 2 },
  },
  {
    label: "a/b",
    title: "Insert fraction \\frac{a}{b}",
    wrap: (sel) => ({
      text: `$\\frac{${sel || "a"}}{b}$`,
      cursorOffset: sel ? sel.length + 10 : 7,
    }),
  },
  {
    label: "x̄",
    title: "Insert Boolean overline \\overline{X}",
    wrap: (sel) => ({
      text: `$\\overline{${sel || "X"}}$`,
      cursorOffset: (sel || "X").length + 12,
    }),
  },
  {
    label: "xⁿ",
    title: "Insert superscript ^{}",
    wrap: (sel) => ({
      text: `${sel || "x"}^{}`,
      cursorOffset: (sel || "x").length + 2,
    }),
  },
  {
    label: "xₙ",
    title: "Insert subscript _{}",
    wrap: (sel) => ({
      text: `${sel || "x"}_{}`,
      cursorOffset: (sel || "x").length + 2,
    }),
  },
];

type QuestionTextEditorProps = {
  value: string;
  options: ReadonlyArray<string>;
  onChange: (next: string) => void;
  onAutoFormat?: (() => void) | undefined;
  canAutoFormat?: boolean | undefined;
  placeholder?: string | undefined;
};

/**
 * Editable question textarea paired with quick LaTeX/OCR formatting chips
 * and a live formatted preview beneath it.
 */
export function QuestionTextEditor({
  value,
  options,
  onChange,
  onAutoFormat,
  canAutoFormat = false,
  placeholder = "Enter question statement (supports $LaTeX$ math)…",
}: QuestionTextEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  function applySnippet(snippet: SnippetDef) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    const { text: inserted, cursorOffset } = snippet.wrap(selected);
    const nextValue = value.slice(0, start) + inserted + value.slice(end);
    onChange(nextValue);

    window.requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      target.focus();
      const pos = start + cursorOffset;
      target.setSelectionRange(pos, pos);
    });
  }

  return (
    <div className="mt-3 space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {FORMAT_SNIPPETS.map((snippet) => (
          <Button
            key={snippet.label}
            type="button"
            size="sm"
            variant="outline"
            title={snippet.title}
            className="h-7 px-2 font-mono text-[11px]"
            onClick={() => applySnippet(snippet)}
          >
            {snippet.label}
          </Button>
        ))}
        {onAutoFormat ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={!canAutoFormat}
            className="ml-auto h-7 px-2.5 font-mono text-[11px]"
            onClick={onAutoFormat}
          >
            <Sparkles className="size-3" aria-hidden="true" />
            Format OCR
          </Button>
        ) : null}
      </div>

      <Textarea
        ref={textareaRef}
        rows={3}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />

      <div className="rounded-lg border border-border bg-secondary/20 px-3.5 py-2.5">
        <p className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
          Formatted preview
        </p>
        {value.trim() ? (
          <FormattedQuestion text={value} options={options} showPageControls={false} compact />
        ) : (
          <span className="text-xs italic text-muted-foreground">
            Question preview will render here…
          </span>
        )}
      </div>
    </div>
  );
}
