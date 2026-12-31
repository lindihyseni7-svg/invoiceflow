import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import sharp from "sharp";
import { expect, test } from "vitest";
import { common, draw, invent,  truthOf } from "../samples/make";
import { kindOf, open, understand } from "./read";

async function photoOf(bytes: Uint8Array) {
  const document = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise, page = await document.getPage(1), view = page.getViewport({ scale: 2.4 }), canvas = createCanvas(Math.round(view.width), Math.round(view.height));
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport: view, background: "#fff" }).promise;
  // A little crooked, a gray paper and the marks of a JPEG, as from a phone.
  return sharp(canvas.toBuffer("image/png")).rotate(0.5, { background: "#d8d6d0" }).modulate({ brightness: 0.9 }).blur(0.6).jpeg({ quality: 70 }).toBuffer();
}

test("reads photos without any service", async () => {
  const names = ["number", "issued", "due", "net", "tax", "gross", "iban", "supplierTaxId"] as const, wrong: string[] = [];
  let count = 0;
  for (const seed of [6, 1, 2, 3, 4, 5, 12, 13]) {
    const invoice = invent(seed, common[seed % 6]), truth = truthOf(invoice), photo = await photoOf(await draw(invoice));
    expect(kindOf(photo)).toBe("IMAGE");
    const { paper, data, source } = await open(photo, "IMAGE"), reading = understand(paper, data, [], "Sample Company");
    expect(source).toBe("PHOTO");
    for (const name of names) { count++; if (reading.fields[name]?.value !== truth[name]) wrong.push(`${seed} ${invoice.supplier.look} ${name}: ${reading.fields[name]?.value} instead of ${truth[name]}`); }
  }

  if (wrong.length / count > 0.1) throw new Error(wrong.join("\n"));
}, 60_000);

