import type { StructuredCbt, StructuredCbtQuestion } from "@/lib/cbt-parse";
import { hasGradingKey } from "@/lib/scoring";

export type QuickTestQuestion = StructuredCbtQuestion & {
  id: string;
  sourcePosition: number;
};

export type QuickTestScope = "all" | "range" | "custom";

export function hasQuickTestAnswerKey(question: QuickTestQuestion): boolean {
  return hasGradingKey({
    id: question.id,
    marks: question.marks,
    correct_index: question.correctIndex,
    correct_indices: question.correctIndices,
    question_type: question.questionType,
    nat_answer_min: question.natAnswerMin,
    nat_answer_max: question.natAnswerMax,
  });
}

export function toQuickTestQuestions(parsed: StructuredCbt): QuickTestQuestion[] {
  return parsed.questions.map((q, index) => ({
    ...q,
    id: `qt-${index + 1}`,
    sourcePosition: index + 1,
  }));
}

export function selectQuickTestQuestions(params: {
  questions: QuickTestQuestion[];
  scope: QuickTestScope;
  rangeStart: number;
  rangeEnd: number;
  selectedIds: ReadonlySet<string>;
  onlyWithKey: boolean;
}): QuickTestQuestion[] {
  const { questions, scope, rangeStart, rangeEnd, selectedIds, onlyWithKey } = params;
  const total = questions.length;
  if (total === 0) return [];

  let base: QuickTestQuestion[];
  if (scope === "range") {
    const start = Math.max(1, Math.min(total, Math.min(rangeStart, rangeEnd)));
    const end = Math.max(1, Math.min(total, Math.max(rangeStart, rangeEnd)));
    base = questions.slice(start - 1, end);
  } else if (scope === "custom") {
    base = questions.filter((q) => selectedIds.has(q.id));
  } else {
    base = questions;
  }

  return onlyWithKey ? base.filter(hasQuickTestAnswerKey) : base;
}

export function getGradableMarksTotal(questions: ReadonlyArray<QuickTestQuestion>): number {
  let total = 0;
  for (const q of questions) {
    if (hasQuickTestAnswerKey(q)) total += q.marks;
  }
  return total;
}

export function scaleQuickTestMinutes(
  baseDurationMinutes: number,
  selectedCount: number,
  totalCount: number,
): number {
  if (totalCount <= 0 || selectedCount <= 0) return Math.max(1, baseDurationMinutes);
  return Math.max(1, Math.round((baseDurationMinutes * selectedCount) / totalCount));
}

/** Built-in sample CBT HTML so guests can try Quick Test without uploading a local file. */
export const SAMPLE_QUICK_TEST_HTML = String.raw`<!doctype html>
<html>
<head><title>GATE EC Sample Quick Test</title></head>
<body>
<script>
const RAW = ${"`"}
1|C|0|The base current of a silicon npn transistor is $1 + 0.1\cos(10000\pi t)$ mA. At 300 K ($V_T = 25$ mV), $r_\pi$ in the small-signal model is|250 $\Omega$|27.5 $\Omega$|25 $\Omega$|22.5 $\Omega$
1|A|0|The eigenvalue of $A = \begin{bmatrix} 2 & 1 \\ 1 & 2 \end{bmatrix}$ with larger magnitude is|3|2|1|-1
2|B|0|For an ideal op-amp with negative feedback, the differential input voltage $v_+ - v_-$ approaches|$V_{CC}$|0 V|1 V|$-V_{EE}$
2|?|0|In a causal LTI system, stability requires all poles of $H(s)$ to lie strictly in the|Right half s-plane|Left half s-plane|Imaginary axis|Origin only
3|D|0|The Fourier transform of a real and even signal is always|Purely imaginary and odd|Complex|Purely imaginary and even|Real and even
3|B|0|Shannon-Hartley channel capacity $C$ for bandwidth $B$ Hz and SNR $S/N$ is|$B\log_2(S/N)$|$B\log_2(1 + S/N)$|$2B\log_2(1 + S/N)$|$\frac{B}{2}\log_2(1 + S/N)$
${"`"};
</script>
</body>
</html>`;
