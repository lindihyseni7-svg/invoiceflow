import type { Check, Code, Level } from "./checks";
import { cents, money, parts, taxOn, times } from "./money";
import type { FieldName, Line } from "./types";

/** One thing that was ordered, and how much of it has arrived so far. Everything is text in its plain form, as on invoices. */
export type OrderLine = { description: string; quantity: string; unitPrice: string; taxRate: string | null; received: string };
export type Order = { number: string; supplier: string; isSameSupplier: boolean; isOpen: boolean; currency: string; lines: OrderLine[] };
export type Billed = Pick<Line, "description" | "quantity" | "unitPrice" | "taxRate" | "amount">;
/** Names that a person declared to be the same: how the supplier calls it → how the order calls it. Both as `plainName`. */
export type Names = Record<string, string>;
export type Totals = { supplier?: string | undefined; currency?: string | undefined; net?: string | undefined; tax?: string | undefined; gross?: string | undefined };

export type Row = {
  /** The line of the order, from 0. */
  position: number; description: string; ordered: string; received: string; /** On invoices that were approved before. */ before: string; now: string; price: string; taxRate: string | null;
  /** The lines of this invoice that belong to it. */
  lines: { line: number; quantity: string | null; unitPrice: string | null; taxRate: string | null; /** What the other price makes, in money. */ more: string | null }[];
  problems: { code: Code; level: Level; message: string }[];
};
export type Compared = { rows: Row[]; /** Lines of the invoice that are not on the order. */ extra: { line: number; description: string; quantity: string | null; amount: string | null }[]; /** Net amounts of this invoice: with the prices of the order, and as it was written. */ agreed: string | null; billed: string; /** What is billed here and did not arrive, with the prices of the order. */ undelivered: string; checks: Check[] };

/** Upper case, accents and commas make no difference. Every letter and digit does: M6 and M8 are two screws. */
export const plainName = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const orderKey = (number: string) => number.replace(/[^a-z0-9]/gi, "").toLowerCase();
/** What a reference can mean: the whole text, or one word of it, as in “Order PO-4411, Ms Example”. */
export const orderKeys = (reference: string) => [...new Set([orderKey(reference), ...reference.split(/[\s,;/]+/).map(orderKey).filter((key) => key.length >= 4 && /\d/.test(key))])].filter(Boolean);

/** Ten thousandths back to text, without zeros at the end. */
export function plain(value: bigint) {
  const size = value < 0n ? -value : value, rest = String(size % 10_000n).padStart(4, "0").replace(/0+$/, "");
  return `${value < 0n ? "-" : ""}${size / 10_000n}${rest ? `.${rest}` : ""}`;
}
/** A price has at least two decimals. */
export const price = (value: bigint) => { const [whole, rest = ""] = plain(value).split("."); return `${whole}.${rest.padEnd(2, "0")}`; };
const sizeOf = (value: bigint) => (value < 0n ? -value : value);

/** Which line of the order every line of the invoice belongs to, or null. The name decides and nothing is guessed from names that are only similar. */
export function assign(billed: Billed[], order: OrderLine[], names: Names, used: bigint[] = order.map(() => 0n)): (number | null)[] {
  const keys = order.map(({ description }) => plainName(description));
  return billed.map((line) => {
    const key = plainName(line.description); if (!key) return null;
    const wanted = keys.includes(key) ? key : names[key], same = keys.flatMap((one, index) => (one === wanted ? [index] : [])); if (same.length === 0) return null;
    // The same thing can be ordered twice, for example with two prices. Then the price decides, and after that the place that is still free.
    const exact = line.unitPrice === null ? same : same.filter((index) => parts(order[index]!.unitPrice) === parts(line.unitPrice!)), some = exact.length > 0 ? exact : same;
    const quantity = parts(line.quantity ?? "0"), at = some.find((index) => used[index]! + quantity <= parts(order[index]!.quantity)) ?? some.at(-1)!;
    used[at]! += quantity; return at;
  });
}

/**
 * Three papers about the same thing: what was ordered, what arrived, and what is billed.
 * Every difference becomes a check with its numbers, also one that is good for the buyer. There is no tolerance, except for the cents that programs round in different ways.
 */
export function match(order: Order, billed: Billed[], { earlier = [], names = {}, totals = {} }: { /** The lines of other approved invoices for this order, the oldest first. */ earlier?: Billed[][]; names?: Names; totals?: Totals } = {}): Compared {
  const checks: Check[] = [], add = (code: Code, level: Level, message: string, line: number | null = null, field: FieldName | null = null) => { checks.push({ code, level, field, line, message }); };
  if (!order.isSameSupplier) add("ORDER", "ERROR", `Order ${order.number} was placed with ${order.supplier}${totals.supplier ? `, but this invoice is from ${totals.supplier}` : ", not with this supplier"}.`, null, "reference");
  if (!order.isOpen) add("ORDER", "ERROR", `Order ${order.number} is closed. Nothing more should be billed for it.`, null, "reference");
  const isSameCurrency = !totals.currency || totals.currency === order.currency;
  if (!isSameCurrency) add("ORDER_PRICE", "ERROR", `The order is in ${order.currency}, but the invoice is in ${totals.currency}. The prices can’t be compared.`, null, "currency");

  const used = order.lines.map(() => 0n), before = order.lines.map(() => 0n);
  for (const lines of earlier) assign(lines, order.lines, names, used).forEach((at, index) => { if (at !== null) before[at]! += parts(lines[index]!.quantity ?? "0"); });
  const places = assign(billed, order.lines, names, used), sum = billed.reduce((all, { amount }) => all + cents(amount ?? "0"), 0n);
  let agreed = 0n, undelivered = 0n, isComplete = isSameCurrency;
  const byRate = new Map<string, bigint>();

  const rows = order.lines.map((line, position): Row => {
    const mine = billed.flatMap((one, index) => (places[index] === position ? [{ ...one, line: index }] : [])), problems: Row["problems"] = [], first = mine[0]?.line ?? null;
    const say = (code: Code, level: Level, message: string, at: number | null) => { problems.push({ code, level, message }); add(code, level, message, at); };
    const ordered = parts(line.quantity), received = parts(line.received), now = mine.reduce((all, { quantity }) => all + parts(quantity ?? "0"), 0n), all = before[position]! + now;
    const lines = mine.map(({ line: index, quantity, unitPrice, taxRate }) => {
      let more: string | null = null;
      if (quantity === null || unitPrice === null) { isComplete = false; say("ORDER_PRICE", "ERROR", `The invoice has no ${quantity === null ? "quantity" : "unit price"} for “${line.description}”, so it can’t be compared with the order.`, index); }
      if (quantity !== null) { const right = times(quantity, line.unitPrice); agreed += right; if (line.taxRate === null) isComplete = false; else byRate.set(line.taxRate, (byRate.get(line.taxRate) ?? 0n) + right); }
      if (unitPrice !== null && isSameCurrency) {
        const step = parts(unitPrice) - parts(line.unitPrice);
        if (step !== 0n) {
          const total = quantity === null ? null : times(quantity, unitPrice) - times(quantity, line.unitPrice); more = total === null ? null : money(total);
          const size = total === null ? "" : `, ${money(sizeOf(total))} ${total < 0n ? "less" : "more"} for ${plain(parts(quantity!))}`;
          say("ORDER_PRICE", step > 0n ? "ERROR" : "WARNING", `“${line.description}” was ordered for ${price(parts(line.unitPrice))}, but ${price(parts(unitPrice))} is billed: ${price(sizeOf(step))} ${step > 0n ? "more" : "less"} each${size}.`, index);
        }
      }
      if (taxRate !== null && line.taxRate !== null && parts(taxRate) !== parts(line.taxRate)) say("ORDER_TAX", "ERROR", `“${line.description}” was ordered with ${plain(parts(line.taxRate))}% tax, but ${plain(parts(taxRate))}% is billed.`, index);
      return { line: index, quantity, unitPrice, taxRate, more };
    });
    if (mine.length > 0) {
      const earlierText = before[position]! === 0n ? `${plain(all)} ${all === 10_000n ? "is" : "are"} billed` : `${plain(before[position]!)} ${before[position] === 10_000n ? "was" : "were"} billed before and ${plain(now)} now`;
      if (all > ordered) say("ORDER_QUANTITY", "ERROR", `${plain(ordered)} × “${line.description}” ${ordered === 10_000n ? "was" : "were"} ordered, but ${earlierText}: ${plain(all - ordered)} too many.`, first);
      // What is above the order was said already. Here it is about what was ordered and did not come.
      const due = all < ordered ? all : ordered;
      if (due > received) undelivered += times(plain(due - received < now ? due - received : now), line.unitPrice);
      if (due > received) say("ORDER_RECEIVED", "ERROR", received === 0n ? `“${line.description}” is billed, but nothing of it has arrived.` : `${plain(received)} × “${line.description}” arrived, but ${earlierText}: ${plain(due - received)} did not come yet.`, first);
    }
    return { position, description: line.description, ordered: plain(ordered), received: plain(received), before: plain(before[position]!), now: plain(now), price: price(parts(line.unitPrice)), taxRate: line.taxRate, lines, problems };
  });

  const extra = billed.flatMap((one, index) => (places[index] === null ? [{ line: index, description: one.description, quantity: one.quantity, amount: one.amount }] : []));
  for (const one of extra) add("ORDER_LINE", "ERROR", `${one.description ? `“${one.description}”` : "A line without a name"} is billed${one.amount ? ` with ${one.amount}` : ""}, but it is not on order ${order.number}.`, one.line);
  if (billed.length === 0) add("ORDER_LINE", "ERROR", `No lines were read, so nothing can be compared with order ${order.number}.`, null, "reference");

  // When every line fits and the whole still doesn't, something is in the sum that no line shows.
  if (isComplete && checks.length === 0) {
    const room = BigInt(billed.length + byRate.size), tax = [...byRate].reduce((all, [rate, net]) => all + taxOn(net, rate), 0n);
    const near = (a: bigint, b: bigint) => sizeOf(a - b) <= room, isWithTax = totals.net !== undefined && totals.gross !== undefined && !near(sum, cents(totals.net)) && near(sum, cents(totals.gross));
    const right = isWithTax ? agreed : agreed + tax;
    if (!isWithTax && totals.net !== undefined && agreed !== cents(totals.net) && !near(agreed, cents(totals.net))) total("net", agreed, cents(totals.net));
    else if (!isWithTax && totals.tax !== undefined && !near(tax, cents(totals.tax))) total("tax", tax, cents(totals.tax));
    else if (totals.gross !== undefined && !near(right, cents(totals.gross))) total("gross", right, cents(totals.gross));
  }
  function total(field: "net" | "tax" | "gross", right: bigint, is: bigint) { const name = { net: "net amount", tax: "tax", gross: "total" }[field]; add("ORDER_TOTAL", is > right ? "ERROR" : "WARNING", `By the order the ${name} is ${money(right)}, but ${money(is)} is billed: ${money(sizeOf(is - right))} ${is > right ? "more" : "less"}.`, null, field); }
  return { rows, extra, agreed: isSameCurrency ? money(agreed) : null, billed: money(sum), undelivered: money(undelivered), checks };
}
