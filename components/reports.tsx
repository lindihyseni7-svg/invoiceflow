"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cents, money } from "@/engine/money";
import type { listDocuments, quality } from "@/server/lists";
import { get, save } from "./api";
import { amount, count, date, fieldTitle, share, today } from "./format";
import { Head, useMe } from "./shell";
import { Bones, Button, cx, Empty, Panel, Trouble, useToast } from "./ui";

function Payments() {
  const me = useMe(), client = useQueryClient(), toast = useToast(), [off, setOff] = useState<string[]>([]), [day, setDay] = useState(today);
  const query = useQuery({ queryKey: ["documents", "unpaid"], queryFn: () => get<Awaited<ReturnType<typeof listDocuments>>>("documents?status=VALIDATED&paid=no&sort=due&size=100") });
  const rows = query.data?.rows.filter(({ currency }) => currency === "EUR") ?? [], others = (query.data?.rows.length ?? 0) - rows.length, chosen = rows.filter(({ id }) => !off.includes(id)), total = money(chosen.reduce((sum, { gross }) => sum + cents(gross ?? "0"), 0n));
  const make = useMutation({ mutationFn: () => save("payments", { ids: chosen.map(({ id }) => id), date: day }), onSuccess: (name) => { void client.invalidateQueries(); setOff([]); toast(`${name} was saved, and the invoices are marked as paid.`); }, onError: (error) => toast(error.message, true) });
  return <Panel title="Payment file for the bank">
    <p className="px-5 pt-4 text-soft">One file with all payments, for the import in online banking (SEPA, pain.001). InvoiceFlow itself never moves money.</p>
    {query.isPending ? <Bones /> : query.isError ? <Trouble error={query.error} /> : rows.length === 0 ? <Empty title="Nothing to pay"><p>Approved invoices in euro appear here until they are paid.</p></Empty> : <>
      <ul className="num mt-3 max-h-90 divide-y divide-line overflow-auto border-y border-line">{rows.map((row) => <li key={row.id}><label className="flex items-center gap-3 px-5 py-2.5 hover:bg-green-pale/40"><input type="checkbox" checked={!off.includes(row.id)} onChange={(event) => setOff(event.target.checked ? off.filter((id) => id !== row.id) : [...off, row.id])} className="size-4.5 accent-green" /><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{row.supplier}</span><span className="block text-[13px] text-soft">{row.number} · due {date(row.due)}</span></span><b className="whitespace-nowrap">{amount(row.gross, "EUR")}</b></label></li>)}</ul>
      <div className="flex flex-wrap items-end justify-between gap-4 p-5"><p><span className="num block text-2xl font-bold">{amount(total, "EUR")}</span><span className="text-sm text-soft">{count(chosen.length, "payment")}{others > 0 && `, ${others} in other currencies are not in here`}</span></p><div className="flex flex-wrap items-end gap-3"><label className="grid gap-1 text-sm font-semibold">Pay on<input type="date" value={day} min={today()} onChange={(event) => setDay(event.target.value)} className="field w-auto font-normal" /></label><Button look="main" disabled={chosen.length === 0 || me.role !== "ADMIN" || !day} busy={make.isPending} onClick={() => make.mutate()}><Download size={18} aria-hidden />Make the file</Button></div></div>
      {me.role !== "ADMIN" ? <p className="px-5 pb-5 text-sm text-soft">Only an admin can make payments.</p> : !me.ownIban && <p className="px-5 pb-5 text-sm">First enter the bank account of your company in the <Link href="/app/settings" className="font-semibold text-green underline">settings</Link>.</p>}
    </>}
  </Panel>;
}

const sources: Record<string, string> = { TEXT: "PDF and Excel with text", PHOTO: "Photos and scans", DATA: "Electronic invoices" };
export function Reports() {
  const toast = useToast(), query = useQuery({ queryKey: ["quality"], queryFn: () => get<Awaited<ReturnType<typeof quality>>>("quality") }), [from, setFrom] = useState(""), [to, setTo] = useState(""), [busy, setBusy] = useState<string>();
  const download = async (format: string) => { setBusy(format); try { toast(`${await save(`export?${new URLSearchParams({ format, status: "VALIDATED", from, to })}`)} was saved.`); } catch (error) { toast((error as Error).message, true); } setBusy(undefined); };
  const table = (name: string, rows: { key: string; title: string; values: number; right: number; more?: string }[]) => <table className="num w-full text-left"><caption className="sr-only">{name}</caption><thead className="text-sm text-soft"><tr><th className="py-2 font-medium">{name}</th><th className="px-3 text-right font-medium">Values</th><th className="text-right font-medium">Read right</th></tr></thead><tbody>{rows.map(({ key, title, values, right, more }) => <tr key={key} className="border-t border-line"><td className="py-2">{title}{more && <span className="block text-[13px] text-soft">{more}</span>}</td><td className="px-3 text-right">{values}</td><td className={cx("text-right font-semibold", values > 4 && right / values < 0.9 && "text-red")}>{share(right, values)}</td></tr>)}</tbody></table>;
  return <div className="wrap pb-12"><Head title="Reports" text="Files for the bank and the accountant, and how well your invoices were read." />
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
      <div className="grid content-start gap-4"><Payments />
        <Panel title="Approved invoices for the accountant"><div className="grid gap-4 p-5"><div className="grid gap-3 sm:grid-cols-2"><label className="grid gap-1 text-sm font-semibold">Written from<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="field font-normal" /></label><label className="grid gap-1 text-sm font-semibold">Written until<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="field font-normal" /></label></div><div className="flex flex-wrap gap-2">{[["xlsx", "Excel"], ["csv", "CSV"], ["pdf", "PDF report"], ["json", "JSON"]].map(([format, name]) => <Button key={format} busy={busy === format} onClick={() => void download(format!)}><Download size={16} aria-hidden />{name}</Button>)}</div><p className="text-sm text-soft">Excel and JSON also hold every line of the invoices.</p></div></Panel>
      </div>
      <Panel title="How well it reads">{query.isPending ? <Bones rows={9} /> : query.isError ? <Trouble error={query.error} /> : query.data.all.documents === 0 ? <Empty title="No numbers yet"><p>They come from the invoices that you approve: what you had to correct was read wrong.</p></Empty> : <div className="grid gap-7 p-5"><p><span className="num block text-5xl font-bold tracking-tighter">{share(query.data.all.right, query.data.all.values)}</span><span className="text-soft">of {query.data.all.values} values in {count(query.data.all.documents, "approved invoice")} were right without a correction. {query.data.untouched} {query.data.untouched === 1 ? "invoice" : "invoices"} needed no change at all.</span></p>
        {table("Value", query.data.fields.map(({ field, values, right, learned }) => ({ key: field, title: fieldTitle[field], values, right, ...(learned > 0 && { more: `${learned} from a place that somebody showed` }) })))}
        {table("Supplier", query.data.bySupplier.map(({ supplier, documents, ...row }) => ({ key: supplier, title: supplier || "Unknown", more: count(documents, "invoice"), ...row })))}
        {table("Kind of file", query.data.bySource.map(({ source, documents, ...row }) => ({ key: source, title: sources[source] ?? source, more: count(documents, "invoice"), ...row })))}
      </div>}</Panel>
    </div>
  </div>;
}
