import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Paper, Word } from "../engine/types";

/** The words of a PDF with their places. A PDF knows pieces of text and not words, so a piece is cut by the share of its letters. */
export async function readPdf(bytes: Uint8Array): Promise<Paper & { attachments: { name: string; content: Uint8Array }[] }> {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, disableFontFace: true, verbosity: 0 });
  const document = await task.promise;
  try {
    if (document.numPages > 30) throw new Error("PAGES");
    const paper: Paper = { pages: [], words: [] };
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number), view = page.getViewport({ scale: 1 });
      paper.pages.push({ width: view.width, height: view.height });
      const { items } = await page.getTextContent();
      for (const item of items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const [x, base] = view.convertToViewportPoint(item.transform[4], item.transform[5]) as [number, number];
        const height = Math.hypot(item.transform[2], item.transform[3]) || item.height;
        for (const match of item.str.matchAll(/\S+/g)) paper.words.push({ page: number - 1, text: match[0], x: x + (item.width * match.index) / item.str.length, y: base - height * 0.78, w: (item.width * match[0].length) / item.str.length, h: height, sure: 1 } satisfies Word);
      }
      page.cleanup();
    }
    const files = (await document.getAttachments()) as Record<string, { filename: string; content: Uint8Array }> | null;
    return { ...paper, attachments: Object.values(files ?? {}).map(({ filename, content }) => ({ name: filename, content })) };
  } finally { await task.destroy(); }
}
