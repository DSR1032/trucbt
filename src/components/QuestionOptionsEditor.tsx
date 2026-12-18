import { FormattedOptionText } from "@/components/FormattedQuestion";
import { Input } from "@/components/ui/input";
import { OPTION_LETTERS } from "@/lib/format";
import type { QuestionType } from "@/lib/scoring";

type QuestionOptionsEditorProps = {
  options: string[];
  correctIndex: number | null;
  questionType: QuestionType;
  natAnswerMin: number | null;
  natAnswerMax: number | null;
  onChangeOptions: (next: string[]) => void;
  onChangeCorrectIndex: (index: number) => void;
  onChangeQuestionType: (type: QuestionType) => void;
  onChangeNatRange: (min: number | null, max: number | null) => void;
};

/** Editable multiple-choice option rows with answer-key selection and live LaTeX preview. */
export function QuestionOptionsEditor({
  options,
  correctIndex,
  questionType,
  natAnswerMin,
  natAnswerMax,
  onChangeOptions,
  onChangeCorrectIndex,
  onChangeQuestionType,
  onChangeNatRange,
}: QuestionOptionsEditorProps) {
  return (
    <div className="mt-3 space-y-3">
      <div role="group" aria-label="Question type" className="flex flex-wrap gap-2">
        {([
          ["mcq", "Multiple choice"],
          ["nat", "Numerical answer (NAT)"],
        ] as const).map(([type, label]) => (
          <button
            key={type}
            type="button"
            aria-pressed={questionType === type}
            onClick={() => onChangeQuestionType(type)}
            className={
              questionType === type
                ? "rounded-md border border-accent bg-accent-soft px-3 py-2 text-sm font-medium text-accent"
                : "rounded-md border border-border bg-background px-3 py-2 text-sm text-muted-foreground hover:bg-secondary"
            }
          >
            {label}
          </button>
        ))}
      </div>

      {questionType === "nat" ? (
        <div className="space-y-2 rounded-lg border border-border bg-secondary/20 p-3">
          <p className="text-xs text-muted-foreground">
            Enter an inclusive accepted range. For one exact answer, enter the same number twice.
            NAT questions never receive negative marks.
          </p>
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
        </div>
      ) : (
        <>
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
        </>
      )}
    </div>
  );
}
