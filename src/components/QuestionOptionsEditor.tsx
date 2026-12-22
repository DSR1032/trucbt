import { Check } from "lucide-react";
import { FormattedOptionText } from "@/components/FormattedQuestion";
import { Input } from "@/components/ui/input";
import { OPTION_LETTERS } from "@/lib/format";
import {
  formatOptionIndexList,
  normalizeOptionIndices,
  toggleAnswerIndex,
  type QuestionType,
} from "@/lib/scoring";

type QuestionOptionsEditorProps = {
  options: string[];
  correctIndex: number | null;
  correctIndices?: number[] | null;
  questionType: QuestionType;
  natAnswerMin: number | null;
  natAnswerMax: number | null;
  onChangeOptions: (next: string[]) => void;
  onChangeCorrectIndex: (index: number) => void;
  onChangeCorrectIndices?: (indices: number[] | null) => void;
  onChangeQuestionType: (type: QuestionType) => void;
  onChangeNatRange: (min: number | null, max: number | null) => void;
};

/** Editable MCQ/MSQ option rows or NAT range inputs with live LaTeX preview. */
export function QuestionOptionsEditor({
  options,
  correctIndex,
  correctIndices = null,
  questionType,
  natAnswerMin,
  natAnswerMax,
  onChangeOptions,
  onChangeCorrectIndex,
  onChangeCorrectIndices,
  onChangeQuestionType,
  onChangeNatRange,
}: QuestionOptionsEditorProps) {
  const isMsq = questionType === "msq";
  const selectedMsqIndices = normalizeOptionIndices(correctIndices) ?? [];
  const msqKeyLabel = formatOptionIndexList(selectedMsqIndices);

  return (
    <div className="mt-3 space-y-3">
      <div role="group" aria-label="Question type" className="flex flex-wrap gap-2">
        {(
          [
            ["mcq", "Multiple choice (MCQ)"],
            ["msq", "Multiple select (MSQ)"],
            ["nat", "Numerical answer (NAT)"],
          ] as const
        ).map(([type, label]) => (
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
          {isMsq ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-secondary/20 px-3 py-2 text-xs text-muted-foreground">
              <span>
                Select all correct options. Students must match the exact set; MSQ questions never
                receive negative marks.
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
          {options.map((option, optionIndex) => {
            const letter = OPTION_LETTERS[optionIndex] ?? String(optionIndex + 1);
            const selected = isMsq
              ? selectedMsqIndices.includes(optionIndex)
              : correctIndex === optionIndex;
            return (
              <div key={optionIndex} className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
                <button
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
                    isMsq
                      ? `Toggle option ${letter} as correct`
                      : `Mark option ${letter} as correct`
                  }
                  aria-pressed={!isMsq ? selected : undefined}
                  className={
                    selected
                      ? `grid size-7 shrink-0 place-items-center ${isMsq ? "rounded-md" : "rounded-full"} bg-accent font-mono text-xs text-accent-foreground`
                      : `grid size-7 shrink-0 place-items-center ${isMsq ? "rounded-md" : "rounded-full"} border border-border font-mono text-xs text-muted-foreground`
                  }
                >
                  {isMsq && selected ? <Check className="size-3.5" aria-hidden="true" /> : letter}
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
            );
          })}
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
