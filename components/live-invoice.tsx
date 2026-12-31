"use client";

import { Check, CircleX } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { makeIban, writeIban } from "@/engine/bank";
import { addDays } from "@/engine/dates";
import { check } from "@/engine/checks";
import { extract } from "@/engine/extract";
import type { FieldName, Paper } from "@/engine/types";
import { fieldTitle } from "./format";
import { cx } from "./ui";

const right = { quantity: "4", amount: "480.00", net: "566.00", tax: "101.88", gross: "667.88", iban: writeIban(makeIban("XK", "1212012345678906")) };
type Values = typeof right;
type Text = { text: string; x: number; y: number; size?: number; bold?: boolean; end?: boolean; edit?: keyof Values; gray?: boolean };
const page = { width: 595, height: 520 };
const wide = (text: string, size: number) => text.length * size * 0.54;

const textsOf = (values: Values, day: string): Text[] => [
  { text: "Example Lighting Ltd", x: 40, y: 38, size: 19, bold: true }, { text: "12 Sample Street", x: 40, y: 66 }, { text: "10000 Prishtina", x: 40, y: 81 }, { text: "VAT ID 810000014", x: 40, y: 96 },
  { text: "INVOICE", x: 555, y: 38, size: 22, bold: true, end: true }, { text: "Invoice no.", x: 385, y: 72 }, { text: "EL-2041", x: 555, y: 72, end: true, bold: true }, { text: "Invoice date", x: 385, y: 88 }, { text: day, x: 555, y: 88, end: true }, { text: "Due date", x: 385, y: 104 }, { text: addDays(day, 30), x: 555, y: 104, end: true },
  { text: "Description", x: 40, y: 168, bold: true }, { text: "Qty", x: 330, y: 168, bold: true, end: true }, { text: "Unit price", x: 415, y: 168, bold: true, end: true }, { text: "VAT %", x: 475, y: 168, bold: true, end: true }, { text: "Amount", x: 555, y: 168, bold: true, end: true },
  { text: "Desk lamp, black", x: 40, y: 196 }, { text: values.quantity, x: 330, y: 196, end: true, edit: "quantity" }, { text: "120.00", x: 415, y: 196, end: true }, { text: "18", x: 475, y: 196, end: true }, { text: values.amount, x: 555, y: 196, end: true, edit: "amount" },
  { text: "Light bulbs, box of 10", x: 40, y: 222 }, { text: "4", x: 330, y: 222, end: true }, { text: "21.50", x: 415, y: 222, end: true }, { text: "18", x: 475, y: 222, end: true }, { text: "86.00", x: 555, y: 222, end: true },
  { text: "Subtotal", x: 370, y: 272 }, { text: values.net, x: 555, y: 272, end: true, edit: "net" }, { text: "VAT 18%", x: 370, y: 296 }, { text: values.tax, x: 555, y: 296, end: true, edit: "tax" }, { text: "Total due", x: 370, y: 326, size: 14, bold: true }, { text: values.gross, x: 555, y: 326, end: true, bold: true, size: 14, edit: "gross" }, { text: "EUR", x: 40, y: 326, gray: true },
  { text: "IBAN", x: 40, y: 430 }, { text: values.iban, x: 76, y: 430, edit: "iban" }, { text: "Made-up example", x: 40, y: 480, size: 9, gray: true },
];
const paperOf = (texts: Text[]): Paper => ({ pages: [page], words: texts.flatMap(({ text, x, y, size = 11, end }) => { let at = end ? x - wide(text, size) : x; return text.split(/\s+/).filter(Boolean).map((word) => { const one = { page: 0, text: word, x: at, y, w: wide(word, size), h: size, sure: 1 }; at += one.w + size * 0.4; return one; }); }) });
const names: FieldName[] = ["supplierName", "number", "issued", "due", "net", "tax", "gross", "iban"];
const tries: [string, Partial<Values>][] = [["Raise the total", { gross: "767.88" }], ["Swap the bank account", { iban: writeIban(makeIban("LT", "3250012345678901")) }], ["Bill two lamps more", { quantity: "6" }], ["Change the tax", { tax: "113.20", gross: "679.20" }]];
const labels: Record<keyof Values, string> = { quantity: "Quantity of the lamps", amount: "Amount of the lamps", net: "Subtotal", tax: "VAT", gross: "Total due", iban: "IBAN" };

/** The engine of the app, running in the browser of the visitor. Whatever is typed on this paper is read and checked again. */
export function LiveInvoice({ day }: { day: string }) {
  const [values, setValues] = useState(right), [over, setOver] = useState<FieldName | null>(null), [lines, setLines] = useState<{ name: FieldName; path: string }[]>([]);
  const frame = useRef<HTMLDivElement>(null);
  const texts = useMemo(() => textsOf(values, day), [values, day]);
  const { reading, checks } = useMemo(() => {
    const reading = extract(paperOf(texts), "Sample Company"), found = Object.fromEntries(Object.entries(reading.fields).map(([name, { value }]) => [name, value]));
    return { reading, checks: check({ ...found, currency: "EUR" }, reading.lines, { today: day, sure: {}, others: [], supplier: { iban: right.iban.replaceAll(" ", ""), taxId: null, currency: "EUR", grossAmounts: [] } }) };
  }, [texts, day]);
  const fieldOf = (text: Text) => names.find((name) => { const box = reading.fields[name]?.box; return box && Math.abs(box.y - text.y) < 3 && (text.end ? Math.abs(box.x + box.w - text.x) < 12 : Math.abs(box.x - text.x) < 40 && text.text.length > 4); });
  const isBad = (name: FieldName) => checks.some(({ field }) => field === name);

  // The threads go from a value on the paper to the same value in the list.
  useEffect(() => {
    const box = frame.current;
    if (!box) return;
    const measure = () => { const start = box.getBoundingClientRect(); setLines(names.flatMap((name) => { const from = box.querySelector(`[data-from="${name}"]`)?.getBoundingClientRect(), to = box.querySelector(`[data-to="${name}"]`)?.getBoundingClientRect(); if (!from || !to || to.left < from.right) return []; const x = from.right - start.left + 3, y = from.top + from.height / 2 - start.top, toX = to.left - start.left, toY = to.top + to.height / 2 - start.top, bend = Math.max(40, (toX - x) * 0.5); return [{ name, path: `M${x} ${y}C${x + bend} ${y} ${toX - bend} ${toY} ${toX} ${toY}` }]; })); };
    const watch = new ResizeObserver(measure); watch.observe(box);
    void document.fonts.ready.then(measure);
    return () => watch.disconnect();
  }, [texts, checks]);

  return <div ref={frame} className="relative grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-24">
    <div className="relative bg-paper shadow-sheet" style={{ aspectRatio: `${page.width} / ${page.height}`, containerType: "inline-size" }}>
      <span aria-hidden className="absolute inset-x-[6.7%] top-[36%] border-t border-edge" />
      {texts.map((text) => { const name = fieldOf(text), size = text.size ?? 11, style = { [text.end ? "right" : "left"]: `${((text.end ? page.width - text.x : text.x) / page.width) * 100}%`, top: `${(text.y / page.height) * 100}%`, fontSize: `${(size / page.width) * 100}cqw`, lineHeight: 1.15 }; const tone = name && (isBad(name) ? "bg-red/20" : "marker"); const shared = { style, onPointerEnter: () => setOver(name ?? null), onPointerLeave: () => setOver(null), ...(name && { "data-from": name }) };
        return text.edit ? <input key={text.edit} aria-label={labels[text.edit]} value={text.text} spellCheck={false} onChange={(event) => setValues({ ...values, [text.edit!]: event.target.value.slice(0, 40) })} {...shared} className={cx("num absolute rounded-[2px] border-b border-dashed border-ink/60 px-[.2em] hover:bg-mark/50 focus:outline-2 focus:outline-green", text.end && "text-right", text.bold && "font-bold", tone)} size={1} style={{ ...style, width: `${Math.max(2.2, text.text.length * (text.edit === "iban" ? 0.6 : 0.66)) + 0.6}em` }} />
          : <span key={`${text.x}-${text.y}`} {...shared} className={cx("num absolute whitespace-nowrap", text.bold && "font-bold", text.gray && "text-soft", tone)}>{text.text}</span>; })}
    </div>
    <svg aria-hidden className="pointer-events-none absolute inset-0 hidden size-full overflow-visible lg:block">{lines.map(({ name, path }) => <path key={name} d={path} fill="none" stroke={isBad(name) ? "#ab231c" : "#00734b"} strokeWidth={over === name || isBad(name) ? 2.5 : 1.2} opacity={over === null || over === name || isBad(name) ? 0.9 : 0.25} />)}</svg>
    <div className="grid gap-4">
      <dl className="border-t border-ink">{names.map((name) => <div key={name} data-to={name} onPointerEnter={() => setOver(name)} onPointerLeave={() => setOver(null)} className={cx("num grid grid-cols-[110px_minmax(0,1fr)] items-center gap-2 border-b border-line px-2 py-[7px]", over === name && "bg-green-pale")}><dt className="text-sm text-soft">{fieldTitle[name]}</dt><dd className="flex items-center justify-between gap-2 font-semibold"><span className="truncate">{name === "iban" ? writeIban(reading.fields.iban?.value ?? "") || "–" : (reading.fields[name]?.value ?? "–")}</span>{isBad(name) ? <CircleX size={17} className="text-red" aria-label="Problem" /> : reading.fields[name] ? <Check size={17} className="text-green" aria-label="Right" /> : null}</dd></div>)}</dl>
      <div role="status" className={cx("min-h-26 rounded-md p-4", checks.length > 0 ? "bg-red-pale text-red" : "bg-green-pale text-green-deep")}>{checks.length === 0 ? <p className="font-semibold">Everything adds up. Now change a number on the paper, or try one of these:</p> : checks.slice(0, 3).map(({ message }) => <p key={message} className="flex gap-2 text-[15px]"><CircleX size={17} className="mt-0.5 shrink-0" aria-hidden />{message}</p>)}</div>
      <div className="flex flex-wrap gap-2">{tries.map(([title, change]) => <button key={title} type="button" onClick={() => setValues({ ...right, ...change })} className="rounded-md border border-edge bg-paper px-3 py-1.5 text-sm font-semibold hover:border-ink">{title}</button>)}{checks.length > 0 && <button type="button" onClick={() => setValues(right)} className="rounded-md bg-ink px-3 py-1.5 text-sm font-semibold text-white">Put it right</button>}</div>
    </div>
  </div>;
}
