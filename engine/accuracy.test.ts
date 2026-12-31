import { expect, test } from "vitest";
import { draw, invent, truthOf } from "../samples/make";
import { readPdf } from "../server/pdf";
import { cents, parts } from "./money";
import { extract } from "./extract";

test("reads made-up invoices in six layouts and three languages", async () => {
  const names = ["number", "issued", "due", "currency", "net", "tax", "gross", "supplierName", "supplierTaxId", "iban"] as const;
  const right: Record<string, number> = {}, wrong: string[] = [];
  let lines = 0, goodLines = 0; const count = 120;
  await Promise.all(Array.from({ length: count }, async (_, seed) => {
    const invoice = invent(seed), truth = truthOf(invoice), reading = extract(await readPdf(await draw(invoice)));
    for (const name of names) if (reading.fields[name]?.value === truth[name]) right[name] = (right[name] ?? 0) + 1; else wrong.push(`${seed} ${invoice.supplier.look} ${name}: ${reading.fields[name]?.value} instead of ${truth[name]}`);
    lines += truth.lines.length;
    if (reading.lines.length !== truth.lines.length) wrong.push(`${seed} ${invoice.supplier.look} lines: ${reading.lines.length} instead of ${truth.lines.length}`);
    truth.lines.forEach((line, index) => { const read = reading.lines[index]; if (read?.quantity && read.unitPrice && read.amount && parts(read.quantity) === parts(line.quantity) && parts(read.unitPrice) === parts(line.unitPrice) && cents(read.amount) === cents(line.amount)) goodLines++; else wrong.push(`${seed} line ${index}: ${JSON.stringify(read)} ${JSON.stringify(line)}`); });
  }));
  expect(wrong).toEqual([]);
  expect(goodLines).toBe(lines);
  expect(Object.values(right).every((value) => value === count)).toBe(true);
});
