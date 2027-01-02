"use client";

import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Check, CircleX, Crosshair, Download, GraduationCap, Plus, RotateCcw, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { isIban, writeIban } from "@/engine/bank";
import type { Box, FieldName, Line } from "@/engine/types";
import type { getDocument } from "@/server/lists";
import { call, get, Refused, save, type Me } from "./api";
import { OrderMatch } from "./match";
import { amount, count, date, fieldTitle, kindTitle, methodTitle, size, time } from "./format";
import { PaperView, type Mark } from "./paper";
import { Bones, Button, ButtonLink, cx, Dialog, Field, StatusTag, Trouble, useToast } from "./ui";

export type Doc = Awaited<ReturnType<typeof getDocument>>;
type Value = NonNullable<Doc["fields"][FieldName]>;
const groups: [string, FieldName[]][] = [["Supplier", ["supplierName", "supplierAddress", "supplierTaxId", "iban"]], ["Invoice", ["number", "issued", "due", "reference"]], ["Amounts", ["net", "tax", "gross", "currency"]]];
export const categories = ["Office", "Software", "Transport", "Tools", "Kitchen", "Printing", "Rent", "Goods", "Services", "Other"];
const shown = (name: FieldName, value: string | undefined) => (!value ? "" : name === "iban" && isIban(value) ? writeIban(value) : value);

/** One value. It is saved when the person leaves the field, and then everything is checked again. */
function ValueRow({ name, value, problems, isOpen, isTaught, isActive, isAsking, onFocus, onAsk, onSave }: { name: FieldName; value: Value | undefined; problems: Doc["checks"]; isOpen: boolean; isTaught: boolean; isActive: boolean; isAsking: boolean; onFocus: () => void; onAsk: () => void; onSave: (value: string) => Promise<unknown> }) {
  const start = shown(name, value?.value), [text, setText] = useState(start), [error, setError] = useState<string>();
  const id = `value-${name}`, isBad = problems.some(({ level }) => level === "ERROR") || error !== undefined, sure = value?.sure ?? 0;
  const leave = async () => { if (text.trim() === start) { setText(start); setError(undefined); return; } try { await onSave(text); setError(undefined); } catch (problem) { setError(problem instanceof Refused ? (problem.fields[name] ?? problem.message) : "This was not saved."); } };
  return <div className={cx("grid grid-cols-1 gap-1 rounded-md border-l-3 px-3 py-[3px]", isActive ? "border-green bg-green-pale/60" : isBad ? "border-red" : problems.length > 0 ? "border-[#c98a00]" : "border-transparent")}>
    <div className="flex items-center gap-2 sm:gap-3">
      <label htmlFor={id} className="w-24 sm:w-27 shrink-0 text-sm text-soft">{fieldTitle[name]}</label>
      <input id={id} value={text} disabled={!isOpen} onChange={(event) => setText(event.target.value)} onFocus={onFocus} onBlur={() => void leave()} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setText(start); }} aria-invalid={isBad || undefined} aria-describedby={problems.length > 0 || error ? `${id}-note` : undefined} placeholder={isOpen ? "Not found" : "–"} className={cx("num min-h-9 min-w-0 flex-1 rounded-md border bg-paper px-2.5 font-semibold placeholder:font-normal placeholder:text-soft disabled:border-transparent disabled:bg-transparent", isBad ? "border-red" : "border-line hover:border-edge")} />
      <span title={value ? `${methodTitle[value.method!]}${value.label ? ` (“${value.label}”)` : ""}. ${Math.round(sure * 100)}% sure.` : undefined} className={cx("num w-9 shrink-0 text-right text-[13px] max-sm:hidden", !value ? "text-soft" : sure < 0.6 ? "font-bold text-amber" : "text-soft")}>{!value ? "" : value.method === "PERSON" ? <Check size={15} className="ml-auto text-green" aria-label="Entered by a person" /> : <><span className="sr-only">Certainty </span>{Math.round(sure * 100)}%</>}</span>
      {isOpen && <button type="button" aria-pressed={isAsking} aria-label={`Show ${fieldTitle[name].toLowerCase()} on the paper`} title="Show the right place on the paper" onClick={onAsk} className={cx("shrink-0 rounded-md p-2", isAsking ? "bg-ink text-white" : "text-soft hover:bg-ground hover:text-ink")}>{isTaught ? <GraduationCap size={16} aria-hidden /> : <Crosshair size={16} aria-hidden />}</button>}
    </div>
    {(problems.length > 0 || error) && <div id={`${id}-note`} className="grid gap-0.5 sm:pl-30 text-[13px]">{error && <p className="text-red">{error}</p>}{problems.map(({ message, level }) => <p key={message} className={level === "ERROR" ? "text-red" : "text-amber"}>{message}</p>)}</div>}
  </div>;
}

type Draft = Omit<Line, "box">;
const emptyLine: Draft = { description: "", quantity: null, unitPrice: null, taxRate: null, amount: null };
function LineDialog({ lines, onClose, onSave }: { lines: Line[]; onClose: () => void; onSave: (lines: Draft[]) => Promise<unknown> }) {
  const [list, setList] = useState<Draft[]>(() => (lines.length > 0 ? lines.map(({ box: _, ...line }) => line) : [emptyLine])), [error, setError] = useState<string>(), [isBusy, setBusy] = useState(false);
  const set = (index: number, change: Partial<Draft>) => setList(list.map((line, at) => (at === index ? { ...line, ...change } : line)));
  const cells: [keyof Draft, string, string][] = [["quantity", "Quantity", "w-20"], ["unitPrice", "Unit price", "w-24"], ["taxRate", "Tax %", "w-16"], ["amount", "Amount", "w-26"]];
  return <Dialog title="Lines of the invoice" wide onClose={onClose}><form className="grid gap-4" onSubmit={async (event) => { event.preventDefault(); setBusy(true); try { await onSave(list.filter((line) => line.description || line.amount).map((line) => ({ ...line, amount: line.amount && /^-?\d+(\.\d)?$/.test(line.amount) ? Number(line.amount).toFixed(2) : line.amount }))); onClose(); } catch (problem) { setError((problem as Error).message); setBusy(false); } }}>
    <div className="max-h-[52vh] overflow-auto"><table className="w-full min-w-140 text-left"><thead className="sticky top-0 bg-paper text-sm"><tr><th className="p-1 font-semibold">Description</th>{cells.map(([key, name]) => <th key={key} className="p-1 text-right font-semibold">{name}</th>)}<th><span className="sr-only">Remove</span></th></tr></thead><tbody>{list.map((line, index) => <tr key={index}><td className="p-1"><input aria-label={`Description of line ${index + 1}`} className="field" value={line.description} onChange={(event) => set(index, { description: event.target.value })} /></td>{cells.map(([key, name, width]) => <td key={key} className="p-1"><input aria-label={`${name} of line ${index + 1}`} inputMode="decimal" className={cx("field num ml-auto text-right", width)} value={line[key] ?? ""} onChange={(event) => set(index, { [key]: event.target.value.trim().replace(",", ".") || null })} /></td>)}<td><button type="button" aria-label={`Remove line ${index + 1}`} onClick={() => setList(list.filter((_, at) => at !== index))} className="rounded-md p-2 text-soft hover:bg-ground hover:text-red"><X size={16} aria-hidden /></button></td></tr>)}</tbody></table></div>
    {error && <p role="alert" className="text-sm text-red">{error}</p>}
    <div className="flex justify-between gap-3"><Button onClick={() => setList([...list, emptyLine])}><Plus size={16} aria-hidden />Line</Button><Button type="submit" look="main" busy={isBusy}>Save lines</Button></div>
  </form></Dialog>;
}

function DecideDialog({ document, me, decision, onClose, onDecide }: { document: Doc; me: Me; decision: "APPROVE" | "REJECT"; onClose: () => void; onDecide: (input: { reason: string; acceptIban: boolean }) => Promise<unknown> }) {
  const [problem, setProblem] = useState<Refused>(), [isBusy, setBusy] = useState(false), errors = document.checks.filter(({ level }) => level === "ERROR"), isChanged = errors.some(({ code }) => code === "IBAN_CHANGED"), isApproval = decision === "APPROVE";
  const submit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const form = new FormData(event.currentTarget); setBusy(true); try { await onDecide({ reason: String(form.get("reason")), acceptIban: form.get("iban") === "on" }); } catch (error) { setProblem(error as Refused); setBusy(false); } };
  return <Dialog title={isApproval ? "Approve with problems?" : "Reject this invoice?"} onClose={onClose}><form className="grid gap-4" onSubmit={(event) => void submit(event)}>
    {isApproval && <ul className="grid gap-2 rounded-md bg-red-pale p-3 text-sm text-red">{errors.map(({ message }) => <li key={message} className="flex gap-2"><CircleX size={16} className="mt-0.5 shrink-0" aria-hidden />{message}</li>)}</ul>}
    {isApproval && isChanged && (me.role === "ADMIN" ? <label className="flex items-start gap-3 rounded-md border border-edge p-3"><input type="checkbox" name="iban" className="mt-1 size-4 accent-green" /><span><b className="block">I asked the supplier</b><span className="text-sm text-soft">From now on this is the right account: <span className="num">{writeIban(document.fields.iban?.value ?? "")}</span></span></span></label> : <p className="text-sm">Only an admin can accept another bank account.</p>)}
    {problem?.fields.acceptIban && <p className="text-sm text-red">{problem.fields.acceptIban}</p>}
    <Field label={isApproval ? "Why is it right anyway?" : "Why?"} error={problem?.fields.reason}>{(props) => <textarea {...props} name="reason" rows={3} maxLength={300} className="field" />}</Field>
    {problem && Object.keys(problem.fields).length === 0 && <p role="alert" className="text-sm text-red">{problem.message}</p>}
    <div className="flex justify-end gap-3"><Button onClick={onClose}>Cancel</Button><Button type="submit" look={isApproval ? "main" : "danger"} busy={isBusy}>{isApproval ? "Approve anyway" : "Reject"}</Button></div>
  </form></Dialog>;
}

const Note = ({ children }: { children: ReactNode }) => <div className="grid flex-1 place-items-center p-8 text-center text-soft"><div className="max-w-sm">{children}</div></div>;

export function Review({ id, me }: { id: string; me: Me }) {
  const client = useQueryClient(), router = useRouter(), toast = useToast(), key = ["document", id];
  const query = useQuery({ queryKey: key, queryFn: () => get<Doc>(`documents/${id}`), refetchInterval: ({ state }) => (state.data?.status === "UPLOADED" || state.data?.status === "PROCESSING" ? 1200 : false) });
  const [active, setActive] = useState<string | null>(null), [asking, setAsking] = useState<FieldName | null>(null), [tab, setTab] = useState<"values" | "lines" | "order" | "history">("values"), [dialog, setDialog] = useState<"APPROVE" | "REJECT" | "LINES" | "DELETE" | null>(null), [side, setSide] = useState<"paper" | "values">("values");
  const keep = (document: Doc) => { client.setQueryData(key, document); for (const name of ["documents", "overview", "suppliers", "orders", "order"]) void client.invalidateQueries({ queryKey: [name] }); };
  const again = (error: Error) => { if (error instanceof Refused && error.status === 409) void client.invalidateQueries({ queryKey: key }); };
  const version = () => client.getQueryData<Doc>(key)!.version;
  // One after the other, so every change knows the version that the one before made.
  const patch = useMutation({ mutationKey: ["patch", id], scope: { id }, mutationFn: (change: object) => call<Doc>("PATCH", `documents/${id}`, { version: version(), ...change }), onSuccess: (next) => { const before = client.getQueryData<Doc>(key)!.checks.length; keep(next); toast(next.checks.length < before ? "Saved. That solved a problem." : "Saved and checked again."); }, onError: again });
  const teach = useMutation({ scope: { id }, mutationFn: ({ field, box }: { field: FieldName; box: Box }) => call<{ value: string; isLearned: boolean; fixed: number; document: Doc }>("POST", `documents/${id}/teach`, { version: version(), field, box: { page: box.page, x: box.x, y: box.y, w: box.w, h: box.h } }), onSuccess: ({ isLearned, fixed, document }, { field }) => { keep(document); setAsking(null); setActive(field); void client.invalidateQueries({ queryKey: ["document"] }); toast(isLearned ? `Learned for this supplier.${fixed > 0 ? ` ${count(fixed, "other invoice was", "other invoices were")} corrected too.` : " The next invoice is read from the same place."}` : "Taken from the paper."); }, onError: (error) => { again(error); toast(error.message, true); } });
  const match = useMutation({ scope: { id }, mutationFn: ({ path, body }: { path: "order" | "same"; body: object }) => call<Doc>("POST", `documents/${id}/${path}`, { version: version(), ...body }), onSuccess: (next, { path }) => { keep(next); toast(path === "same" ? "Remembered for this supplier." : next.order ? `Compared with order ${next.order.number}.` : next.orderByPerson ? "Noted: there was no order." : "No order has this number."); }, onError: (error) => { again(error); toast(error.message, true); } });
  const decide = useMutation({ scope: { id }, mutationFn: (input: { decision: "APPROVE" | "REJECT" | "REOPEN"; reason?: string; acceptIban?: boolean }) => call<Doc>("POST", `documents/${id}/decide`, { version: version(), ...input }), onSuccess: (next, { decision }) => { keep(next); setDialog(null); if (decision === "REOPEN") { toast("Open again."); return; } toast(`${decision === "APPROVE" ? "Approved" : "Rejected"}.${next.nextId ? " Here is the next one." : " That was the last one."}`); router.push(next.nextId ? `/app/documents/${next.nextId}` : "/app/documents"); }, onError: again });
  const remove = useMutation({ mutationFn: () => call("DELETE", `documents/${id}`), onSuccess: () => { void client.invalidateQueries({ queryKey: ["documents"] }); toast("Deleted."); router.push("/app/documents"); }, onError: (error) => toast(error.message, true) });
  const reread = useMutation({ mutationFn: () => call("POST", `documents/${id}/read`), onSuccess: () => client.invalidateQueries({ queryKey: key }), onError: (error) => toast(error.message, true) });
  const saving = useIsMutating({ mutationKey: ["patch", id] }) > 0;

  if (query.isPending) return <div className="wrap py-6"><Bones rows={8} /></div>;
  if (query.isError) return <div className="wrap py-6"><Trouble error={query.error} retry={() => void query.refetch()} /><ButtonLink href="/app/documents">All documents</ButtonLink></div>;
  const doc = query.data, errors = doc.checks.filter(({ level }) => level === "ERROR"), isOpen = doc.status === "NEEDS_REVIEW" && me.role !== "VIEWER", isWaiting = doc.status === "UPLOADED" || doc.status === "PROCESSING", canPoint = isOpen && (doc.paper?.words.length ?? 0) > 0;
  const toneOf = (name: FieldName, sure: number): Mark["tone"] => (errors.some(({ field }) => field === name) ? "bad" : sure < 0.6 ? "unsure" : "ok");
  const marks: Mark[] = tab === "lines" || tab === "order" ? doc.lines.flatMap(({ box, description }, index): Mark[] => (box ? [{ key: `line-${index}`, box, tone: errors.some(({ line }) => line === index) ? "bad" : "ok", title: description }] : [])) : (Object.entries(doc.fields) as [FieldName, Value][]).flatMap(([name, { box, sure }]) => (box ? [{ key: name, box, tone: toneOf(name, sure ?? 1), title: fieldTitle[name] }] : []));
  const approve = () => { if (errors.length > 0) setDialog("APPROVE"); else decide.mutate({ decision: "APPROVE" }, { onError: (error) => toast(error.message, true) }); };
  const choose = (name: string) => { setActive(name); setSide("values"); if (!name.startsWith("line-")) document.getElementById(`value-${name}`)?.focus({ preventScroll: false }); };

  return <div className="flex min-h-0 flex-col lg:h-[calc(100dvh-60px)]">
    <header className="border-b border-line bg-paper px-4 py-2.5 md:px-6"><div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Link href="/app/documents" aria-label="All documents" className="-ml-2 rounded-md p-2 hover:bg-ground"><ArrowLeft size={18} aria-hidden /></Link>
      <div className="min-w-0 flex-1"><h1 className="truncate text-lg leading-tight font-bold">{doc.fields.supplierName?.value ?? doc.name}{doc.fields.number && <span className="font-medium text-soft"> {doc.fields.number.value}</span>}</h1><p className="truncate text-[13px] text-soft">{doc.name} · {kindTitle[doc.kind]} · {size(doc.size)}{doc.readMs !== null && ` · read in ${(doc.readMs / 1000).toFixed(1)} s`}</p></div>
      <StatusTag status={doc.status} />
      <div className="flex gap-1"><Button look="quiet" small aria-label="Download the file" title="Download the file" onClick={() => save(`documents/${id}/file`).catch((error: Error) => toast(error.message, true))}><Download size={17} aria-hidden /></Button>{me.role !== "VIEWER" && <Button look="quiet" small aria-label="Delete" title="Delete" onClick={() => setDialog("DELETE")}><Trash2 size={17} aria-hidden /></Button>}</div>
    </div></header>

    {doc.paper && doc.paper.pages.length > 0 && <div role="group" aria-label="What to show" className="grid grid-cols-2 border-b border-line bg-paper lg:hidden">{(["paper", "values"] as const).map((one) => <button key={one} type="button" aria-pressed={side === one} onClick={() => setSide(one)} className={cx("border-b-2 py-2.5 font-semibold", side === one ? "border-green" : "border-transparent text-soft")}>{one === "paper" ? "Paper" : "Values"}</button>)}</div>}

    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1.15fr)_minmax(430px,1fr)]">
      <div className={cx("min-h-0 min-w-0 border-line max-lg:h-[calc(100dvh-240px)] lg:flex lg:border-r", side === "paper" ? "flex" : "max-lg:hidden", "flex-col")}>
        {isWaiting ? <Note><p role="status" className="text-lg font-bold text-ink">{doc.status === "UPLOADED" ? "Waiting for its turn…" : "Reading…"}</p><p>{doc.kind === "IMAGE" ? "A photo takes longer than a PDF, on a small server up to a minute." : "This takes a moment."}</p></Note>
          : doc.status === "FAILED" ? <Note><p className="text-lg font-bold text-ink">This could not be read</p><p>{doc.problem}</p>{me.role !== "VIEWER" && <Button className="mt-4" busy={reread.isPending} onClick={() => reread.mutate()}><RotateCcw size={16} aria-hidden />Read again</Button>}</Note>
          : doc.paper && doc.paper.pages.length > 0 ? <PaperView id={id} kind={doc.kind} paper={doc.paper} marks={marks} active={active} onActive={choose} asking={asking && fieldTitle[asking]} onPoint={(box) => { if (asking && !teach.isPending) teach.mutate({ field: asking, box }); }} />
          : <Note><p className="text-lg font-bold text-ink">There is no paper</p><p>An electronic invoice is only data. Its values come straight from the file, so nothing had to be guessed.</p></Note>}
      </div>

      <div className={cx("flex min-h-0 min-w-0 flex-col bg-paper", side === "paper" && "max-lg:hidden")}>
        {!isWaiting && doc.status !== "FAILED" && <>
          <div className={cx("px-5 py-3", errors.length > 0 ? "bg-red-pale" : doc.checks.length > 0 ? "bg-amber-pale" : "bg-green-pale")}>
            <p className={cx("flex items-center gap-2 font-bold", errors.length > 0 ? "text-red" : doc.checks.length > 0 ? "text-amber" : "text-green-deep")}>{errors.length > 0 ? <CircleX size={18} aria-hidden /> : doc.checks.length > 0 ? <AlertTriangle size={18} aria-hidden /> : <Check size={18} aria-hidden />}{errors.length > 0 ? count(errors.length, "problem") : doc.checks.length > 0 ? "Please have a look" : "Everything adds up"}{saving && <span className="ml-auto text-sm font-normal">Checking…</span>}</p>
            {doc.checks.filter(({ code, level, otherId }) => level === "ERROR" || otherId || code.startsWith("ORDER")).slice(0, 4).map(({ code, message, field, line, otherId }) => <p key={message} className="mt-1 text-sm">{message} {otherId ? <Link href={`/app/documents/${otherId}`} className="font-semibold underline">Open it</Link> : (field || line !== null || code.startsWith("ORDER")) && <button type="button" className="font-semibold underline" onClick={() => { if (code.startsWith("ORDER")) setTab("order"); else if (field) { setTab("values"); setActive(field); requestAnimationFrame(() => document.getElementById(`value-${field}`)?.focus()); } else { setTab("lines"); setActive(`line-${line}`); } }}>Show it</button>}</p>)}
            {doc.reason && <p className="mt-1 text-sm">{doc.status === "REJECTED" ? "Rejected" : "Approved"} by {doc.decider}: “{doc.reason}”</p>}
            {doc.byRule && <p className="mt-1 text-sm">Approved by the rule: known supplier, known account and nothing wrong.</p>}
          </div>
          <div role="tablist" aria-label="Details" className="flex gap-1 border-b border-line px-3" onKeyDown={(event) => { const all = ["values", "lines", "order", "history"] as const, step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0; if (step) { const next = all[(all.indexOf(tab) + step + 4) % 4]!; setTab(next); document.getElementById(`tab-${next}`)?.focus(); } }}>{([["values", "Values"], ["lines", `Lines (${doc.lines.length})`], ["order", "Order"], ["history", "History"]] as const).map(([one, name]) => <button key={one} id={`tab-${one}`} type="button" role="tab" aria-selected={tab === one} tabIndex={tab === one ? 0 : -1} aria-controls="details" onClick={() => { setTab(one); setActive(null); setAsking(null); }} className={cx("-mb-px border-b-2 px-3 py-2.5 font-semibold", tab === one ? "border-green" : "border-transparent text-soft hover:text-ink")}>{name}{one === "order" && doc.order && <span className={cx("ml-1.5 inline-block size-2 rounded-full align-middle", doc.checks.some(({ code }) => code.startsWith("ORDER")) ? "bg-red" : "bg-green")}><span className="sr-only">{doc.checks.some(({ code }) => code.startsWith("ORDER")) ? "Has differences" : "Fits"}</span></span>}</button>)}</div>
          <div id="details" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
            {tab === "values" && <div className="grid grid-cols-1 gap-4">
              {groups.map(([title, names]) => <section key={title} aria-label={title}><h2 className="px-3 pb-1 text-sm font-bold">{title}</h2>{names.map((name) => <ValueRow key={`${name}-${doc.fields[name]?.value ?? ""}-${doc.status}`} name={name} value={doc.fields[name] as Value | undefined} problems={doc.checks.filter(({ field, otherId }) => field === name && !otherId)} isOpen={isOpen} isTaught={doc.taught.includes(name)} isActive={active === name} isAsking={asking === name} onFocus={() => setActive(name)} onAsk={() => { if (!canPoint) { toast("There is no paper to point at.", true); return; } setAsking(asking === name ? null : name); setSide("paper"); }} onSave={(value) => patch.mutateAsync({ fields: { [name]: value } })} />)}</section>)}
              <section aria-label="For your books" className="grid grid-cols-1 gap-2 px-3"><h2 className="text-sm font-bold">For your books</h2>
                <label className="flex items-center gap-3"><span className="w-27 shrink-0 text-sm text-soft">Category</span><select value={doc.category ?? ""} disabled={!isOpen} onChange={(event) => patch.mutate({ category: event.target.value })} className="field min-h-9 flex-1 py-1"><option value="">None</option>{[...new Set([...categories, ...(doc.category ? [doc.category] : [])])].map((one) => <option key={one}>{one}</option>)}</select></label>
                <label className="flex items-start gap-3"><span className="w-27 shrink-0 pt-2 text-sm text-soft">Note</span><textarea key={doc.note} defaultValue={doc.note ?? ""} disabled={!isOpen} rows={2} maxLength={1000} onBlur={(event) => { if (event.target.value.trim() !== (doc.note ?? "")) patch.mutate({ note: event.target.value }); }} className="field flex-1" /></label>
              </section>
            </div>}
            {tab === "lines" && <div className="grid gap-3 px-2">
              {doc.lines.length === 0 ? <p className="py-6 text-center text-soft">No lines were found. The totals can still be checked.</p> : <div className="overflow-x-auto"><table className="num w-full text-left text-sm"><thead><tr className="border-b border-edge"><th className="py-2 pr-3">Description</th><th className="px-2 text-right">Qty</th><th className="px-2 text-right">Price</th><th className="px-2 text-right">Tax</th><th className="py-2 pl-2 text-right">Amount</th></tr></thead><tbody>{doc.lines.map((line, index) => { const problem = doc.checks.find((one) => one.line === index); return <tr key={index} onMouseEnter={() => setActive(`line-${index}`)} className={cx("border-b border-line align-top", active === `line-${index}` && "bg-green-pale/60")}><td className="py-2 pr-3">{line.description}{problem && <span className={cx("block text-[13px]", problem.level === "ERROR" ? "text-red" : "text-amber")}>{problem.message}</span>}</td><td className="px-2 py-2 text-right">{line.quantity ?? "–"}</td><td className="px-2 py-2 text-right">{line.unitPrice ?? "–"}</td><td className="px-2 py-2 text-right">{line.taxRate ? `${line.taxRate}%` : "–"}</td><td className="py-2 pl-2 text-right font-semibold">{amount(line.amount)}</td></tr>; })}</tbody></table></div>}
              {isOpen && <Button className="justify-self-start" onClick={() => setDialog("LINES")}>Change lines</Button>}
            </div>}
            {tab === "order" && <OrderMatch doc={doc} isOpen={isOpen} isBusy={match.isPending} onLine={(line) => setActive(`line-${line}`)} onOrder={(order) => match.mutate({ path: "order", body: { order } })} onSame={(line, position) => match.mutate({ path: "same", body: { line, position } })} />}
            {tab === "history" && <ol className="grid gap-4 px-3 py-1">{doc.events.map((event) => <li key={event.id} className="border-l-2 border-line pl-4"><p><b>{event.actor}</b> {event.message}</p>{event.detail && <ul className="num text-sm text-soft">{Object.entries(event.detail).map(([name, { from, to }]) => <li key={name}>{fieldTitle[name as FieldName] ?? name}: {from ?? "nothing"} → <b className="text-ink">{to ?? "nothing"}</b></li>)}</ul>}<time dateTime={String(event.at)} className="text-[13px] text-soft">{time(event.at)}</time></li>)}</ol>}
          </div>
          <footer className="flex items-center gap-3 border-t border-line px-5 py-3 max-lg:sticky max-lg:bottom-[calc(57px+env(safe-area-inset-bottom))] max-lg:bg-paper">
            {isOpen ? <><Button look="main" className="flex-1" busy={decide.isPending && dialog === null} disabled={saving} onClick={approve}><Check size={18} aria-hidden />Approve{doc.fields.gross && ` ${amount(doc.fields.gross.value, doc.fields.currency?.value)}`}</Button><Button onClick={() => setDialog("REJECT")}>Reject</Button></>
              : doc.status === "NEEDS_REVIEW" ? <p className="text-sm text-soft">You can look at this invoice, but not decide about it.</p>
              : <><p className="flex-1 text-sm text-soft">{doc.status === "VALIDATED" ? "Approved" : "Rejected"}{doc.decider && ` by ${doc.decider}`}{doc.paidAt && `, paid ${date(String(doc.paidAt))}`}</p>{me.role !== "VIEWER" && !doc.paidAt && <Button busy={decide.isPending} onClick={() => decide.mutate({ decision: "REOPEN" }, { onError: (error) => toast(error.message, true) })}><RotateCcw size={16} aria-hidden />Open again</Button>}</>}
          </footer>
        </>}
        {isWaiting && <Bones rows={7} />}
      </div>
    </div>

    {(dialog === "APPROVE" || dialog === "REJECT") && <DecideDialog document={doc} me={me} decision={dialog} onClose={() => setDialog(null)} onDecide={(input) => decide.mutateAsync({ decision: dialog, ...input })} />}
    {dialog === "LINES" && <LineDialog lines={doc.lines} onClose={() => setDialog(null)} onSave={(lines) => patch.mutateAsync({ lines })} />}
    {dialog === "DELETE" && <Dialog title="Delete this document?" onClose={() => setDialog(null)}><p>The file and everything that was read from it will be gone. This can’t be undone.</p><div className="flex justify-end gap-3"><Button onClick={() => setDialog(null)}>Keep it</Button><Button look="danger" busy={remove.isPending} onClick={() => remove.mutate()}>Delete</Button></div></Dialog>}
  </div>;
}
