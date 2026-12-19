/** Browser-only: turn a saved/fetched CBT web page into readable text chunks for extraction. */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  // Pages that load questions with JavaScript often embed them as JSON in script tags.
  const embedded = Array.from(doc.querySelectorAll("script"))
    .map((s) => s.textContent ?? "")
    .filter((t) => t.length > 200 && /[{[]/.test(t) && /question|option|choice|answer/i.test(t))
    .join("\n")
    .slice(0, 200000);
  doc
    .querySelectorAll("script, style, noscript, svg, iframe, head, button, nav, footer")
    .forEach((el) => el.remove());
  const bodyText = extractBody(doc);
  if (bodyText.length < 300 && embedded) {
    return `${bodyText}\n${embedded.replace(/\\n/g, "\n").replace(/\\u003c[^>]*?\\u003e|<[^>]+>/g, " ")}`.trim();
  }
  return bodyText;
}

function extractBody(doc: Document): string {
  // Make option inputs visible as text (labels often sit next to radio buttons).
  doc.querySelectorAll("input[type=radio], input[type=checkbox]").forEach((el) => {
    el.replaceWith(doc.createTextNode(" ( ) "));
  });
  doc.querySelectorAll("img[alt]").forEach((el) => {
    const alt = el.getAttribute("alt");
    if (alt) el.replaceWith(doc.createTextNode(` [image: ${alt}] `));
  });
  // Block-level elements become line breaks so structure survives.
  doc
    .querySelectorAll("br, p, div, li, tr, h1, h2, h3, h4, h5, h6, label, td, section, article")
    .forEach((el) => {
      el.append(doc.createTextNode("\n"));
    });

  const text = (doc.body?.textContent ?? "")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
  return text;
}

/** Split text into chunks on line boundaries, keeping each under maxChars. */
export function chunkText(text: string, maxChars = 12000): string[] {
  const lines = text.split("\n");
  const chunks: string[] = [];
  let current = "";
  for (const line of lines) {
    if (current.length + line.length + 1 > maxChars && current) {
      chunks.push(current);
      current = "";
    }
    current += (current ? "\n" : "") + line;
  }
  if (current.trim()) chunks.push(current);
  return chunks;
}

/** Drop questions repeated across chunk boundaries. */
export function dedupeQuestions<T extends { text: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((q) => {
    const key = q.text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .slice(0, 160);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
