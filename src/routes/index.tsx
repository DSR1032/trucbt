import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { LandingFeatureStrip } from "@/components/LandingFeatureStrip";
import { LandingSampleCard } from "@/components/LandingSampleCard";
import { Button } from "@/components/ui/button";
import { useSession } from "@/hooks/useSession";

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
    <div className="relative min-h-screen overflow-x-clip bg-background">
      {/* Quiet architectural drafting-sheet backdrop masked to the hero region */}
      <div
        aria-hidden="true"
        className="desk-grid-bg pointer-events-none absolute inset-x-0 top-0 h-[560px]"
      />

      <main className="relative mx-auto max-w-6xl px-5 py-14 sm:px-6 sm:py-20 lg:py-24">
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,468px)] lg:items-start lg:gap-14">
          {/* Direct sibling stagger — avoids nesting an animated child inside an animated parent */}
          <div>
            <p className="label-eyebrow desk-enter">TruCBT · Examination portal</p>
            <h1 className="desk-enter desk-enter-delay-1 mt-4 max-w-[18ch] font-serif text-4xl leading-[1.08] tracking-tight sm:text-5xl">
              Turn question papers into timed online exams
            </h1>
            <p className="desk-enter desk-enter-delay-2 mt-4 font-serif text-xl text-foreground">
              Paper in. Exam out.
            </p>
            <p className="desk-enter desk-enter-delay-3 mt-5 max-w-[50ch] text-base leading-relaxed text-muted-foreground">
              Practice real GATE and JEE papers with a live question palette, clean KaTeX math,
              negative marking, and instant scoring—right in a quiet, distraction-free desk.
            </p>

            <div className="desk-enter desk-enter-delay-4 mt-8 flex min-h-11 flex-wrap gap-3">
              {loading ? null : session ? (
                <Button asChild size="lg" className="desk-press group">
                  <Link to="/dashboard">
                    Go to dashboard
                    <ArrowRight
                      className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </Link>
                </Button>
              ) : (
                <>
                  <Button asChild size="lg" className="desk-press">
                    <Link to="/auth">Sign in to begin</Link>
                  </Button>
                  <Button asChild size="lg" variant="outline" className="desk-press group">
                    <Link to="/quick-test">
                      Try Quick Test
                      <ArrowRight
                        className="size-4 transition-transform duration-150 group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </Link>
                  </Button>
                </>
              )}
            </div>

            {!loading && !session ? (
              <p className="desk-enter desk-enter-delay-5 mt-3 font-mono text-xs text-muted-foreground">
                No account needed for Quick Test.
              </p>
            ) : null}
          </div>

          <LandingSampleCard />
        </div>

        <LandingFeatureStrip />
      </main>
    </div>
  );
}
