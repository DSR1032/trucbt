import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { formatDuration } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/results/$attemptId")({
  head: () => ({
    meta: [
      { title: "Result — TruCBT" },
      { name: "description", content: "Your score, accuracy and time taken for this attempt." },
      { property: "og:title", content: "Result — TruCBT" },
      {
        property: "og:description",
        content: "Your score, accuracy and time taken for this attempt.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ResultsPage,
});

function ResultsPage() {
  const { attemptId } = Route.useParams();
  const { role, user } = useSession();

  const { data: attempt, isLoading } = useQuery({
    queryKey: ["attempt", attemptId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attempts")
        .select(
          "id, score, total_marks, correct_count, time_taken_seconds, submitted_at, answers, paper_id, papers(title, subject, duration_minutes)",
        )
        .eq("id", attemptId)
        .single();
      if (error) throw error;
      return data;
    },
  });

  const paper = attempt?.papers as {
    title: string;
    subject: string | null;
    duration_minutes: number;
  } | null;

  const answered = attempt
    ? Object.keys((attempt.answers as Record<string, number>) ?? {}).length
    : 0;
  const correct = attempt?.correct_count ?? 0;
  const accuracy = answered > 0 ? Math.round((correct / answered) * 100) : 0;
  const scorePct =
    attempt && attempt.total_marks
      ? Math.round(((attempt.score ?? 0) / attempt.total_marks) * 100)
      : 0;

  return (
    <div className="min-h-screen bg-background">
      <AppHeader role={role} email={user?.email} />
      <main className="mx-auto max-w-4xl px-5 py-10">
        <p className="label-eyebrow">Results · Summary</p>
        <h1 className="mt-2 font-serif text-3xl tracking-tight">
          {isLoading ? "Loading…" : `Attempt complete — ${paper?.title ?? "Paper"}`}
        </h1>

        {attempt ? (
          <>
            <div className="mt-7 grid gap-5 md:grid-cols-3">
              <div className="panel p-5">
                <p className="label-eyebrow">Score</p>
                <p className="mt-2 font-mono text-4xl font-semibold tabular-nums">
                  {attempt.score ?? 0}
                  <span className="text-lg text-muted-foreground">/{attempt.total_marks ?? 0}</span>
                </p>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary">
                  <div className="h-full bg-accent" style={{ width: `${scorePct}%` }} />
                </div>
              </div>
              <div className="panel p-5">
                <p className="label-eyebrow">Accuracy</p>
                <p className="mt-2 font-mono text-4xl font-semibold tabular-nums">
                  {accuracy}
                  <span className="text-lg text-muted-foreground">%</span>
                </p>
                <p className="mt-3 text-xs text-muted-foreground">
                  {correct} correct of {answered} answered
                </p>
              </div>
              <div className="panel p-5">
                <p className="label-eyebrow">Time taken</p>
                <p className="mt-2 font-mono text-4xl font-semibold tabular-nums">
                  {formatDuration(attempt.time_taken_seconds ?? 0)}
                </p>
                <p className="mt-3 text-xs text-muted-foreground">
                  of {paper?.duration_minutes ?? 0}:00 allotted
                </p>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap gap-3">
              <Button asChild>
                <Link to="/library">Back to library</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/dashboard">Back to dashboard</Link>
              </Button>
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}
