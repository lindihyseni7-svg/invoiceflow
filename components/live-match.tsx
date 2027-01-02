"use client";

import { Check, CircleX, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { match, type Billed, type Order } from "@/engine/match";
import { money, times } from "@/engine/money";
import { Difference } from "./match";
import { cx } from "./ui";

const right = { arrived: 10, billed: 10, price: "24.90", hasExtra: false };
type Values = typeof right;
const tries: [string, Partial<Values>][] = [["Two never came", { arrived: 8 }], ["Raise the price", { price: "27.40" }], ["Bill three more", { billed: 13 }], ["Add a line", { hasExtra: true }]];
const lamp = "Desk lamp, black", bulbs = "Light bulbs, box of 10", fee = "Express fee";
const line = (description: string, quantity: string, unitPrice: string): Billed => ({ description, quantity, unitPrice, taxRate: "18", amount: money(times(quantity, unitPrice)) });

const Step = ({ name, value, onChange }: { name: string; value: number; onChange: (value: number) => void }) => <span className="inline-flex items-center"><button type="button" aria-label={`${name}: one less`} disabled={value <= 0} onClick={() => onChange(value - 1)} className="rounded-sm p-1.5 hover:bg-ground disabled:opacity-40"><Minus size={14} aria-hidden /></button><span className="num min-w-7 border-b border-dashed border-ink/60 text-center"><span className="sr-only">{name}: </span>{value}</span><button type="button" aria-label={`${name}: one more`} disabled={value >= 20} onClick={() => onChange(value + 1)} className="rounded-sm p-1.5 hover:bg-ground disabled:opacity-40"><Plus size={14} aria-hidden /></button></span>;

/** The comparison of the app, in the browser of the visitor. The papers come together when they are seen for the first time. */
export function LiveMatch() {
  const [values, setValues] = useState(right), [isSeen, setSeen] = useState(false), frame = useRef<HTMLDivElement>(null), set = (change: Partial<Values>) => setValues((old) => ({ ...old, ...change }));
  useEffect(() => { const watch = new IntersectionObserver(([entry]) => { if (entry!.isIntersecting) { setSeen(true); watch.disconnect(); } }, { threshold: 0.25 }); watch.observe(frame.current!); return () => watch.disconnect(); }, []);
  const order: Order = { number: "PO-77", supplier: "Example Lighting Ltd", isSameSupplier: true, isOpen: true, currency: "EUR", lines: [{ description: lamp, quantity: "10", unitPrice: "24.90", taxRate: "18", received: String(values.arrived) }, { description: bulbs, quantity: "4", unitPrice: "21.50", taxRate: "18", received: "4" }] };
  const billed = [line(lamp, String(values.billed), values.price), line(bulbs, "4", "21.50"), ...(values.hasExtra ? [line(fee, "1", "35.00")] : [])], result = match(order, billed), problems = result.rows[0]!.problems, has = (code: string) => problems.some((one) => one.code === code), isChanged = JSON.stringify(values) !== JSON.stringify(right);
  const row = (name: string, text: ReactNode, more: ReactNode, isBad = false, isNew = false) => <li className={cx("grid min-h-13 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-line px-2 py-1.5 transition-colors duration-300", isBad && "bg-red/15", isNew && "animate-[rise_.3s]")}><span className="min-w-0"><span className="block truncate font-semibold">{name}</span><span className="text-[13px] text-soft">{more}</span></span><span className="num text-lg font-bold">{text}</span></li>;
  const sheet = (title: string, note: string, offset: string, children: ReactNode) => <section aria-label={title} className={cx("relative bg-paper p-5 shadow-sheet transition-[translate,rotate,opacity] duration-700 ease-out md:p-6", !isSeen && `motion-safe:opacity-0 ${offset}`)}><header className="mb-3 flex items-baseline justify-between gap-3 border-b-2 border-ink pb-3"><h3 className="text-xl font-bold">{title}</h3><span className="num text-[13px] text-soft">{note}</span></header><ul>{children}</ul></section>;
  return <div ref={frame} className="mt-12">
    <div className="grid gap-5 lg:grid-cols-3">
      {sheet("Order", "PO-77", "motion-safe:-translate-x-10 motion-safe:-rotate-2", <>{row(lamp, "10", "24.90 each", has("ORDER_QUANTITY") || has("ORDER_PRICE"))}{row(bulbs, "4", "21.50 each")}</>)}
      {sheet("Delivery", "LS 1180", "motion-safe:translate-y-10 delay-100", <>{row(lamp, <Step name="Lamps that arrived" value={values.arrived} onChange={(arrived) => set({ arrived })} />, "counted", has("ORDER_RECEIVED"))}{row(bulbs, "4", "counted")}</>)}
      {sheet("Invoice", "EL-2041", "motion-safe:translate-x-10 motion-safe:rotate-2 delay-200", <>{row(lamp, <Step name="Lamps on the invoice" value={values.billed} onChange={(billed) => set({ billed })} />, `${values.price} each`, problems.length > 0)}{row(bulbs, "4", "21.50 each")}{values.hasExtra && row(fee, "1", "35.00", true, true)}</>)}
    </div>
    <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="grid gap-4"><div role="status" className={cx("min-h-24 rounded-md p-4 transition-colors duration-300", result.checks.length > 0 ? "bg-red-pale text-red" : "bg-green-pale text-green-deep")}>{result.checks.length === 0 ? <p className="flex gap-2 font-semibold"><Check size={18} className="mt-0.5 shrink-0" aria-hidden />All three say the same. This invoice can be approved.</p> : <div className="grid gap-1.5">{result.checks.map(({ message }) => <p key={message} className="flex gap-2"><CircleX size={17} className="mt-0.5 shrink-0" aria-hidden />{message}</p>)}</div>}</div>
        <div className="flex flex-wrap gap-2">{tries.map(([title, change]) => <button key={title} type="button" onClick={() => setValues({ ...right, ...change })} className="rounded-md border border-edge bg-paper px-3 py-1.5 text-sm font-semibold hover:border-ink">{title}</button>)}{isChanged && <button type="button" onClick={() => setValues(right)} className="rounded-md bg-ink px-3 py-1.5 text-sm font-semibold text-white">Put it right</button>}</div></div>
      <div className="[&>dl]:bg-paper"><Difference compared={result} currency="EUR" /></div>
    </div>
    <p className="mt-5 text-sm text-[#44536d]">A made-up order. The sentences come from the same comparison that runs in the app.</p>
  </div>;
}
