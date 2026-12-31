import { createCanvas } from "@napi-rs/canvas";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";
import { createWorker, OEM, type Worker } from "tesseract.js";
import type { Paper } from "../engine/types";

let worker: Promise<Worker> | null = null, idle: NodeJS.Timeout | undefined;

/**
 * The language file comes with the packages, so nothing is loaded from the internet and no picture leaves the server.
 * The English one reads numbers best and is twice as fast as English, German and Albanian together. The engine doesn't look at marks on letters.
 */
function start() {
  const folder = join(tmpdir(), "invoiceflow-language"), file = join(folder, "eng.traineddata.gz"); mkdirSync(folder, { recursive: true });
  if (!existsSync(file)) copyFileSync(join(process.cwd(), "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"), file);
  return createWorker("eng", OEM.LSTM_ONLY, { langPath: folder, cacheMethod: "none" });
}
/** It needs about 100 MB, so it goes away again when no picture came for a while. */
async function recognizer() {
  clearTimeout(idle); worker ??= start();
  idle = setTimeout(() => { const old = worker; worker = null; void old?.then((one) => one.terminate()); }, 90_000); idle.unref();
  try { return await worker; } catch (error) { worker = null; throw error; }
}

async function recognize(image: Buffer, page: number, scale: number): Promise<Pick<Paper, "words" | "slope">> {
  const { data } = await (await recognizer()).recognize(image, {}, { blocks: true, text: false });
  const lines = (data.blocks ?? []).flatMap(({ paragraphs }) => paragraphs.flatMap((paragraph) => paragraph.lines));
  // Long lines know best how crooked the paper lies.
  const slopes = lines.filter(({ baseline }) => baseline.x1 - baseline.x0 > 200 * scale).map(({ baseline }) => (baseline.y1 - baseline.y0) / (baseline.x1 - baseline.x0)).sort((a, b) => a - b), slope = slopes[Math.floor(slopes.length / 2)] ?? 0;
  const words = lines.flatMap((line) => line.words)
    // Lines of a table and dirt come as single signs.
    .filter(({ text, confidence }) => confidence > 20 && /[\p{L}\p{N}€$£%#]/u.test(text))
    .map(({ text, confidence, bbox }) => ({ page, text: text.replace(/^[|_]+|[|_]+$/g, ""), x: bbox.x0 / scale, y: bbox.y0 / scale, w: (bbox.x1 - bbox.x0) / scale, h: (bbox.y1 - bbox.y0) / scale, sure: Math.round(confidence) / 100 }));
  return { words, slope: Math.abs(slope) < 0.1 ? slope : 0 };
}

/** A photo is turned the way the camera was held, gets white paper, and a size where letters are easy to read. */
export async function readPhoto(bytes: Uint8Array): Promise<Paper> {
  const upright = sharp(bytes, { limitInputPixels: 60_000_000 }).rotate(), { data, info } = await upright.flatten({ background: "#fff" }).grayscale().normalise({ lower: 1, upper: 50 }).resize({ width: 1650, height: 2500, fit: "inside", withoutEnlargement: false }).png().toBuffer({ resolveWithObject: true });
  // The page is 595 points wide, like A4, so the engine measures the same distances as in a PDF.
  const scale = info.width / 595;
  return { pages: [{ width: 595, height: info.height / scale }], ...(await recognize(data, 0, scale)) };
}

/** A scan inside of a PDF has pages, but no text. */
export async function readScan(bytes: Uint8Array, most = 5): Promise<Paper> {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: false, disableFontFace: true, verbosity: 0 }), document = await task.promise, paper: Paper = { pages: [], words: [] };
  try {
    for (let number = 1; number <= Math.min(document.numPages, most); number++) {
      const page = await document.getPage(number), size = page.getViewport({ scale: 1 }), scale = Math.min(1650 / size.width, 3), view = page.getViewport({ scale });
      const canvas = createCanvas(Math.round(view.width), Math.round(view.height));
      await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport: view, background: "#fff" }).promise;
      paper.pages.push({ width: size.width, height: size.height });
      const { words, slope } = await recognize(canvas.toBuffer("image/png"), number - 1, scale);
      paper.words.push(...words); paper.slope ??= slope;
      page.cleanup();
    }
  } finally { await task.destroy(); }
  return paper;
}
/** A copy for the screen, turned the right way and without the place where the photo was taken. */
export const showPhoto = (bytes: Uint8Array) => sharp(bytes, { limitInputPixels: 60_000_000 }).rotate().resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
