import { useQuery } from "@tanstack/react-query";
import { Maximize2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

type InlinePagePreviewProps = {
  page: number;
  paperId?: string | undefined;
  localImage?: string | undefined;
  onOpenFullViewer?: (() => void) | undefined;
};

/**
 * Displays an original question paper page scan inline below a question, reusing
 * the shared `["paper-page", paperId, page]` React Query cache when backed by Supabase.
 */
export function InlinePagePreview({
  page,
  paperId,
  localImage,
  onOpenFullViewer,
}: InlinePagePreviewProps) {
  const shouldFetch = Boolean(paperId && !localImage);

  const { data: remoteImage, isLoading } = useQuery({
    queryKey: ["paper-page", paperId, page],
    enabled: shouldFetch,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("paper_pages")
        .select("image")
        .eq("paper_id", paperId as string)
        .eq("page", page)
        .maybeSingle();
      if (error) throw error;
      return data?.image ?? null;
    },
  });

  const imageSrc = localImage ?? remoteImage ?? null;

  return (
    <div className="mt-3 overflow-hidden rounded-lg border border-border bg-secondary/30">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/60 px-3 py-1.5">
        <span className="font-mono text-[11px] text-muted-foreground">
          Original scan · Page {page}
        </span>
        {onOpenFullViewer ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 font-mono text-[11px]"
            onClick={onOpenFullViewer}
          >
            <Maximize2 className="size-3" aria-hidden="true" />
            Zoom view
          </Button>
        ) : null}
      </div>
      <div className="max-h-[420px] overflow-auto p-2.5">
        {isLoading ? (
          <p className="py-4 text-center text-xs text-muted-foreground">Loading page {page}…</p>
        ) : imageSrc ? (
          <img
            src={imageSrc}
            alt={`Original paper page ${page}`}
            className="mx-auto max-w-full rounded border border-border bg-background"
          />
        ) : (
          <p className="py-4 text-center text-xs text-muted-foreground">
            Page {page} scan is not attached to this paper.
          </p>
        )}
      </div>
    </div>
  );
}
