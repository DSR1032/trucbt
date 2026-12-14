import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

type PageViewerProps = {
  paperId?: string | undefined;
  localPages?: Record<number, string> | undefined;
  initialPage: number | null;
  onClose: () => void;
};

/**
 * Slide-over showing the original paper's page images from Supabase `paper_pages`
 * or an in-memory `localPages` map (for Quick Test and Upload preview).
 */
export function PageViewer({ paperId, localPages, initialPage, onClose }: PageViewerProps) {
  const isLocal = localPages !== undefined;

  const { data: remotePageNumbers = [] } = useQuery({
    queryKey: ["paper-page-list", paperId],
    enabled: Boolean(paperId && !isLocal),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("paper_pages")
        .select("page")
        .eq("paper_id", paperId as string)
        .order("page");
      if (error) throw error;
      return (data ?? []).map((r) => r.page);
    },
  });

  const localPageNumbers = useMemo(
    () =>
      localPages
        ? Object.keys(localPages)
            .map((k) => Number.parseInt(k, 10))
            .filter(Number.isFinite)
            .sort((a, b) => a - b)
        : [],
    [localPages],
  );

  const pageNumbers = isLocal ? localPageNumbers : remotePageNumbers;
  const [page, setPage] = useState<number | null>(initialPage);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    if (page === null && pageNumbers.length > 0) setPage(pageNumbers[0] ?? null);
  }, [page, pageNumbers]);

  const { data: remoteImage, isLoading: remoteLoading } = useQuery({
    queryKey: ["paper-page", paperId, page],
    enabled: Boolean(paperId && !isLocal && page !== null),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("paper_pages")
        .select("image")
        .eq("paper_id", paperId as string)
        .eq("page", page as number)
        .maybeSingle();
      if (error) throw error;
      return data?.image ?? null;
    },
  });

  const isLoading = isLocal ? false : remoteLoading;
  const image = isLocal
    ? page !== null && localPages
      ? (localPages[page] ?? null)
      : null
    : remoteImage;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const idx = page === null ? -1 : pageNumbers.indexOf(page);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-foreground/40" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-3xl flex-col bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Original paper"
      >
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          <span className="font-mono text-xs text-muted-foreground">
            Original paper · page {page ?? "–"}
          </span>
          <div className="ml-auto flex items-center gap-1">
            <Button
              size="sm"
              variant="outline"
              disabled={idx <= 0}
              onClick={() => setPage(pageNumbers[idx - 1] ?? page)}
            >
              ‹ Prev
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={idx < 0 || idx >= pageNumbers.length - 1}
              onClick={() => setPage(pageNumbers[idx + 1] ?? page)}
            >
              Next ›
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
            >
              −
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
            >
              +
            </Button>
            <Button size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
        <div className="flex-1 overflow-auto p-3">
          {pageNumbers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No original pages are attached to this paper yet.
            </p>
          ) : isLoading ? (
            <p className="text-sm text-muted-foreground">Loading page…</p>
          ) : image ? (
            <img
              src={image}
              alt={`Original paper page ${page}`}
              style={{ width: `${zoom * 100}%` }}
              className="max-w-none"
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              Page {page} is not in the attached file.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
