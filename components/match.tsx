"use client";

import { Check, CircleX } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { plainName, price, type Compared, type Row } from "@/engine/match";
import { cents, money, parts } from "@/engine/money";
import { amount, count, date } from "./format";
import type { Doc } from "./review";
import { cx } from "./ui";

const Cell = ({ name, value, note, isBad }: { name: string; value: string; note?: string | false | undefined; isBad?: boolean }) => <div className={cx("px-3 py-2", isBad ? "bg-red-pale text-red" : "bg-paper")}><dt className={cx("text-[13px]", !isBad && "text-soft")}>{name}</dt><dd className="text-lg leading-tight font-bold">{value}{note && <span className={cx("block text-[13px] font-normal", !isBad && "text-soft")}>{note}</span>}</dd></div>;
/** One thing on three papers: what was ordered, what arrived, what is billed. */
export function ThreeWay({ row, children }: { row: Row; children?: ReactNode }) {
  const has = (...codes: string[]) => row.problems.some(({ code }) => codes.includes(code)), prices = [...new Set(row.lines.flatMap(({ unitPrice }) => (unitPrice ? [price(parts(unitPrice))] : [])))], isGood = row.problems.length === 0, other = prices.filter(() => has("ORDER_PRICE"));
  return <article aria-label={row.description} className={cx("overflow-hidden rounded-lg border", isGood ? "border-line" : row.problems.some(({ level }) => level === "ERROR") ? "border-red/60" : "border-[#c98a00]")}>
    <h2 className="flex items-start gap-2 bg-paper px-3 pt-2.5 pb-2 text-[15px] leading-snug font-bold tracking-normal"><span className="min-w-0 flex-1">{row.description}</span>{isGood ? <Check size={18} className="shrink-0 text-green" aria-label="Fits" /> : <CircleX size={18} className="shrink-0 text-red" aria-label="Differs" />}</h2>
    <dl className="num grid grid-cols-3 gap-px border-y border-line bg-line"><Cell name="Ordered" value={row.ordered} /><Cell name="Arrived" value={row.received} isBad={has("ORDER_RECEIVED")} /><Cell name="Billed" value={row.now} note={row.before !== "0" && `and ${row.before} before`} isBad={has("ORDER_QUANTITY")} /></dl>
    <div className="num grid gap-1 bg-paper px-3 py-2 text-sm"><p className="text-soft">{other.length > 0 ? <>Price <s>{row.price}</s> → <b className="text-ink">{other.join(", ")}</b></> : <>Price <b className="text-ink">{row.price}</b>, as ordered</>}</p>{row.problems.map(({ message, level }) => <p key={message} className={level === "ERROR" ? "text-red" : "text-amber"}>{message}</p>)}{children}</div>
  </article>;
}
export function Difference({ compared, currency }: { compared: Pick<Compared, "agreed" | "billed" | "undelivered">; currency: string }) {
  if (compared.agreed === null) return null;
  const step = cents(compared.billed) - cents(compared.agreed);
  return <dl className="num grid gap-1 rounded-lg bg-ground px-3 py-2.5 text-sm">{[["With the prices of the order", compared.agreed], ["On the invoice, before tax", compared.billed]].map(([name, value]) => <div key={name} className="flex justify-between gap-3"><dt className="text-soft">{name}</dt><dd className="font-semibold">{amount(value, currency)}</dd></div>)}<div className={cx("flex justify-between gap-3 border-t border-edge pt-1 font-bold", step !== 0n && "text-red")}><dt>Difference</dt><dd>{step > 0n && "+"}{amount(money(step), currency)}</dd></div>{compared.undelivered !== "0.00" && <div className="flex justify-between gap-3 font-bold text-red"><dt>Billed, but not here yet</dt><dd>{amount(compared.undelivered, currency)}</dd></div>}</dl>;
}

export function OrderMatch({ doc, isOpen, isBusy, onOrder, onSame, onLine }: { doc: Doc; isOpen: boolean; isBusy: boolean; onOrder: (order: string | null) => void; onSame: (line: number, position: number | null) => void; onLine: (line: number) => void }) {
  const { order, orders } = doc, mine = order?.rows.filter(({ lines }) => lines.length > 0) ?? [], rest = order?.rows.filter(({ lines }) => lines.length === 0) ?? [], head = doc.checks.filter(({ code, line }) => code.startsWith("ORDER") && line === null);
  const known = order && !orders.some(({ id }) => id === order.id) ? [{ id: order.id, number: order.number, orderedOn: "", isOpen: order.isOpen }, ...orders] : orders;
  return <div className="grid grid-cols-[minmax(0,1fr)] gap-4 px-2" aria-busy={isBusy || undefined}>
    {(known.length > 0 || doc.orderByPerson) && <div className="flex flex-wrap items-end gap-3"><label className="grid min-w-0 flex-1 gap-1.5 text-sm font-semibold">Compare with<select value={order ? order.id : doc.orderByPerson ? "NONE" : "AUTO"} disabled={!isOpen || isBusy} onChange={(event) => onOrder(event.target.value === "NONE" ? null : event.target.value)} className="field font-normal">{(!order || doc.orderByPerson) && <option value="AUTO">{order ? "The order that the reference names" : "No order has this reference"}</option>}{known.map((one) => <option key={one.id} value={one.id}>{one.number}{one.orderedOn && `, ${date(one.orderedOn)}`}{!one.isOpen && " (closed)"}</option>)}<option value="NONE">It was bought without an order</option></select></label>{order && <Link href={`/app/orders/${order.id}`} className="pb-2.5 text-sm font-semibold text-green underline">Open the order</Link>}</div>}
    {order && !doc.orderByPerson && <p className="-mt-2 text-[13px] text-soft">Found by the reference “{doc.fields.reference?.value}” on the invoice.</p>}
    {head.map(({ message, level }) => <p key={message} className={cx("rounded-md px-3 py-2 text-sm", level === "ERROR" ? "bg-red-pale text-red" : "bg-amber-pale text-amber")}>{message}</p>)}
    {!order && (orders.length === 0 || doc.orderByPerson) && <div className="grid justify-items-center gap-2 py-8 text-center"><p className="text-lg font-bold">{doc.orderByPerson ? "There was no order" : "No order yet"}</p><p className="max-w-sm text-soft">{doc.orderByPerson ? "A person said so. The invoice is checked without one." : "Write down what you order from this supplier. Then its invoices are compared with the order and with what arrived."}</p><Link href="/app/orders" className="font-semibold text-green underline">Orders</Link></div>}
    {order && <>
      {mine.map((row) => <div key={row.position} onMouseEnter={() => onLine(row.lines[0]!.line)}><ThreeWay row={row}>{row.lines.filter(({ line }) => plainName(doc.lines[line]?.description ?? "") !== plainName(row.description)).map(({ line }) => <p key={line} className="text-soft">On the invoice it is called “{doc.lines[line]?.description}”.{isOpen && <> <button type="button" disabled={isBusy} onClick={() => onSame(line, null)} className="font-semibold text-ink underline">That is something else</button></>}</p>)}</ThreeWay></div>)}
      {order.extra.map((one) => <div key={one.line} onMouseEnter={() => onLine(one.line)} className="num grid gap-2 rounded-lg border border-red/60 p-3"><p className="flex justify-between gap-3 font-bold"><span>{one.description || "A line without a name"}</span><span>{amount(one.amount)}</span></p><p className="text-sm text-red">This is not on the order.</p>{isOpen && one.description && <label className="grid gap-1 text-sm text-soft">Only another name? Say what it is, and it is remembered.<select value="" disabled={isBusy} onChange={(event) => onSame(one.line, Number(event.target.value))} className="field min-h-9 py-1 text-ink"><option value="" disabled>It is the same as…</option>{order.rows.map((row) => <option key={row.position} value={row.position}>{row.description} ({row.ordered} × {row.price})</option>)}</select></label>}</div>)}
      {(mine.length > 0 || order.extra.length > 0) && <Difference compared={order} currency={order.currency} />}
      {rest.length > 0 && <details className="text-sm"><summary className="font-semibold">{count(rest.length, "line")} of the order {rest.length === 1 ? "is" : "are"} not on this invoice</summary><ul className="num mt-2 grid gap-1 text-soft">{rest.map((row) => <li key={row.position}>{row.description}: {row.ordered} ordered, {row.received} arrived, {row.before} billed before</li>)}</ul></details>}
    </>}
  </div>;
}
