import { isIban, taxIdProblem, writeIban } from "./bank";
import { daysBetween } from "./dates";
import { cents, money, taxOn, times } from "./money";
import type { FieldName, Line } from "./types";

export type Level = "ERROR" | "WARNING";
export const codes = {
  MISSING: "Missing value", LINE: "Line amount", LINES: "Sum of the lines", TOTAL: "Total", TAX: "Tax amount", DATE: "Date", CURRENCY: "Currency", IBAN: "Bank account", IBAN_CHANGED: "Changed bank account", TAX_ID: "Tax number", DUPLICATE: "Duplicate", UNUSUAL: "Unusual amount", UNSURE: "Unsure reading",
  ORDER: "Purchase order", ORDER_LINE: "Not on the order", ORDER_QUANTITY: "More than ordered", ORDER_RECEIVED: "Not delivered", ORDER_PRICE: "Price of the order", ORDER_TAX: "Tax of the order", ORDER_TOTAL: "Total of the order",
} as const;
export type Code = keyof typeof codes;
export type Check = { code: Code; level: Level; field: FieldName | null; /** The line it is about, from 0. */ line: number | null; message: string; /** The other invoice, when there is one. */ otherId?: string };

export type Values = Partial<Record<FieldName, string>>;
export type Known = {
  today: string;
  sure: Partial<Record<FieldName, number>>;
  /** What was approved for this supplier before. */
  supplier: { iban: string | null; taxId: string | null; currency: string | null; grossAmounts: string[] } | null;
  others: { id: string; name: string; number: string | null; issued: string | null; gross: string | null; isSameFile: boolean }[];
};
const plainNumber = (text: string) => text.replace(/[^a-z0-9]/gi, "").toLowerCase();

/** What stops an invoice comes first. */
export const inOrder = (checks: Check[]) => checks.sort((a, b) => (a.level === b.level ? 0 : a.level === "ERROR" ? -1 : 1));

/** Only rules and arithmetic. The same invoice always gives the same answer, and every answer says which numbers it compared. */
export function check(values: Values, lines: Line[], known: Known): Check[] {
  const checks: Check[] = [];
  const add = (code: Code, level: Level, field: FieldName | null, message: string, more: Partial<Check> = {}) => checks.push({ code, level, field, line: null, message, ...more });
  const { net, tax, gross, issued, due, iban, currency, number, supplierTaxId } = values;

  const needed: [FieldName, string][] = [["supplierName", "the supplier"], ["number", "the invoice number"], ["issued", "the invoice date"], ["currency", "the currency"], ["gross", "the total"]];
  for (const [field, name] of needed) if (!values[field]) add("MISSING", "ERROR", field, `Nobody can pay this without ${name}.`);

  lines.forEach((line, index) => {
    if (!line.quantity || !line.unitPrice || !line.amount) return;
    const right = times(line.quantity, line.unitPrice), off = right - cents(line.amount);
    // Prices are often printed with two decimals after they were rounded.
    if (off > 1n || off < -1n) add("LINE", "ERROR", null, `${line.quantity} × ${line.unitPrice} is ${money(right)}, but the line says ${line.amount}.`, { line: index });
  });
  const amounts = lines.filter(({ amount }) => amount !== null), sum = amounts.reduce((total, { amount }) => total + cents(amount!), 0n);
  const room = BigInt(Math.max(1, Math.ceil(lines.length / 2)));
  const near = (a: bigint, b: bigint, by: bigint) => a - b <= by && b - a <= by;
  const isWithTax = net !== undefined && gross !== undefined && tax !== undefined && cents(tax) !== 0n && near(sum, cents(gross), room) && !near(sum, cents(net), room);
  if (net && amounts.length > 0 && !near(sum, cents(net), room) && !isWithTax) add("LINES", "ERROR", "net", `The lines make ${money(sum)}, but the net amount is ${net}.`);

  if (net && tax && gross && cents(net) + cents(tax) !== cents(gross)) add("TOTAL", "ERROR", "gross", `${net} + ${tax} is ${money(cents(net) + cents(tax))}, but the total is ${gross}.`);
  if (tax && net && amounts.length > 0 && amounts.every(({ taxRate }) => taxRate !== null) && !isWithTax && near(sum, cents(net), room)) {
    const rates = Map.groupBy(amounts, ({ taxRate }) => taxRate!);
    const right = [...rates].reduce((total, [rate, group]) => total + taxOn(group.reduce((part, { amount }) => part + cents(amount!), 0n), rate), 0n);
    // Some programs round the tax of every line, others only the sum.
    if (!near(right, cents(tax), BigInt(lines.length + rates.size))) add("TAX", "ERROR", "tax", `${[...rates.keys()].map((rate) => `${rate}%`).join(" and ")} of the lines is ${money(right)}, but the tax is ${tax}.`);
  }

  if (issued && daysBetween(known.today, issued) > 1) add("DATE", "WARNING", "issued", `The invoice date ${issued} is in the future.`);
  if (issued && daysBetween(issued, known.today) > 730) add("DATE", "WARNING", "issued", `The invoice is from ${issued}, more than two years ago.`);
  if (issued && due && due < issued) add("DATE", "ERROR", "due", `It is due on ${due}, before it was written on ${issued}.`);

  if (iban && !isIban(iban)) add("IBAN", "ERROR", "iban", "The check digits of this IBAN are wrong. At least one letter or digit was misread or mistyped.");
  if (supplierTaxId) { const problem = taxIdProblem(supplierTaxId); if (problem) add("TAX_ID", "WARNING", "supplierTaxId", problem); }

  const { supplier } = known;
  if (supplier?.iban && iban && supplier.iban !== iban) add("IBAN_CHANGED", "ERROR", "iban", `Until now this supplier was paid to ${writeIban(supplier.iban)}. Changed accounts are a common fraud: call the supplier on a number you already have.`);
  if (supplier?.taxId && supplierTaxId && supplier.taxId !== supplierTaxId) add("TAX_ID", "WARNING", "supplierTaxId", `This supplier had the tax number ${supplier.taxId} before.`);
  if (supplier?.currency && currency && supplier.currency !== currency) add("CURRENCY", "WARNING", "currency", `This supplier always wrote invoices in ${supplier.currency} before.`);
  if (supplier && gross && supplier.grossAmounts.length >= 4) {
    const sorted = supplier.grossAmounts.map(cents).sort((a, b) => (a < b ? -1 : 1)), middle = sorted[Math.floor(sorted.length / 2)]!;
    if (middle > 0n && cents(gross) > middle * 4n) add("UNUSUAL", "WARNING", "gross", `${gross} is more than four times the usual ${money(middle)} of this supplier.`);
  }

  for (const other of known.others) {
    if (other.isSameFile) add("DUPLICATE", "ERROR", null, `Exactly the same file is already here as “${other.name}”.`, { otherId: other.id });
    else if (number && other.number && plainNumber(other.number) === plainNumber(number)) add("DUPLICATE", "ERROR", "number", `Invoice ${other.number} of this supplier is already here as “${other.name}”.`, { otherId: other.id });
    else if (gross && issued && other.gross === gross && other.issued === issued) add("DUPLICATE", "WARNING", "number", `“${other.name}” has the same supplier, date and total, but another number.`, { otherId: other.id });
  }
  for (const [field, sure] of Object.entries(known.sure) as [FieldName, number][]) if (values[field] && sure < 0.6 && !checks.some((one) => one.field === field)) add("UNSURE", "WARNING", field, `This was read with only ${Math.round(sure * 100)}% certainty. Please compare it.`);
  return inOrder(checks);
}
