import { Label } from "@/components/ui/label";
import {
  NEGATIVE_MARKING_OPTIONS,
  normalizeNegativeMarking,
  type NegativeMarkingMode,
} from "@/lib/scoring";

type NegativeMarkingSelectProps = {
  id: string;
  value: NegativeMarkingMode;
  onChange: (next: NegativeMarkingMode) => void;
};

/** Shared selector for paper negative-marking policy. */
export function NegativeMarkingSelect({ id, value, onChange }: NegativeMarkingSelectProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        Negative marking
      </Label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(normalizeNegativeMarking(e.target.value))}
        className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        {NEGATIVE_MARKING_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}
