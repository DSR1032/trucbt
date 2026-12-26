import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Calculator, Check, Clock, ListChecks, Sigma } from "lucide-react";
import { MathText } from "@/components/MathText";
import { cn } from "@/lib/utils";

type FeatureId = "modes" | "types" | "tools";

const FEATURES: Array<{
  id: FeatureId;
  step: string;
  title: string;
  body: string;
}> = [
  {
    id: "modes",
    step: "01",
    title: "Timed & Practice modes",
    body: "Sit a strict countdown or check answers as you go—built around real exam pacing.",
  },
  {
    id: "types",
    step: "02",
    title: "MCQ · MSQ · NAT marking",
    body: "Single-choice, multiple-select, and numerical answers with negative marking rules.",
  },
  {
    id: "tools",
    step: "03",
    title: "Built-in exam tools",
    body: "KaTeX formulas, a scientific calculator, mark-for-review flags, and a mobile palette.",
  },
];

const CALC_PRESETS = [
  { expr: "sin(30°)", result: "0.5" },
  { expr: "ln(e²)", result: "2" },
  { expr: "√144 + 8", result: "20" },
];

function updatePointerVars(event: PointerEvent<HTMLElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty("--px", `${event.clientX - rect.left}px`);
  event.currentTarget.style.setProperty("--py", `${event.clientY - rect.top}px`);
}

function SlidingSegment<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
}) {
  const activeIndex = Math.max(
    0,
    options.findIndex((item) => item.value === value),
  );
  const count = options.length;

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="relative inline-grid rounded-lg border border-border bg-secondary/50 p-1"
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="desk-sliding-indicator pointer-events-none absolute top-1 bottom-1 left-1 rounded-md border border-border/80 bg-card shadow-xs transition-transform duration-200"
        style={{
          width: `calc((100% - 0.5rem) / ${count})`,
          transform: `translateX(${activeIndex * 100}%)`,
          transitionTimingFunction: "var(--desk-move-ease)",
        }}
      />
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(opt.value)}
            className={cn(
              "desk-press relative z-10 min-h-8 whitespace-nowrap rounded-md px-3 font-mono text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

/** Interactive student feature strip inspired by quiet documentation & UI specimens. */
export function LandingFeatureStrip() {
  const [activeId, setActiveId] = useState<FeatureId>("modes");
  const [direction, setDirection] = useState<1 | -1>(1);
  const [examMode, setExamMode] = useState<"timed" | "practice">("timed");
  const [qType, setQType] = useState<"mcq" | "msq" | "nat">("mcq");
  const [msqSelected, setMsqSelected] = useState<number[]>([0, 2]);
  const [natInput, setNatInput] = useState("2.5");
  const [calcIndex, setCalcIndex] = useState(0);

  const specimenRef = useRef<HTMLDivElement | null>(null);
  const [specimenHeight, setSpecimenHeight] = useState<number | null>(null);

  useEffect(() => {
    const el = specimenRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const updateHeight = () => {
      // Measure border-box height so vertical padding is never clipped by overflow-hidden.
      setSpecimenHeight(Math.ceil(el.getBoundingClientRect().height));
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const activeIndex = FEATURES.findIndex((f) => f.id === activeId);
  const activeCalc = CALC_PRESETS[calcIndex] ?? CALC_PRESETS[0]!;
  const natNumeric = Number(natInput.trim());
  const natValid = natInput.trim().length > 0 && Number.isFinite(natNumeric);
  const natInRange = natValid && natNumeric >= 2.4 && natNumeric <= 2.6;

  function selectFeature(id: FeatureId) {
    const nextIdx = FEATURES.findIndex((f) => f.id === id);
    if (nextIdx === activeIndex || nextIdx === -1) return;
    setDirection(nextIdx > activeIndex ? 1 : -1);
    setActiveId(id);
  }

  function toggleMsq(index: number) {
    setMsqSelected((prev) =>
      prev.includes(index) ? prev.filter((item) => item !== index) : [...prev, index].sort(),
    );
  }

  return (
    <section
      aria-label="Exam features for students"
      className="desk-enter desk-enter-delay-4 mt-16 border-t border-border pt-10 sm:mt-20 sm:pt-12"
    >
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
        <p className="label-eyebrow">Built for exam conditions</p>
        <p className="font-mono text-[11px] text-muted-foreground">Select a card to inspect</p>
      </div>

      <div
        role="tablist"
        aria-label="TruCBT feature preview"
        className="desk-specimen-tabs grid gap-4 md:grid-cols-3"
      >
        {FEATURES.map((item) => {
          const isSelected = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => selectFeature(item.id)}
              onPointerMove={updatePointerVars}
              className={cn(
                "desk-specimen-tab desk-pointer-card desk-press relative overflow-hidden rounded-xl border p-5 text-left transition-[border-color,background-color,opacity,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                isSelected
                  ? "border-accent/55 bg-card"
                  : "border-border bg-card/65 hover:border-foreground/25 hover:bg-card",
              )}
            >
              <span
                aria-hidden="true"
                className="desk-sliding-indicator pointer-events-none absolute top-0 right-0 left-0 h-[2px] origin-left bg-accent transition-transform duration-250"
                style={{
                  transform: `scaleX(${isSelected ? 1 : 0})`,
                  transitionTimingFunction: "var(--desk-move-ease)",
                }}
              />
              <span
                className={cn(
                  "font-mono text-xs transition-colors duration-150",
                  isSelected ? "text-accent" : "text-muted-foreground",
                )}
              >
                {item.step}
              </span>
              <h2 className="mt-2.5 text-base font-semibold tracking-tight text-foreground">
                {item.title}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{item.body}</p>
            </button>
          );
        })}
      </div>

      <div className="panel desk-paper-shadow mt-4 overflow-hidden">
        <div
          className="desk-height-tween"
          style={specimenHeight !== null ? { height: `${specimenHeight}px` } : undefined}
        >
          <div ref={specimenRef} className="p-5 sm:p-6">
            <div
              key={activeId}
              className={direction > 0 ? "desk-question-forward" : "desk-question-backward"}
            >
              {activeId === "modes" ? (
                <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="shrink-0 space-y-2">
                    <div className="flex items-center gap-2 text-accent">
                      <Clock className="size-4" aria-hidden="true" />
                      <span className="label-eyebrow text-accent">Mode comparison</span>
                    </div>
                    <SlidingSegment
                      ariaLabel="Select exam mode"
                      value={examMode}
                      onChange={setExamMode}
                      options={[
                        { value: "timed", label: "Timed exam" },
                        { value: "practice", label: "Practice mode" },
                      ]}
                    />
                  </div>
                  <div
                    key={examMode}
                    className="desk-score-in grid flex-1 gap-3 sm:grid-cols-3 lg:max-w-xl"
                  >
                    <div className="rounded-lg border border-border bg-background/70 px-3.5 py-2.5">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        Clock
                      </p>
                      <p className="mt-1 text-sm font-medium text-foreground">
                        {examMode === "timed" ? "Strict countdown" : "Untimed pacing"}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-background/70 px-3.5 py-2.5">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        Penalty
                      </p>
                      <p className="mt-1 whitespace-nowrap text-sm font-medium text-foreground">
                        {examMode === "timed" ? "−⅓ wrong MCQ" : "Zero penalty"}
                      </p>
                    </div>
                    <div className="rounded-lg border border-border bg-background/70 px-3.5 py-2.5">
                      <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        Answers
                      </p>
                      <p className="mt-1 text-sm font-medium text-foreground">
                        {examMode === "timed" ? "After submit" : "Instant feedback"}
                      </p>
                    </div>
                  </div>
                </div>
              ) : null}

              {activeId === "types" ? (
                <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-accent">
                      <ListChecks className="size-4" aria-hidden="true" />
                      <span className="label-eyebrow text-accent">Question format</span>
                    </div>
                    <SlidingSegment
                      ariaLabel="Select question type"
                      value={qType}
                      onChange={setQType}
                      options={[
                        { value: "mcq", label: "MCQ" },
                        { value: "msq", label: "MSQ" },
                        { value: "nat", label: "NAT" },
                      ]}
                    />
                  </div>
                  <div key={qType} className="desk-score-in flex-1 lg:max-w-lg">
                    {qType === "mcq" ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/70 px-4 py-3">
                        <p className="text-sm text-foreground">
                          Single correct choice · graded <span className="font-mono">+1 / −⅓</span>
                        </p>
                        <div className="flex items-center gap-1.5 font-mono text-xs">
                          <span className="rounded-md border border-accent bg-accent px-2.5 py-1 text-accent-foreground">
                            A
                          </span>
                          <span className="rounded-md border border-border bg-card px-2.5 py-1 text-muted-foreground">
                            B
                          </span>
                          <span className="rounded-md border border-border bg-card px-2.5 py-1 text-muted-foreground">
                            C
                          </span>
                        </div>
                      </div>
                    ) : null}

                    {qType === "msq" ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/70 px-4 py-3">
                        <p className="text-sm text-foreground">
                          Multiple select · <span className="font-mono">0</span> negative marking
                        </p>
                        <div
                          className="flex items-center gap-1.5"
                          role="group"
                          aria-label="Sample MSQ checkboxes"
                        >
                          {["A", "B", "C"].map((letter, idx) => {
                            const checked = msqSelected.includes(idx);
                            return (
                              <button
                                key={letter}
                                type="button"
                                aria-pressed={checked}
                                onClick={() => toggleMsq(idx)}
                                className={cn(
                                  "desk-press inline-flex min-h-8 items-center gap-1 rounded-md border px-2.5 font-mono text-xs",
                                  checked
                                    ? "border-accent bg-accent-soft text-foreground"
                                    : "border-border bg-card text-muted-foreground hover:text-foreground",
                                )}
                              >
                                {checked ? (
                                  <Check className="size-3 text-accent" aria-hidden="true" />
                                ) : null}
                                {letter}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}

                    {qType === "nat" ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/70 px-4 py-3">
                        <label htmlFor="nat-specimen-input" className="text-sm text-foreground">
                          Range check (<span className="font-mono">2.4–2.6</span>) ·{" "}
                          <span className="font-mono">0</span> penalty
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            id="nat-specimen-input"
                            type="text"
                            inputMode="decimal"
                            value={natInput}
                            onChange={(e) => setNatInput(e.target.value)}
                            className="h-8 w-20 rounded-md border border-input bg-card px-2 font-mono text-xs tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                          <span
                            className={cn(
                              "font-mono text-[11px]",
                              natInRange ? "text-accent" : "text-muted-foreground",
                            )}
                          >
                            {!natValid ? "Enter number" : natInRange ? "In range" : "Outside"}
                          </span>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {activeId === "tools" ? (
                <div className="grid gap-4 md:grid-cols-3">
                  <div className="rounded-lg border border-border bg-background/70 px-4 py-3">
                    <div className="flex items-center gap-1.5 text-accent">
                      <Sigma className="size-3.5" aria-hidden="true" />
                      <span className="font-mono text-[10px] uppercase tracking-wider">
                        KaTeX rendering
                      </span>
                    </div>
                    <div className="mt-2 overflow-x-auto text-sm text-foreground">
                      <MathText text="$\mathcal{L}\{f(t)\} = \int_0^\infty e^{-st}f(t)\,dt$" />
                    </div>
                  </div>

                  <div className="rounded-lg border border-border bg-background/70 px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-accent">
                        <Calculator className="size-3.5" aria-hidden="true" />
                        <span className="font-mono text-[10px] uppercase tracking-wider">
                          Calculator
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setCalcIndex((prev) => (prev + 1) % CALC_PRESETS.length)}
                        className="desk-press font-mono text-[10px] text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground"
                      >
                        Next
                      </button>
                    </div>
                    <p
                      key={activeCalc.expr}
                      className="desk-score-in mt-2 font-mono text-sm tabular-nums text-foreground"
                    >
                      {activeCalc.expr} <span className="text-muted-foreground">=</span>{" "}
                      <span className="font-semibold text-accent">{activeCalc.result}</span>
                    </p>
                  </div>

                  <div className="rounded-lg border border-border bg-background/70 px-4 py-3">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-accent">
                      Palette statuses
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-3 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2.5 rounded-sm bg-primary" aria-hidden="true" />
                        Current
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2.5 rounded-sm bg-accent" aria-hidden="true" />
                        Answered
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2.5 rounded-sm bg-warning" aria-hidden="true" />
                        Marked
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
