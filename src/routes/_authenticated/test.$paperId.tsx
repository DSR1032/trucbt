import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/useSession";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { getExamQuestions, submitAttempt, type ExamQuestion } from "@/lib/exam.functions";
import { formatDuration, OPTION_LETTERS } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/test/$paperId")({
  head: () => ({
    meta: [
      { title: "Test in progress — Quillmark" },
      { name: "description", content: "Timed computer-based test with question palette and autosave." },
      { property: "og:title", content: "Test in progress — Quillmark" },
      {
        property: "og:description",
        content: "Timed computer-based test with question palette and autosave.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TestRunner;
});

function TestRunner() {
  return null;
}
