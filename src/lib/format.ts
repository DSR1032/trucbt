export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
}

export const OPTION_LETTERS = ["A", "B", "C", "D", "E", "F"];

const FIGURE_TAG_PATTERN = /\s*\[Figure:\s*([^\]]+)\]\s*/gi;

/** Separates inline `[Figure: ...]` extraction notices from question stem text. */
export function splitFigureNotice(text: string): {
  cleanText: string;
  figureNotice: string | null;
} {
  const notices: string[] = [];
  const cleanText = text
    .replace(FIGURE_TAG_PATTERN, (_match, detail: string) => {
      const trimmed = detail.trim();
      if (trimmed) notices.push(trimmed);
      return "\n";
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return {
    cleanText,
    figureNotice: notices.length > 0 ? notices.join(" · ") : null,
  };
}
