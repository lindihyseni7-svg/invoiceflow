"use client";

import { useId, useState } from "react";
import { cx } from "./ui";

export type Bar = { key: string; label: string; value: number; text: string };
/** Columns over time. The numbers are also in a table, for everybody who doesn't look at the picture. */
export function Columns({ title, bars, height = 150, every = 1 }: { title: string; bars: Bar[]; height?: number; /** Which names stand below: every one, or every fifth. */ every?: number }) {
  const id = useId(), [over, setOver] = useState<number | null>(null), most = Math.max(...bars.map(({ value }) => value), 0) || 1, shown = over === null ? null : bars[over];
  return <figure aria-labelledby={id} className="relative">
    <figcaption id={id} className="sr-only">{title}</figcaption>
    <p aria-hidden className="num h-6 text-sm">{shown ? <><b>{shown.text}</b> <span className="text-soft">{shown.label}</span></> : <span className="text-soft">Highest: {bars.reduce((top, one) => (one.value > top.value ? one : top), bars[0]!).text}</span>}</p>
    <div aria-hidden className="flex items-end gap-[2px] border-b border-edge" style={{ height }} onPointerLeave={() => setOver(null)}>{bars.map((bar, index) => <div key={bar.key} onPointerEnter={() => setOver(index)} className="flex h-full flex-1 items-end justify-center"><div className={cx("w-full max-w-14 rounded-t-[4px]", over === index ? "bg-ink" : "bg-green")} style={{ height: bar.value > 0 ? `max(3px, ${(bar.value / most) * 100}%)` : 0 }} /></div>)}</div>
    <div aria-hidden className="mt-1.5 flex gap-[2px] text-[12px] text-soft">{bars.map((bar, index) => <span key={bar.key} className="min-w-0 flex-1 text-center whitespace-nowrap">{index % every === 0 ? bar.label : ""}</span>)}</div>
    <table className="sr-only"><caption>{title}</caption><tbody>{bars.map((bar) => <tr key={bar.key}><th scope="row">{bar.label}</th><td>{bar.text}</td></tr>)}</tbody></table>
  </figure>;
}
export function Rows({ title, bars, onPick }: { title: string; bars: (Bar & { tone?: "red" })[]; onPick?: (key: string) => void }) {
  const most = Math.max(...bars.map(({ value }) => value), 0) || 1;
  return <ul aria-label={title} className="grid gap-3">{bars.map(({ key, label, value, text, tone }) => { const inside = <><span className="flex justify-between gap-3"><span className="truncate">{label}</span><span className="num font-semibold whitespace-nowrap">{text}</span></span><span aria-hidden className="mt-1 block h-2 rounded-r-[4px] bg-ground"><span className={cx("block h-full rounded-r-[4px]", tone === "red" ? "bg-red" : "bg-green")} style={{ width: `${Math.max(1.5, (value / most) * 100)}%` }} /></span></>; return <li key={key}>{onPick ? <button type="button" onClick={() => onPick(key)} className="block w-full rounded-sm text-left hover:underline">{inside}</button> : inside}</li>; })}</ul>;
}
