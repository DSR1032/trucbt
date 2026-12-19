import { Input } from "@/components/ui/input";
import { formatNatRange, isValidNatAnswerString, type ExamAnswer } from "@/lib/scoring";

type NatAnswerInputProps = {
  value: string;
  onChange: (next: string) => void;
  onBlur?: () => void;
  id?: string;
};

/** Numerical answer input box for NAT questions during Timed Exam and Practice runs. */
export function NatAnswerInput({ value, onChange, onBlur, id }: NatAnswerInputProps) {
  const trimmed = value.trim();
  const invalid = trimmed.length > 0 && !isValidNatAnswerString(trimmed);

  return (
    <div className="space-y-2 rounded-lg border border-border bg-secondary/20 p-4">
      <label
        htmlFor={id}
        className="block font-mono text-xs uppercase tracking-wider text-muted-foreground"
      >
        Numerical answer (NAT)
      </label>
      <Input
        id={id}
        type="text"
        inputMode="decimal"
        value={value}
        placeholder="Enter numerical value (e.g. 1.25 or -0.5)"
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        aria-invalid={invalid}
        className="max-w-xs font-mono"
      />
      {invalid ? (
        <p className="text-xs text-destructive">
          Enter a valid decimal or scientific number (no units or spaces).
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Enter digits only (minus sign and decimal allowed). No negative marks apply to NAT
          questions.
        </p>
      )}
    </div>
  );
}

type NatResultComparisonProps = {
  givenAnswer: ExamAnswer | null;
  natAnswerMin: number | null;
  natAnswerMax: number | null;
  emptyKeyLabel?: string;
};

/** Side-by-side response and accepted numerical range summary for graded NAT review screens. */
export function NatResultComparison({
  givenAnswer,
  natAnswerMin,
  natAnswerMax,
  emptyKeyLabel = "No answer key set",
}: NatResultComparisonProps) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-lg border border-border bg-background px-3.5 py-2.5 text-sm">
        <p className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
          Your answer
        </p>
        <p className="mt-1 font-mono font-medium">
          {givenAnswer !== null && String(givenAnswer).trim() !== ""
            ? String(givenAnswer)
            : "Not answered"}
        </p>
      </div>
      <div className="rounded-lg border border-accent/40 bg-accent-soft/50 px-3.5 py-2.5 text-sm">
        <p className="font-mono text-[11px] uppercase tracking-wider text-accent">
          Accepted answer
        </p>
        <p className="mt-1 font-mono font-medium text-foreground">
          {formatNatRange(natAnswerMin, natAnswerMax) ?? emptyKeyLabel}
        </p>
      </div>
    </div>
  );
}
