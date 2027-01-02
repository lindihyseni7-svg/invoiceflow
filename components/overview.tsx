"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Check, CircleX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { codes, type Code } from "@/engine/checks";
import type { listDocuments, overview } from "@/server/lists";
import { get } from "./api";
import { Columns, Rows } from "./charts";
import { UploadArea, UploadZone } from "./documents";
import { amount, count, date, month, today } from "./format";
import { Head, useMe } from "./shell";
import { Bones, ButtonLink, cx, Empty, Panel, Trouble } from "./ui";

type Data = Awaited<ReturnType<typeof overview>>;
const lastMonths = () => Array.from({ length: 6 }, (_, index) => { const day = new Date(); return new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth() - 5 + index, 1)).toISOString().slice(0, 7); });

export function Overview() { return <UploadArea><Today /></UploadArea>; }

function Today() {
  const me = useMe(), router = useRouter(), query = useQuery({ queryKey: ["overview"], queryFn: () => get<Data>("overview"), refetchInterval: 30_000 });
  const open = useQuery({ queryKey: ["documents", "open"], queryFn: () => get<Awaited<ReturnType<typeof listDocuments>>>("documents?status=NEEDS_REVIEW&sort=old&size=11") });
  if (query.isPending) return <div className="wrap"><Head title="Overview" /><Panel><Bones rows={8} /></Panel></div>;
  if (query.isError) return <div className="wrap"><Head title="Overview" /><Trouble error={query.error} retry={() => void query.refetch()} /></div>;
  const { counts, days, months, problems, categories, due, records, duplicates } = query.data, all = Object.values(counts).reduce((sum, one) => sum + one, 0), waiting = counts.NEEDS_REVIEW ?? 0;
  const currencies = [...new Set(months.map(({ currency }) => currency))].sort((a, b) => (a === "EUR" ? -1 : b === "EUR" ? 1 : a.localeCompare(b)));
  if (all === 0) return <div className="wrap"><Head title="Overview" /><UploadZone /><Panel><Empty title={`Welcome, ${me.name}`}><p>Upload the first invoice, and its numbers are read and checked. With the first approval its supplier and bank account are remembered.</p><p className="mt-3">None at hand? <a className="font-semibold text-green underline" href="/api/samples" download>Download some made-up ones</a>.</p></Empty></Panel></div>;
  const facts: [string, number, string, boolean?][] = [["Documents", all, "/app/documents"], ["Approved", counts.VALIDATED ?? 0, "/app/documents?status=VALIDATED"], ["Rejected", counts.REJECTED ?? 0, "/app/documents?status=REJECTED"], ["Failed", counts.FAILED ?? 0, "/app/documents?status=FAILED", true], ["Duplicates found", duplicates, "/app/documents?problem=DUPLICATE", true]];
  return <div className="wrap pb-12"><Head title="Overview" text="Add new invoices, and see what needs you today." /><UploadZone />
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
      <Panel>
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line px-5 py-5"><div><p className="num text-6xl leading-none font-bold tracking-tighter">{waiting}</p><p className="mt-2 text-lg">{waiting === 1 ? "invoice waits" : "invoices wait"} for a decision</p></div>{open.data?.rows[0] && <ButtonLink href={`/app/documents/${open.data.rows[0].id}`} look="dark">Start with the oldest<ArrowRight size={18} aria-hidden /></ButtonLink>}</div>
        {open.isPending ? <Bones /> : waiting === 0 ? <Empty title="All done"><p>New invoices appear here as soon as they are read.</p></Empty> : <ul className="divide-y divide-line">{open.data?.rows.map((row) => <li key={row.id}><Link href={`/app/documents/${row.id}`} className="grid grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-3 px-5 py-2.5 hover:bg-green-pale/40">{row.errors > 0 ? <CircleX size={18} className="text-red" aria-hidden /> : row.warnings > 0 ? <span aria-hidden className="mx-auto size-2.5 rounded-full bg-[#c98a00]" /> : <Check size={18} className="text-green" aria-hidden />}<span className="min-w-0 leading-tight"><b className="block truncate font-semibold">{row.supplier ?? row.name}</b><span className="num block truncate text-[13px] text-soft">{row.number ?? "No number"}</span></span><span className="text-right leading-tight"><span className="num block font-semibold">{amount(row.gross, row.currency)}</span><span className={cx("text-[13px]", row.errors > 0 ? "text-red" : row.warnings > 0 ? "text-amber" : "text-soft")}>{row.errors > 0 ? count(row.errors, "problem") : row.warnings > 0 ? "Have a look" : "Adds up"}</span></span></Link></li>)}</ul>}
        {waiting > 11 && <Link href="/app/documents?status=NEEDS_REVIEW" className="block border-t border-line px-5 py-3 font-semibold text-green hover:underline">All {waiting}</Link>}
      </Panel>
      <div className="grid content-start gap-4">
        <Panel title="What has to be looked at"><div className="p-5">{problems.length === 0 ? <p className="text-soft">Nothing. All open invoices add up.</p> : <Rows title="Open problems" onPick={(code) => router.push(`/app/documents?status=NEEDS_REVIEW&problem=${code}`)} bars={problems.map(({ code, count: number }) => ({ key: code, label: codes[code as Code] ?? code, value: number, text: String(number), ...(code !== "UNSURE" && code !== "UNUSUAL" && { tone: "red" as const }) }))} />}</div></Panel>
        <Panel title="Next payments" action={<Link href="/app/reports" className="text-sm font-semibold text-green hover:underline">Make a payment file</Link>}>{due.length === 0 ? <p className="p-5 text-soft">Nothing is waiting to be paid.</p> : <ul className="num divide-y divide-line">{due.map((row) => <li key={row.id}><Link href={`/app/documents/${row.id}`} className="flex items-center justify-between gap-3 px-5 py-2.5 hover:bg-green-pale/40"><span className="min-w-0"><span className="block truncate">{row.supplier}</span><span className={cx("block text-[13px]", row.due < today() ? "font-semibold text-red" : "text-soft")}>{row.due < today() ? "Was due" : "Due"} {date(row.due)}</span></span><b className="whitespace-nowrap">{amount(row.gross, row.currency)}</b></Link></li>)}</ul>}</Panel>
      </div>
    </div>
    <dl className="my-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3 lg:grid-cols-6">{facts.map(([name, value, href, isBad]) => <div key={name} className="bg-paper px-4 py-3"><dt className="text-sm text-soft">{name}</dt><dd><Link href={href} className={cx("num text-2xl font-bold hover:underline", isBad && value > 0 && "text-red")}>{value}</Link></dd></div>)}<div className="bg-paper px-4 py-3"><dt className="text-sm text-soft">Lines read</dt><dd className="num text-2xl font-bold">{records}</dd></div></dl>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2">
      <Panel title="Documents per day"><div className="p-5"><Columns title="Documents per day in the last 30 days" every={5} bars={days.map(({ day, count: number }) => ({ key: day, label: date(day).slice(0, -5), value: number, text: count(number, "document") }))} /></div></Panel>
      {currencies.map((currency) => <Panel key={currency} title={`Approved per month, ${currency}`}><div className="p-5"><Columns title={`Approved invoices per month in ${currency}`} bars={lastMonths().map((one) => { const value = months.find((row) => row.month === one && row.currency === currency)?.gross ?? "0.00"; return { key: one, label: month(one), value: Number(value), text: amount(value, currency) }; })} /></div></Panel>)}
      <Panel title="What it was spent on"><div className="grid gap-6 p-5">{categories.length === 0 ? <p className="text-soft">Give your invoices a category, and the sums appear here.</p> : [...Map.groupBy(categories, ({ currency }) => currency)].map(([currency, list]) => <Rows key={currency} title={`Categories in ${currency}`} bars={list.slice(0, 7).map(({ category, gross }) => ({ key: category, label: category, value: Number(gross), text: amount(gross, currency) }))} />)}</div></Panel>
    </div>
  </div>;
}
