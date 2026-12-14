import { FormattedOptionText } from "@/components/FormattedQuestion";
import { Input } from "@/components/ui/input";
import { OPTION_LETTERS } from "@/lib/format";

type QuestionOptionsEditorProps = {
  options: string[];
  correctIndex: number | null;
  onChangeOptions: (next: string[]) => void;
  onChangeCorrectIndex: (index: number) => void;
};

/** Editable multiple-choice option rows with answer-key selection and live LaTeX preview. */
export function QuestionOptionsEditor({
  options,
  correctIndex,
  onChangeOptions,
  onChangeCorrectIndex,
}: QuestionOptionsEditorProps) {
  return (
    <div className="mt-3 space-y-2">
      {options.map((option, optionIndex) => (
        <div key={optionIndex} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <button
            type="button"
            onClick={() => onChangeCorrectIndex(optionIndex)}
            aria-label={`Mark option ${OPTION_LETTERS[optionIndex] ?? optionIndex + 1} as correct`}
            aria-pressed={correctIndex === optionIndex}
            className={
              correctIndex === optionIndex
                ? "grid size-7 shrink-0 place-items-center rounded-full bg-accent font-mono text-xs text-accent-foreground"
                : "grid size-7 shrink-0 place-items-center rounded-full border border-border font-mono text-xs text-muted-foreground"
            }
          >
            {OPTION_LETTERS[optionIndex]}
          </button>
          <Input
            className="min-w-0 flex-1"
            value={option}
            onChange={(e) =>
              onChangeOptions(options.map((o, i) => (i === optionIndex ? e.target.value : o)))
            }
          />
          {option.trim() ? (
            <span className="w-full break-words pl-9 text-sm text-muted-foreground sm:w-auto sm:max-w-[42%] sm:shrink-0 sm:pl-0 sm:text-foreground">
              <FormattedOptionText option={option} />
            </span>
          ) : null}
        </div>
      ))}
      <button
        type="button"
        className="font-mono text-[11px] text-accent hover:underline"
        onClick={() => onChangeOptions([...options, ""])}
      >
        + add option
      </button>
    </div>
  );
}
