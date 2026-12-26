import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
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

const STUDENT_HIGHLIGHTS = [
  {
    step: "01",
    title: "Timed & Practice modes",
    body: "Sit a strict countdown or check answers as you go—built around real exam pacing.",
  },
  {
    step: "02",
    title: "MCQ · MSQ · NAT marking",
    body: "Supports single-choice, multiple-select, and numerical answers with negative marking rules.",
  },
  {
    step: "03",
    title: "Built-in exam tools",
    body: "KaTeX formulas, a scientific calculator, mark-for-review flags, and a mobile question palette.",
  },
];

function Landing() {
  const { session, loading } = useSession();

  return (
    <div className="min-h-screen bg-background">
      <main className="mx-auto max-w-6xl px-5 py-14 sm:px-6 sm:py-20 lg:py-24">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] lg:items-start lg:gap-14">
          <div className="desk-enter">
            <p className="label-eyebrow">TruCBT · Examination portal</p>
            <h1 className="mt-4 max-w-[18ch] font-serif text-4xl leading-[1.08] tracking-tight sm:text-5xl">
              Turn question papers into timed online exams
            </h1>
            <p className="mt-4 font-serif text-xl text-foreground">Paper in. Exam out.</p>
            <p className="mt-5 max-w-[50ch] text-base leading-relaxed text-muted-foreground">
              Practice real GATE and JEE papers with a live question palette, clean KaTeX math,
              negative marking, and instant scoring—right in a quiet, distraction-free desk.
            </p>

            <div className="desk-enter desk-enter-delay-1 mt-8 flex min-h-11 flex-wrap gap-3">
              {loading ? null : session ? (
                <Button asChild size="lg">
                  <Link to="/dashboard">
                    Go to dashboard
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>
              ) : (
                <>
                  <Button asChild size="lg">
                    <Link to="/auth">Sign in to begin</Link>
                  </Button>
                  <Button asChild size="lg" variant="outline">
                    <Link to="/quick-test">
                      Try Quick Test
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                </>
              )}
            </div>

            {!loading && !session ? (
              <p className="mt-3 font-mono text-xs text-muted-foreground">
                No account needed for Quick Test.
              </p>
            ) : null}
          </div>

          <LandingSampleCard />
        </div>

        <section
          aria-label="Exam features for students"
          className="mt-16 border-t border-border pt-10 sm:mt-20 sm:pt-12"
        >
          <div className="grid gap-5 md:grid-cols-3">
            {STUDENT_HIGHLIGHTS.map((item, index) => (
              <div
                key={item.step}
                className={`panel desk-enter p-6 transition-[border-color,background-color,transform] duration-200 hover:-translate-y-0.5 hover:border-foreground/25 ${
                  index === 0
                    ? "desk-enter-delay-2"
                    : index === 1
                      ? "desk-enter-delay-3"
                      : "desk-enter-delay-4"
                }`}
              >
                <span className="font-mono text-xs text-accent">{item.step}</span>
                <h2 className="mt-3 text-base font-semibold tracking-tight text-foreground">
                  {item.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.body}</p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
