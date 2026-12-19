/** Browser-only: render the first pages of a PDF to JPEG data URLs for OCR. */
export async function renderPdfPages(file: File, maxPages = 80, scale = 1.6): Promise<string[]> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

  const buffer = await file.arrayBuffer();
  const baseOrigin = typeof window !== "undefined" ? window.location.origin : "";
  const doc = await pdfjs.getDocument({
    data: buffer,
    wasmUrl: `${baseOrigin}/pdfjs/wasm/`,
    standardFontDataUrl: `${baseOrigin}/pdfjs/standard_fonts/`,
    cMapUrl: `${baseOrigin}/pdfjs/cmaps/`,
    cMapPacked: true,
  }).promise;
  const pageCount = Math.min(doc.numPages, maxPages);
  const images: string[] = [];

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const canvasContext = canvas.getContext("2d");
    if (!canvasContext) continue;
    await page.render({ canvas, canvasContext, viewport }).promise;
    images.push(canvas.toDataURL("image/jpeg", 0.8));
  }

  return images;
}
