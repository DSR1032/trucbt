import { useState } from "react";
import { Delete, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { evaluateMathExpression, type AngleUnit } from "@/lib/math-eval";

function formatCalcResult(value: number): string {
  if (value === 0) return "0";
  const abs = Math.abs(value);
  if (abs >= 1e12 || abs < 1e-8) return value.toExponential(6);
  return String(Number(value.toPrecision(12)));
}

type KeyDef = {
  label: string;
  insert?: string;
  action?: "clear" | "backspace" | "eval" | "square" | "reciprocal";
  tone?: "accent" | "primary" | "muted";
};

const KEYPAD_ROWS: KeyDef[][] = [
  [
    { label: "sin", insert: "sin(" },
    { label: "cos", insert: "cos(" },
    { label: "tan", insert: "tan(" },
    { label: "ln", insert: "ln(" },
    { label: "log", insert: "log(" },
  ],
  [
    { label: "asin", insert: "asin(" },
    { label: "acos", insert: "acos(" },
    { label: "atan", insert: "atan(" },
    { label: "√", insert: "sqrt(" },
    { label: "xʸ", insert: "^" },
  ],
  [
    { label: "(", insert: "(" },
    { label: ")", insert: ")" },
    { label: "π", insert: "π" },
    { label: "e", insert: "e" },
    { label: "x²", action: "square" },
  ],
  [
    { label: "7", insert: "7" },
    { label: "8", insert: "8" },
    { label: "9", insert: "9" },
    { label: "⌫", action: "backspace", tone: "muted" },
    { label: "AC", action: "clear", tone: "muted" },
  ],
  [
    { label: "4", insert: "4" },
    { label: "5", insert: "5" },
    { label: "6", insert: "6" },
    { label: "×", insert: "×", tone: "muted" },
    { label: "÷", insert: "÷", tone: "muted" },
  ],
  [
    { label: "1", insert: "1" },
    { label: "2", insert: "2" },
    { label: "3", insert: "3" },
    { label: "+", insert: "+", tone: "muted" },
    { label: "−", insert: "−", tone: "muted" },
  ],
  [
    { label: "0", insert: "0" },
    { label: ".", insert: "." },
    { label: "ANS", insert: "ANS", tone: "accent" },
    { label: "1/x", action: "reciprocal", tone: "muted" },
    { label: "=", action: "eval", tone: "primary" },
  ],
];

/** Floating scientific calculator for engineering/CBT exams. */
export function ScientificCalculator({ onClose }: { onClose: () => void }) {
  const [expression, setExpression] = useState("");
  const [ans, setAns] = useState(0);
  const [display, setDisplay] = useState("0");
  const [error, setError] = useState<string | null>(null);
  const [angleUnit, setAngleUnit] = useState<AngleUnit>("DEG");

  function handleEvaluate(exprToEval = expression) {
    const trimmed = exprToEval.trim();
    if (!trimmed) return;
    try {
      const value = evaluateMathExpression(trimmed, angleUnit, ans);
      const formatted = formatCalcResult(value);
      setAns(value);
      setDisplay(formatted);
      setExpression(formatted);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid expression");
    }
  }

  function handleKeyPress(key: KeyDef) {
    setError(null);
    if (key.action === "clear") {
      setExpression("");
      setDisplay("0");
      return;
    }
    if (key.action === "backspace") {
      setExpression((prev) => prev.slice(0, -1));
      return;
    }
    if (key.action === "eval") {
      handleEvaluate();
      return;
    }
    if (key.action === "square") {
      const next = expression ? `(${expression})^2` : "ANS^2";
      setExpression(next);
      handleEvaluate(next);
      return;
    }
    if (key.action === "reciprocal") {
      const next = expression ? `1/(${expression})` : "1/ANS";
      setExpression(next);
      handleEvaluate(next);
      return;
    }
    if (key.insert) {
      setExpression((prev) => `${prev}${key.insert}`);
    }
  }

  return (
    <div
      role="dialog"
      aria-label="Scientific calculator"
      className="fixed right-3 top-16 z-40 w-[min(340px,calc(100vw-1.5rem))] rounded-xl border border-border bg-card p-3.5 shadow-xl sm:right-5"
    >
      <div className="flex items-center justify-between gap-2 pb-2.5">
        <span className="label-eyebrow">Scientific calculator</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setAngleUnit((u) => (u === "DEG" ? "RAD" : "DEG"))}
            className="rounded border border-border bg-secondary px-2 py-0.5 font-mono text-[11px] font-medium text-foreground hover:bg-secondary/80"
            aria-label={`Angle mode ${angleUnit}, click to switch`}
          >
            {angleUnit}
          </button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={onClose}
            aria-label="Close calculator"
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-background p-2.5">
        <Input
          value={expression}
          placeholder="0"
          aria-label="Calculator expression"
          onChange={(e) => {
            setExpression(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleEvaluate();
            } else if (e.key === "Escape") {
              onClose();
            }
          }}
          className="h-8 border-0 bg-transparent px-1 text-right font-mono text-sm shadow-none focus-visible:ring-0"
        />
        <div className="mt-1 flex items-center justify-between px-1 font-mono text-xs">
          <span className="text-muted-foreground">ANS = {formatCalcResult(ans)}</span>
          <span
            className={error ? "text-destructive" : "font-semibold text-foreground tabular-nums"}
          >
            {error ?? display}
          </span>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-5 gap-1.5">
        {KEYPAD_ROWS.flat().map((key) => {
          const variant =
            key.tone === "primary"
              ? "default"
              : key.tone === "accent"
                ? "secondary"
                : key.tone === "muted"
                  ? "outline"
                  : "ghost";
          return (
            <Button
              key={key.label}
              type="button"
              size="sm"
              variant={variant}
              onClick={() => handleKeyPress(key)}
              aria-label={key.label === "⌫" ? "Backspace" : key.label}
              className="h-8 px-1 font-mono text-xs"
            >
              {key.label === "⌫" ? <Delete className="size-3.5" /> : key.label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
