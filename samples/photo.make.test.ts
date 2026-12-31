import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";
import { test } from "vitest";
import { taxIdProblem } from "../engine/bank";
import { readPhoto } from "../server/photo";
import { draw, invent, suppliers } from "./make";

/** Makes samples/photo.jpg and the words that the recognition finds in it. Run it with PHOTO=1 after a change to the drawing. */
test.runIf(process.env.PHOTO)("a photo of an invoice on a desk", async () => {
  const invoice = { ...invent(22, suppliers[0]!), number: "731/2026", issued: "2026-12-22", due: "2027-01-21" };
  const document = await getDocument({ data: new Uint8Array(await draw(invoice)), verbosity: 0 }).promise, page = await document.getPage(1), view = page.getViewport({ scale: 2.4 }), canvas = createCanvas(Math.round(view.width), Math.round(view.height));
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport: view, background: "#fff" }).promise;
  const { width, height } = canvas, desk = `<svg width="${width + 240}" height="${height + 200}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="d" x2="1" y2="1"><stop stop-color="#8a6a4c"/><stop offset="1" stop-color="#5f4630"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#d)"/></svg>`;
  const light = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="l" x2="1" y2="1"><stop stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#3b2c1c" stop-opacity=".2"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#l)"/></svg>`;
  const paper = await sharp(canvas.toBuffer("image/png")).composite([{ input: Buffer.from(light) }]).png().toBuffer(), turned = await sharp(paper).rotate(0.8, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const photo = await sharp(await sharp(Buffer.from(desk)).composite([{ input: turned, gravity: "center" }]).png().toBuffer()).blur(0.5).jpeg({ quality: 78 }).toBuffer();
  writeFileSync("samples/photo.jpg", photo); writeFileSync("samples/photo.json", JSON.stringify(await readPhoto(photo)));
  if (suppliers.some(({ taxId }) => taxIdProblem(taxId))) throw new Error(suppliers.map(({ taxId }) => `${taxId} ${taxIdProblem(taxId)}`).join("\n"));
}, 60_000);
