import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — TruCBT" },
      { name: "description", content: "Manage question papers or sit a timed test." },
      { property: "og:title", content: "Dashboard — TruCBT" },
      { property: "og:description", content: "Manage question papers or sit a timed test." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { role, user, loading } = useSession();

  return (
    <div className="min-h-screen bg-background">
      <AppHeader role={role} email={user?.email} />
      <main className="mx-auto max-w-6xl px-5 py-10">
        {loading || !role ? (
          <p className="text-sm text-muted-foreground">Loading your dashboard…</p>
        ) : role === "admin" ? (
          <AdminDashboard />
        ) : (
          <StudentDashboard userId={user?.id ?? ""} />
        )}
      </main>
    </div>
  );
}

function AdminDashboard() {
  const { data: papers, refetch } = useQuery({
    queryKey: ["admin-papers"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("papers")
        .select("id, title, subject, duration_minutes, published, created_at")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  async function togglePublish(id: string, published: boolean) {
    await supabase.from("papers").update({ published: !published }).eq("id", id);
    await refetch();
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label-eyebrow">Admin mode</p>
          <h1 className="mt-2 font-serif text-3xl tracking-tight">Question papers</h1>
        </div>
        <Button asChild>
          <Link to="/upload">Upload a paper</Link>
        </Button>
      </div>

      <div className="mt-7 space-y-3">
        {(papers ?? []).length === 0 ? (
          <div className="panel p-8 text-sm text-muted-foreground">
            No papers yet. Upload a PDF to extract its questions.
          </div>
        ) : null}
        {(papers ?? []).map((paper) => (
          <div
            key={paper.id}
            className="panel flex flex-wrap items-center justify-between gap-4 p-5"
          >
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-medium tracking-tight">{paper.title}</h2>
                <span
                  className={
                    paper.published
                      ? "rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-medium text-accent"
                      : "rounded-full bg-warning-soft px-2.5 py-0.5 text-[11px] font-medium text-warning"
                  }
                >
                  {paper.published ? "Published" : "Draft"}
                </span>
              </div>
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                {paper.subject ?? "General"} · {paper.duration_minutes} min
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" asChild>
                <Link to="/papers/$paperId" params={{ paperId: paper.id }}>
                  Review questions
                </Link>
              </Button>
              <Button
                variant={paper.published ? "secondary" : "default"}
                size="sm"
                onClick={() => togglePublish(paper.id, paper.published)}
              >
                {paper.published ? "Unpublish" : "Publish"}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function StudentDashboard({ userId }: { userId: string }) {
  const { data: papers } = useQuery({
    queryKey: ["published-papers"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("papers")
        .select("id, title, subject, duration_minutes")
        .eq("published", true)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const { data: attempts } = useQuery({
    queryKey: ["my-attempts", userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attempts")
        .select("id, paper_id, score, total_marks, time_taken_seconds, submitted_at, papers(title)")
        .eq("user_id", userId)
        .not("submitted_at", "is", null)
        .order("submitted_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  return (
    <div className="space-y-12">
      <section>
        <p className="label-eyebrow">Student mode</p>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">Available tests</h1>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {(papers ?? []).length === 0 ? (
            <div className="panel p-8 text-sm text-muted-foreground">
              No tests have been published yet.
            </div>
          ) : null}
          {(papers ?? []).map((paper) => (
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
                  Start
                </Link>
              </Button>
            </div>
          ))}
        </div>
      </section>

      <section>
        <p className="label-eyebrow">History</p>
        <h2 className="mt-2 font-serif text-2xl tracking-tight">Past results</h2>
        <div className="mt-5 space-y-3">
          {(attempts ?? []).length === 0 ? (
            <div className="panel p-6 text-sm text-muted-foreground">
              No completed attempts yet.
            </div>
          ) : null}
          {(attempts ?? []).map((attempt) => (
            <Link
              key={attempt.id}
              to="/results/$attemptId"
              params={{ attemptId: attempt.id }}
              className="panel flex flex-wrap items-center justify-between gap-4 p-5 transition-colors hover:bg-secondary"
            >
              <span className="min-w-0 font-medium tracking-tight">
                {(attempt.papers as { title: string } | null)?.title ?? "Paper"}
              </span>
              <span className="flex items-center gap-5 font-mono text-sm tabular-nums">
                <span>
                  {attempt.score ?? 0}/{attempt.total_marks ?? 0}
                </span>
                <span className="text-muted-foreground">
                  {formatDuration(attempt.time_taken_seconds ?? 0)}
                </span>
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
