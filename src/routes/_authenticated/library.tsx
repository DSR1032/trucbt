import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/library")({
  head: () => ({
    meta: [
      { title: "Paper Library — TruCBT" },
      { name: "description", content: "Browse published question papers and start a test." },
      { property: "og:title", content: "Paper Library — TruCBT" },
      { property: "og:description", content: "Browse published question papers and start a test." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Library,
});

function Library() {
  const { role, user } = useSession();
  const {
    data: papers,
    isLoading,
    error,
  } = useQuery({
    queryKey: ["published-papers"],
    queryFn: async () => {
      const { data, error: queryError } = await supabase
        .from("papers")
        .select("id, title, subject, duration_minutes, created_at")
        .eq("published", true)
        .order("created_at", { ascending: false });
      if (queryError) throw queryError;
      return data;
    },
  });

  return (
    <div className="min-h-screen bg-background">
      <AppHeader role={role} email={user?.email} />
      <main className="mx-auto max-w-6xl px-5 py-10">
        <p className="label-eyebrow">Test library</p>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">Available papers</h1>
        <p className="mt-2 text-sm text-muted-foreground">Choose a published paper to begin.</p>

        <div className="mt-7 space-y-3">
          {isLoading ? (
            <p className="panel p-6 text-sm text-muted-foreground">Loading available papers…</p>
          ) : error ? (
            <p className="panel p-6 text-sm text-destructive">
              Could not load papers. Please try again.
            </p>
          ) : (papers ?? []).length === 0 ? (
            <p className="panel p-6 text-sm text-muted-foreground">
              No published papers are available yet.
            </p>
          ) : (
            papers?.map((paper) => (
              <div
                key={paper.id}
                className="panel flex flex-wrap items-center justify-between gap-4 p-5"
              >
                <div className="min-w-0">
                  <h2 className="font-medium tracking-tight">{paper.title}</h2>
                  <p className="mt-1 font-mono text-xs text-muted-foreground">
                    {paper.subject ?? "General"} · {paper.duration_minutes} min
                  </p>
                </div>
                <Button asChild size="sm">
                  <Link to="/test/$paperId" params={{ paperId: paper.id }}>
                    Start test
                  </Link>
                </Button>
              </div>
            ))
          )}
        </div>
      </main>
    </div>
  );
}
