import type { ReactNode } from "react";
import { ChevronDown, ChevronUp, Folder, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";

type ExamFolderSectionProps = {
  folder: string;
  countLabel: string;
  subtitle?: string | null | undefined;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
};

/** Collapsible exam folder container shared by Dashboard and Library. */
export function ExamFolderSection({
  folder,
  countLabel,
  subtitle,
  open,
  onToggle,
  children,
}: ExamFolderSectionProps) {
  return (
    <section className="panel overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-secondary/40"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={
              open
                ? "grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"
                : "grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-secondary/50 text-muted-foreground"
            }
          >
            {open ? (
              <FolderOpen className="size-4" aria-hidden="true" />
            ) : (
              <Folder className="size-4" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-serif text-xl tracking-tight">{folder}</h2>
              <span className="rounded-full bg-secondary px-2.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                {countLabel}
              </span>
            </div>
            {subtitle ? (
              <p className="mt-0.5 font-mono text-xs text-muted-foreground">{subtitle}</p>
            ) : null}
          </div>
        </div>
        <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
          {open ? "Hide" : "Open"}
          {open ? (
            <ChevronUp className="size-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="size-4" aria-hidden="true" />
          )}
        </span>
      </button>

      {open ? (
        <div className="divide-y divide-border border-t border-border bg-background/50">
          {children}
        </div>
      ) : null}
    </section>
  );
}

type ExamFolderFilterBarProps = {
  folders: ReadonlyArray<{ folder: string; count: number }>;
  selectedFolder: string | null;
  onSelectFolder: (folder: string | null) => void;
};

/** Horizontal folder filter pills shown when papers span multiple exam categories. */
export function ExamFolderFilterBar({
  folders,
  selectedFolder,
  onSelectFolder,
}: ExamFolderFilterBarProps) {
  if (folders.length <= 1) return null;

  return (
    <div
      role="group"
      aria-label="Filter papers by exam folder"
      className="flex flex-wrap items-center gap-1.5"
    >
      <Button
        type="button"
        size="sm"
        variant={selectedFolder === null ? "secondary" : "outline"}
        onClick={() => onSelectFolder(null)}
      >
        All folders ({folders.length})
      </Button>
      {folders.map((entry) => (
        <Button
          key={entry.folder}
          type="button"
          size="sm"
          variant={selectedFolder === entry.folder ? "secondary" : "outline"}
          onClick={() => onSelectFolder(selectedFolder === entry.folder ? null : entry.folder)}
        >
          <Folder className="size-3.5" aria-hidden="true" />
          {entry.folder} ({entry.count})
        </Button>
      ))}
    </div>
  );
}
