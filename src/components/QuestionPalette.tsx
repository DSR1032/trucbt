import { useState } from "react";
import { LayoutGrid } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { isAnsweredValue, type ExamAnswer } from "@/lib/scoring";

export type PaletteQuestionItem = {
  id: string;
};

export type QuestionPaletteProps = {
  questions: ReadonlyArray<PaletteQuestionItem>;
  current: number;
  answers: Record<string, ExamAnswer>;
  marked: Record<string, boolean>;
  answeredCount: number;
  markedCount: number;
  unvisitedCount: number;
  onSelectQuestion: (index: number) => void;
  onSubmitClick: () => void;
  submitLabel: string;
  submitDisabled?: boolean;
};

type PaletteGridProps = Pick<
  QuestionPaletteProps,
  "questions" | "current" | "answers" | "marked"
> & {
  touchFriendly?: boolean;
  onSelect: (index: number) => void;
};

function PaletteGrid({
  questions,
  current,
  answers,
  marked,
  touchFriendly = false,
  onSelect,
}: PaletteGridProps) {
  return (
    <div className="grid grid-cols-5 gap-2">
      {questions.map((q, index) => {
        const isCurrent = index === current;
        const isAnswered = isAnsweredValue(answers[q.id]);
        const isMarked = Boolean(marked[q.id]);
        const toneClass = isCurrent
          ? "bg-primary text-primary-foreground"
          : isMarked
            ? "bg-warning text-warning-foreground"
            : isAnswered
              ? "bg-accent text-accent-foreground"
              : "border border-border text-muted-foreground hover:bg-secondary/60";
        const statusParts = [
          `Question ${index + 1}`,
          isCurrent ? "current" : null,
          isAnswered ? "answered" : null,
          isMarked ? "marked for review" : null,
        ].filter(Boolean);

        return (
          <button
            key={q.id}
            type="button"
            onClick={() => onSelect(index)}
            aria-current={isCurrent ? "step" : undefined}
            aria-label={statusParts.join(", ")}
            className={cn(
              "relative grid aspect-square w-full place-items-center rounded-md font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
              touchFriendly ? "min-h-11 min-w-10 text-sm sm:text-xs" : "",
              toneClass,
            )}
          >
            {index + 1}
            {isMarked && isAnswered && !isCurrent ? (
              <span
                className="absolute right-1 top-1 size-1.5 rounded-full bg-accent"
                aria-hidden="true"
              />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function PaletteLegend({
  answeredCount,
  markedCount,
  unvisitedCount,
  className,
}: {
  answeredCount: number;
  markedCount: number;
  unvisitedCount: number;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5 text-[11px] text-muted-foreground", className)}>
      <div className="flex items-center gap-2">
        <span className="size-3 shrink-0 rounded-sm bg-primary" aria-hidden="true" />
        <span>Current</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="size-3 shrink-0 rounded-sm bg-accent" aria-hidden="true" />
        <span>Answered ({answeredCount})</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="size-3 shrink-0 rounded-sm bg-warning" aria-hidden="true" />
        <span>Marked for review ({markedCount})</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="size-3 shrink-0 rounded-sm border border-border" aria-hidden="true" />
        <span>Unvisited ({unvisitedCount})</span>
      </div>
    </div>
  );
}

/** Shared exam question palette: sticky aside on desktop (`lg+`), slide-over drawer on mobile/tablet. */
export function QuestionPalette({
  questions,
  current,
  answers,
  marked,
  answeredCount,
  markedCount,
  unvisitedCount,
  onSelectQuestion,
  onSubmitClick,
  submitLabel,
  submitDisabled = false,
}: QuestionPaletteProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      <aside className="panel hidden h-fit min-w-0 p-4 lg:sticky lg:top-20 lg:block">
        <div className="flex items-center justify-between">
          <span className="label-eyebrow">Palette</span>
          <span className="font-mono text-xs tabular-nums">
            {answeredCount}/{questions.length}
          </span>
        </div>

        <div className="mt-3">
          <PaletteGrid
            questions={questions}
            current={current}
            answers={answers}
            marked={marked}
            onSelect={onSelectQuestion}
          />
        </div>

        <PaletteLegend
          answeredCount={answeredCount}
          markedCount={markedCount}
          unvisitedCount={unvisitedCount}
          className="mt-4 border-t border-border pt-4"
        />

        <Button
          type="button"
          variant="destructive"
          className="mt-5 w-full"
          disabled={submitDisabled}
          onClick={onSubmitClick}
        >
          {submitLabel}
        </Button>
      </aside>

      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        aria-expanded={mobileOpen}
        aria-label={`Open question palette (${answeredCount} of ${questions.length} answered)`}
        className="fixed right-4 bottom-4 z-30 inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-background/95 px-4 py-2 text-sm font-medium text-foreground shadow-lg backdrop-blur transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 lg:hidden"
      >
        <LayoutGrid className="size-4 text-accent" aria-hidden="true" />
        <span>Palette</span>
        <span className="rounded-full bg-secondary px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-foreground">
          {answeredCount}/{questions.length}
        </span>
      </button>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent
          side="right"
          className="flex w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-0 p-0 sm:max-w-sm [&>button]:top-3 [&>button]:right-3 [&>button]:inline-flex [&>button]:size-11 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-md"
        >
          <SheetHeader className="border-b border-border px-5 py-4 pr-14 text-left">
            <SheetTitle className="font-serif text-xl tracking-tight">Question Palette</SheetTitle>
            <SheetDescription className="font-mono text-xs tabular-nums">
              {answeredCount}/{questions.length} answered · Q{current + 1} active
            </SheetDescription>
          </SheetHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <PaletteGrid
              questions={questions}
              current={current}
              answers={answers}
              marked={marked}
              touchFriendly
              onSelect={(index) => {
                onSelectQuestion(index);
                setMobileOpen(false);
              }}
            />

            <PaletteLegend
              answeredCount={answeredCount}
              markedCount={markedCount}
              unvisitedCount={unvisitedCount}
              className="mt-5 border-t border-border pt-4 text-xs"
            />
          </div>

          <div className="border-t border-border bg-background px-5 py-4">
            <Button
              type="button"
              variant="destructive"
              className="min-h-11 w-full"
              disabled={submitDisabled}
              onClick={() => {
                setMobileOpen(false);
                onSubmitClick();
              }}
            >
              {submitLabel}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
