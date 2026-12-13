import { createFileRoute, Link } from "@tanstack/react-router";
import { useSession } from "@/hooks/useSession";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "TruCBT — Turn question papers into online exams" },
      {
        name: "description",
        content:
          "Upload a question paper PDF, let OCR pull out the questions, review them, and run timed computer-based tests with instant scoring.",
      },
      { property: "og:title", content: "TruCBT — Turn question papers into online exams" },
      {
        property: "og:description",
        content:
          "Upload a question paper PDF, let OCR pull out the questions, review them, and run timed computer-based tests with instant scoring.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Landing,
});

function Landing() {
  const { session, loading } = useSession();

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-5xl px-6 py-24">
        <p className="label-eyebrow">Examination portal</p>
        <h1 className="mt-4 max-w-[22ch] font-serif text-5xl leading-[1.05] tracking-tight">
          TruCBT
        </h1>
        <p className="mt-4 font-serif text-xl">Paper in. Exam out.</p>
        <p className="mt-5 max-w-[56ch] text-muted-foreground">
          Upload a question paper as a PDF. TruCBT reads it, files every question, and lets you run
          it as a timed online test with a live question palette and instant scoring.
        </p>

        <div className="mt-8 flex min-h-10 flex-wrap gap-3">
          {loading ? null : session ? (
            <>
              <Button asChild size="lg">
                <Link to="/dashboard">Go to dashboard</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/library">Browse library</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/quick-test">Quick test</Link>
              </Button>
            </>
          ) : (
            <>
              <Button asChild size="lg">
                <Link to="/auth">Sign in to begin</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/quick-test">Try Quick Test</Link>
              </Button>
            </>
          )}
        </div>

        <div className="mt-20 grid gap-5 md:grid-cols-3">
          {[
            {
              step: "01",
              title: "Upload the paper",
              body: "Drop in a PDF. Each page is read, including scanned ones.",
            },
            {
              step: "02",
              title: "Review as admin",
              body: "Fix any misread text, set the options and the correct answer, then publish.",
            },
            {
              step: "03",
              title: "Attempt as student",
              body: "A countdown, a numbered palette, and a results page with score and time taken.",
            },
          ].map((item) => (
            <div key={item.step} className="panel p-6">
              <span className="font-mono text-xs text-accent">{item.step}</span>
              <h2 className="mt-3 text-base font-semibold tracking-tight">{item.title}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{item.body}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
