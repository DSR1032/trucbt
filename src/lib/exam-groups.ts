export const OTHER_EXAMS_FOLDER = "Other papers";

const KNOWN_EXAM_RULES: ReadonlyArray<{ pattern: RegExp; folder: string }> = [
  { pattern: /\bgate\b/i, folder: "GATE" },
  { pattern: /\bjee[\s-]*(?:adv|advanced)\b/i, folder: "JEE-ADVANCED" },
  { pattern: /\bjee[\s-]*(?:main|mains)\b/i, folder: "JEE-MAINS" },
  { pattern: /\bjee\b/i, folder: "JEE" },
  { pattern: /\bneet\b/i, folder: "NEET" },
  { pattern: /\bbitsat\b/i, folder: "BITSAT" },
  { pattern: /\bcuet\b/i, folder: "CUET" },
  { pattern: /\bupsc\b/i, folder: "UPSC" },
  { pattern: /\bssc\b/i, folder: "SSC" },
  { pattern: /\b(?:ugc|csir)[\s-]*net\b/i, folder: "UGC-NET" },
  { pattern: /\bisro\b/i, folder: "ISRO" },
  { pattern: /\bbarc\b/i, folder: "BARC" },
  { pattern: /\bnimcet\b/i, folder: "NIMCET" },
  { pattern: /\bcat\b/i, folder: "CAT" },
  { pattern: /\b(?:ese|ies)\b/i, folder: "ESE / IES" },
];

const GENERIC_TITLE_PREFIXES = new Set([
  "TEST",
  "MOCK",
  "PAPER",
  "QUIZ",
  "SAMPLE",
  "PRACTICE",
  "SET",
  "PART",
  "SECTION",
  "EXAM",
  "SHIFT",
  "SESSION",
  "YEAR",
]);

/** Derives a canonical exam folder name (e.g. `GATE`, `JEE-MAINS`) from title and subject. */
export function getExamFolderName(title: string, subject?: string | null): string {
  const candidates = [title, subject ?? ""];
  for (const text of candidates) {
    for (const rule of KNOWN_EXAM_RULES) {
      if (rule.pattern.test(text)) return rule.folder;
    }
  }

  // Fallback for other named exams like "WBJEE 2025" or "MHT-CET Paper 1".
  const prefixMatch =
    /^([A-Za-z][A-Za-z0-9-]{1,15})\s+(?:(?:19|20)\d{2}\b|paper\b|shift\b|session\b|mock\b|test\b)/i.exec(
      title.trim(),
    );
  if (prefixMatch?.[1]) {
    const normalized = prefixMatch[1].toUpperCase();
    if (!GENERIC_TITLE_PREFIXES.has(normalized)) return normalized;
  }

  return OTHER_EXAMS_FOLDER;
}

/** Extracts the 4-digit exam year (1900–2099) from a paper title if present. */
export function extractPaperYear(title: string): number | null {
  const match = /\b((?:19|20)\d{2})\b/.exec(title);
  if (!match?.[1]) return null;
  const year = Number.parseInt(match[1], 10);
  return Number.isFinite(year) ? year : null;
}

export type ExamFolderGroup<T> = {
  folder: string;
  items: T[];
  latestCreatedAt: number;
};

/** Groups items into exam folders ordered by latest activity and sorted cleanly inside each folder. */
export function groupPapersByExamFolder<T>(
  items: ReadonlyArray<T>,
  getMeta: (item: T) => { title: string; subject?: string | null; createdAt?: string | null },
  options: { sortItemsWithinFolder?: boolean } = {},
): Array<ExamFolderGroup<T>> {
  const { sortItemsWithinFolder = true } = options;
  const groups = new Map<string, { items: T[]; latestCreatedAt: number }>();

  for (const item of items) {
    const meta = getMeta(item);
    const folder = getExamFolderName(meta.title, meta.subject);
    const createdMs = meta.createdAt ? Date.parse(meta.createdAt) : 0;
    const safeMs = Number.isFinite(createdMs) ? createdMs : 0;
    const existing = groups.get(folder);
    if (existing) {
      existing.items.push(item);
      if (safeMs > existing.latestCreatedAt) existing.latestCreatedAt = safeMs;
    } else {
      groups.set(folder, { items: [item], latestCreatedAt: safeMs });
    }
  }

  const result: Array<ExamFolderGroup<T>> = Array.from(groups.entries()).map(([folder, data]) => {
    const sortedItems = sortItemsWithinFolder
      ? [...data.items].sort((a, b) => {
          const metaA = getMeta(a);
          const metaB = getMeta(b);
          const yearA = extractPaperYear(metaA.title);
          const yearB = extractPaperYear(metaB.title);
          if (yearA !== null && yearB !== null && yearA !== yearB) {
            return yearB - yearA;
          }
          if (yearA !== null && yearB === null) return -1;
          if (yearA === null && yearB !== null) return 1;
          if (yearA !== null && yearB !== null && yearA === yearB) {
            return metaA.title.localeCompare(metaB.title, undefined, { numeric: true });
          }
          const timeA = metaA.createdAt ? Date.parse(metaA.createdAt) || 0 : 0;
          const timeB = metaB.createdAt ? Date.parse(metaB.createdAt) || 0 : 0;
          return timeB - timeA;
        })
      : data.items;

    return {
      folder,
      items: sortedItems,
      latestCreatedAt: data.latestCreatedAt,
    };
  });

  return result.sort((a, b) => {
    if (a.folder === OTHER_EXAMS_FOLDER && b.folder !== OTHER_EXAMS_FOLDER) return 1;
    if (b.folder === OTHER_EXAMS_FOLDER && a.folder !== OTHER_EXAMS_FOLDER) return -1;
    return b.latestCreatedAt - a.latestCreatedAt;
  });
}
