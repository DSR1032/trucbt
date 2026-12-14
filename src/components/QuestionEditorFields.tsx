import { useRef } from "react";
import { Sparkles } from "lucide-react";
import { FormattedOptionText, FormattedQuestion } from "@/components/FormattedQuestion";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { OPTION_LETTERS } from "@/lib/format";

type FormattedOptionsPickerProps = {
  options: ReadonlyArray<string>;
  correctIndex: number | null;
  onChangeCorrectIndex: (index: number) => void;
};

/**
 * Clickable A/B/C/D option cards with clean formatted math/placeholder rendering
 * for both Admin Review and Upload Preview.
 */
export function FormattedOptionsPicker({
  options,
  correctIndex,
  onChangeCorrectIndex,
}: FormattedOptionsPickerProps) {
  if (options.length === 0) {
    return (
      <p className="mt-3 text-xs italic text-muted-foreground">
        No options listed — click Edit text to add choices if needed.
      </p>
    );
  }

  return (
    <div className="mt-3 grid gap-2 sm:grid-cols-2">
      {options.map((option, optionIndex) => {
        const selected = correctIndex === optionIndex;
        const letter = OPTION_LETTERS[optionIndex] ?? String(optionIndex + 1);
        return (
          <button
            key={optionIndex}
            type="button"
            onClick={() => onChangeCorrectIndex(optionIndex)}
            aria-label={`Mark option ${letter} as correct`}
            aria-pressed={selected}
            className={
              selected
                ? "flex w-full min-w-0 items-center gap-2.5 rounded-lg border border-accent bg-accent-soft px-3 py-2 text-left transition-colors"
                : "flex w-full min-w-0 items-center gap-2.5 rounded-lg border border-border bg-background px-3 py-2 text-left transition-colors hover:bg-secondary/60"
            }
          >
            <span
              className={
                selected
                  ? "grid size-6 shrink-0 place-items-center rounded-full bg-accent font-mono text-xs text-accent-foreground"
                  : "grid size-6 shrink-0 place-items-center rounded-full border border-border font-mono text-xs text-muted-foreground"
              }
            >
              {letter}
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
