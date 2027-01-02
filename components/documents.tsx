"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Camera, Check, CircleX, FileUp, Search, SlidersHorizontal, Upload, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, Suspense, use, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from "react";
import { codes } from "@/engine/checks";
import type { listDocuments } from "@/server/lists";
import type { Status } from "@/server/documents";
import { get, save, sendFile } from "./api";
import { amount, count, date, kindTitle, statusTitle } from "./format";
import { Review } from "./review";
import { Head, useMe } from "./shell";
import { Bones, Button, cx, Empty, Pager, Panel, StatusTag, Trouble, useToast } from "./ui";

export function ReviewPage({ id }: { id: string }) { return <Review id={id} me={useMe()} />; }

type Sending = { name: string; state: "waits" | "sends" | "done" | "failed"; message?: string };
const accepts = ".pdf,.png,.jpg,.jpeg,.xlsx,.xml";
/** Takes files from everywhere on the page: dropped, chosen, pasted or from the camera of a phone. */
function useUpload() {
  const client = useQueryClient(), [list, setList] = useState<Sending[]>([]), isBusy = list.some(({ state }) => state === "waits" || state === "sends");
  const add = async (files: File[]) => {
    const some = files.slice(0, 30), from = isBusy ? list.length : 0;
    if (some.length === 0) return;
    setList((all) => [...(isBusy ? all : []), ...some.map(({ name }): Sending => ({ name, state: "waits" }))]);
    const set = (index: number, change: Partial<Sending>) => setList((all) => all.map((one, at) => (at === from + index ? { ...one, ...change } : one)));
    for (const [index, file] of some.entries()) {
      set(index, { state: "sends" });
      try { if (file.size > 10 * 1024 * 1024) throw new Error("This file is larger than 10 MB."); await sendFile(file); set(index, { state: "done" }); } catch (error) { set(index, { state: "failed", message: (error as Error).message }); }
      void client.invalidateQueries({ queryKey: ["documents"] });
    }
    void client.invalidateQueries({ queryKey: ["overview"] });
  };
  return { list, isBusy, add, clear: () => setList([]) };
}

function DropArea({ children, onFiles }: { children: ReactNode; onFiles: (files: File[]) => void }) {
  const [depth, setDepth] = useState(0), hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");
  return <div onDragEnter={(event) => { if (hasFiles(event)) { event.preventDefault(); setDepth(depth + 1); } }} onDragLeave={(event) => { if (hasFiles(event)) setDepth(Math.max(0, depth - 1)); }} onDragOver={(event) => { if (hasFiles(event)) event.preventDefault(); }} onDrop={(event) => { if (!hasFiles(event)) return; event.preventDefault(); setDepth(0); onFiles([...event.dataTransfer.files]); }} className="relative min-h-[calc(100dvh-60px)]">
    {children}
    {depth > 0 && <div className="pointer-events-none fixed inset-3 top-18 z-40 grid place-items-center rounded-lg border-4 border-dashed border-green bg-green-pale/95 text-2xl font-bold text-green-deep"><span className="grid justify-items-center gap-3"><FileUp size={48} aria-hidden />Drop the invoices here</span></div>}
  </div>;
}

const Uploads = createContext<ReturnType<typeof useUpload> | null>(null);
/** Files can be dropped or pasted anywhere on a page inside of it. */
export function UploadArea({ children }: { children: ReactNode }) {
  const upload = useUpload(), canEdit = useMe().role !== "VIEWER";
  useEffect(() => { const paste = (event: ClipboardEvent) => { const list = [...(event.clipboardData?.files ?? [])]; if (list.length > 0 && canEdit) void upload.add(list); }; addEventListener("paste", paste); return () => removeEventListener("paste", paste); });
  return <Uploads value={upload}><DropArea onFiles={(list) => { if (canEdit) void upload.add(list); }}>{children}</DropArea></Uploads>;
}
/** The first thing on the page: where invoices go in. */
export function UploadZone() {
  const upload = use(Uploads)!, canEdit = useMe().role !== "VIEWER", path = usePathname(), files = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null);
  const chosen = (event: ChangeEvent<HTMLInputElement>) => { void upload.add([...(event.target.files ?? [])]); event.target.value = ""; };
  return canEdit && <><section aria-label="Upload" className="mb-4 grid justify-items-center gap-4 rounded-lg border-2 border-dashed border-edge bg-paper px-5 py-8 text-center md:py-10">
    <div><h2 className="text-xl font-bold"><span className="max-md:hidden">Drop invoices here</span><span className="md:hidden">Add invoices</span></h2><p className="mt-1 text-sm text-soft">PDF, photo, scan, Excel or e-invoice. Up to 30 files at once, 10 MB each.</p></div>
    <div className="flex flex-wrap justify-center gap-2"><Button look="main" className="min-h-12 px-6 text-base" onClick={() => files.current?.click()}><Upload size={19} aria-hidden />Choose files</Button><Button className="min-h-12 px-5 text-base md:hidden" onClick={() => camera.current?.click()}><Camera size={19} aria-hidden />Take a photo</Button></div>
    <input ref={files} type="file" multiple accept={accepts} aria-label="Choose invoices" className="hidden" onChange={chosen} /><input ref={camera} type="file" accept="image/jpeg,image/png" capture="environment" aria-label="Photo of an invoice" className="hidden" onChange={chosen} />
  </section>
    {upload.list.length > 0 && <Panel className="mb-4"><div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5"><p role="status" className="font-bold">{upload.isBusy ? `Uploading ${upload.list.filter(({ state }) => state === "done" || state === "failed").length + 1} of ${upload.list.length}` : count(upload.list.filter(({ state }) => state === "done").length, "invoice was", "invoices were").replace(/$/, " uploaded")}</p>{!upload.isBusy && path !== "/app/documents" && upload.list.some(({ state }) => state === "done") && <Link href="/app/documents" className="ml-auto font-semibold text-green underline">See them</Link>}{!upload.isBusy && <Button look="quiet" small aria-label="Close this list" onClick={upload.clear}><X size={16} aria-hidden /></Button>}</div><ul className="max-h-52 overflow-auto px-4 py-2 text-sm">{upload.list.map(({ name, state, message }, index) => <li key={index} className="flex items-center gap-2 py-1">{state === "done" ? <Check size={16} className="shrink-0 text-green" aria-label="Uploaded" /> : state === "failed" ? <CircleX size={16} className="shrink-0 text-red" aria-label="Failed" /> : <span className={cx("size-4 shrink-0 rounded-full border-2 border-edge", state === "sends" && "animate-spin border-t-transparent")} />}<span className="truncate">{name}</span>{message && <span className="text-red">{message}</span>}</li>)}</ul></Panel>}</>;
}

const tabs: (Status | "")[] = ["", "NEEDS_REVIEW", "VALIDATED", "REJECTED", "FAILED"];
type List = Awaited<ReturnType<typeof listDocuments>>;
export function Documents() { return <Suspense><DocumentList /></Suspense>; }

function DocumentList() {
  const toast = useToast(), router = useRouter(), path = usePathname(), params = useSearchParams(), [isFiltering, setFiltering] = useState(false), set = ["problem", "from", "to", "sort"].filter((name) => params.has(name)).length;
  // The filter lives in the address, so it survives a reload and can be sent to somebody.
  const read = (name: string) => params.get(name) ?? "", page = Number(read("page")) || 1, [text, setText] = useState(read("q"));
  const go = (changes: Record<string, string>) => { const next = new URLSearchParams(params); next.delete("page"); for (const [name, value] of Object.entries(changes)) if (value) next.set(name, value); else next.delete(name); router.replace(`${path}${next.size > 0 ? `?${next}` : ""}`, { scroll: false }); };
  useEffect(() => { if (text === (params.get("q") ?? "")) return; const timer = setTimeout(() => go({ q: text }), 300); return () => clearTimeout(timer); });
  const query = useQuery({ queryKey: ["documents", params.toString()], queryFn: () => get<List>(`documents?${params}`), placeholderData: keepPreviousData, refetchInterval: ({ state }) => ((state.data?.counts.UPLOADED ?? 0) + (state.data?.counts.PROCESSING ?? 0) > 0 ? 1500 : false) });
  const counts = query.data?.counts ?? {}, all = Object.values(counts).reduce((sum, one) => sum + one, 0), reading = (counts.UPLOADED ?? 0) + (counts.PROCESSING ?? 0), hasFilter = [...params.keys()].some((name) => name !== "page" && name !== "sort");
  const exportAs = (format: string) => save(`export?${new URLSearchParams([...params, ["format", format]])}`).then((name) => toast(`${name} was saved.`)).catch((error: Error) => toast(error.message, true));

  return <UploadArea><div className="wrap pb-12">
    <Head title="Documents" text="Every invoice that came in. Open one to check it.">
      <select aria-label="Export this list" value="" onChange={(event) => void exportAs(event.target.value)} className="field w-auto font-semibold max-sm:order-last"><option value="" disabled>Export</option><option value="csv">CSV</option><option value="xlsx">Excel</option><option value="json">JSON</option><option value="pdf">PDF report</option></select>
    </Head>
    <UploadZone />
    <Panel>
      <div className="flex flex-wrap items-center gap-x-1 border-b border-line px-3"><div role="group" aria-label="Status" className="flex min-w-0 overflow-x-auto">{tabs.map((status) => { const isOn = read("status") === status, number = status ? (counts[status] ?? 0) : all; return <button key={status} type="button" aria-pressed={isOn} onClick={() => go({ status })} className={cx("-mb-px flex items-center gap-1.5 border-b-3 px-3 py-3 font-semibold whitespace-nowrap", isOn ? "border-green" : "border-transparent text-soft hover:text-ink")}>{status ? statusTitle[status] : "All"}<span className="num text-[13px] font-medium text-soft">{number}</span></button>; })}</div>{reading > 0 && <span role="status" className="ml-auto flex items-center gap-2 px-2 py-2 text-sm text-soft"><span className="size-3.5 animate-spin rounded-full border-2 border-green border-t-transparent" aria-hidden />Reading {reading}</span>}</div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-line p-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_190px_160px_160px_180px]">
        <div className="relative sm:max-lg:col-span-2"><Search size={17} aria-hidden className="absolute top-3 left-3 text-soft" /><input type="search" aria-label="Search" placeholder="Supplier, number, file or total" value={text} onChange={(event) => setText(event.target.value)} className="field pl-9.5" /></div><Button className="sm:hidden" aria-expanded={isFiltering} aria-controls="filters" onClick={() => setFiltering(!isFiltering)}><SlidersHorizontal size={17} aria-hidden />Filter{set > 0 && ` (${set})`}</Button>
        <div id="filters" className={cx("col-span-2 grid-cols-2 gap-2 sm:contents", isFiltering ? "grid" : "hidden")}><select aria-label="Problem" value={read("problem")} onChange={(event) => go({ problem: event.target.value })} className="field"><option value="">Every check</option><option value="ANY">With something to check</option>{Object.entries(codes).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select>
        <input type="date" aria-label="Written from" title="Written from" value={read("from")} onChange={(event) => go({ from: event.target.value })} className="field" /><input type="date" aria-label="Written until" title="Written until" value={read("to")} onChange={(event) => go({ to: event.target.value })} className="field" />
        <select aria-label="Order" value={read("sort") || "new"} onChange={(event) => go({ sort: event.target.value === "new" ? "" : event.target.value })} className="field"><option value="new">Newest first</option><option value="old">Oldest first</option><option value="due">Due first</option><option value="gross">Largest first</option><option value="supplier">By supplier</option></select></div>
      </div>
      {query.isPending ? <Bones rows={8} /> : query.isError ? <Trouble error={query.error} retry={() => void query.refetch()} /> : query.data.rows.length === 0 ? hasFilter ? <Empty title="Nothing fits to this filter"><Button className="mt-2" onClick={() => { setText(""); router.replace(path); }}>Show everything</Button></Empty> : <Empty title="No invoices yet"><p>Drop PDFs, photos, Excel files or electronic invoices anywhere on this page. If you have none at hand, <a className="font-semibold text-green underline" href="/api/samples" download>download some made-up ones</a>.</p></Empty> : <ul className={cx("divide-y divide-line", query.isPlaceholderData && "opacity-60")}>{query.data.rows.map((row) => <Row key={row.id} row={row} />)}</ul>}
      {query.data && <Pager page={page} size={query.data.size} count={query.data.count} onPage={(next) => { go({}); router.replace(`${path}?${new URLSearchParams([...[...params].filter(([name]) => name !== "page"), ["page", String(next)]])}`); }} />}
    </Panel>
  </div></UploadArea>;
}

function Row({ row }: { row: List["rows"][number] }) {
  return <li><Link href={`/app/documents/${row.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-green-pale/40 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_130px_150px_150px_110px]">
    <span className="min-w-0"><span className="block truncate font-semibold">{row.supplier ?? row.name}</span><span className="block truncate text-[13px] text-soft">{row.name} · {kindTitle[row.kind]}{(row.pages ?? 1) > 1 && ` · ${row.pages} pages`}</span></span>
    <span className="num truncate max-lg:order-3 max-lg:text-sm max-lg:text-soft">{row.number ?? "–"}<span className="lg:hidden"> · {date(row.issued)}</span></span>
    <span className="num text-sm text-soft max-lg:hidden">{date(row.issued)}</span>
    <span className="num text-right font-semibold max-lg:order-1">{amount(row.gross, row.currency)}</span>
    <span className="flex items-center gap-1.5 text-sm max-lg:order-5">{row.status === "NEEDS_REVIEW" && (row.errors > 0 ? <span className="flex items-center gap-1.5 font-semibold text-red"><CircleX size={16} aria-hidden />{count(row.errors, "problem")}</span> : row.warnings > 0 ? <span className="flex items-center gap-1.5 font-semibold text-amber"><AlertTriangle size={16} aria-hidden />Have a look</span> : <span className="flex items-center gap-1.5 text-green-deep"><Check size={16} aria-hidden />Adds up</span>)}{row.status === "VALIDATED" && <span className="text-soft">{row.paidAt ? "Paid" : row.due ? `Due ${date(row.due)}` : ""}</span>}</span>
    <span className="max-lg:order-4 max-lg:justify-self-end"><StatusTag status={row.status} /></span>
  </Link></li>;
}
