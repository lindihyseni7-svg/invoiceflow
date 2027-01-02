"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownRight, ArrowLeft, ArrowUpRight, GraduationCap, Search, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState, type FormEvent } from "react";
import { writeIban } from "@/engine/bank";
import type { getSupplier, listSuppliers } from "@/server/lists";
import { call, get, Refused } from "./api";
import { Columns } from "./charts";
import { amount, count, date, fieldTitle, month } from "./format";
import { categories } from "./review";
import { Head, useMe } from "./shell";
import { Bones, Button, cx, Dialog, Empty, Field, Panel, StatusTag, Trouble, useToast } from "./ui";

export function Suppliers() {
  const [text, setText] = useState(""), q = useDeferredValue(text), query = useQuery({ queryKey: ["suppliers", q], queryFn: () => get<Awaited<ReturnType<typeof listSuppliers>>>(`suppliers?q=${encodeURIComponent(q)}`), placeholderData: (old) => old });
  return <div className="wrap pb-12"><Head title="Suppliers" text="Who you pay, on which account, and how much so far."><div className="relative w-72 max-w-full"><Search size={17} aria-hidden className="absolute top-3 left-3 text-soft" /><input type="search" aria-label="Search" placeholder="Name or tax number" value={text} onChange={(event) => setText(event.target.value)} className="field pl-9.5" /></div></Head>
    <Panel>{query.isPending ? <Bones /> : query.isError ? <Trouble error={query.error} retry={() => void query.refetch()} /> : query.data.length === 0 ? <Empty title={q ? "Nobody is called like this" : "No suppliers yet"}>{!q && <p>A supplier is added with the first invoice that you approve.</p>}</Empty> : <div className="overflow-x-auto"><table className="num w-full text-left"><thead className="border-b border-edge text-sm"><tr><th className="px-5 py-3">Supplier</th><th className="px-3 max-md:hidden">Approved account</th><th className="px-3 text-right max-md:hidden">Invoices</th><th className="px-3 max-md:hidden">Last</th><th className="px-5 text-right">Approved in total</th></tr></thead><tbody className="divide-y divide-line">{query.data.map((one) => <tr key={one.id} className="hover:bg-green-pale/40"><td className="px-5 py-3"><Link href={`/app/suppliers/${one.id}`} className="font-semibold hover:underline">{one.name}</Link><span className="block text-[13px] text-soft">{[one.category, one.taxId].filter(Boolean).join(" · ")}{one.lessons > 0 && ` · ${count(one.lessons, "place")} learned`}</span><span className="mt-0.5 block text-sm md:hidden">{count(one.documents, "invoice")}{one.waiting > 0 && <b className="font-semibold text-amber">, {one.waiting} open</b>}</span></td><td className="px-3 text-sm max-md:hidden">{one.iban ? writeIban(one.iban) : <span className="text-soft">None yet</span>}</td><td className="px-3 text-right max-md:hidden">{one.documents}{one.waiting > 0 && <span className="block text-[13px] text-amber">{one.waiting} open</span>}</td><td className="px-3 text-sm whitespace-nowrap max-md:hidden">{date(one.last)}</td><td className="px-5 text-right font-semibold whitespace-nowrap">{amount(one.gross, one.currency)}</td></tr>)}</tbody></table></div>}</Panel>
  </div>;
}

type Data = Awaited<ReturnType<typeof getSupplier>>;
function Change({ supplier, onClose }: { supplier: Data; onClose: () => void }) {
  const client = useQueryClient(), toast = useToast();
  const save = useMutation({ mutationFn: (body: object) => call("PATCH", `suppliers/${supplier.id}`, body), onSuccess: () => { void client.invalidateQueries({ queryKey: ["supplier"] }); void client.invalidateQueries({ queryKey: ["suppliers"] }); toast("Saved."); onClose(); } });
  const fields = save.error instanceof Refused ? save.error.fields : {};
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); save.mutate(Object.fromEntries(new FormData(event.currentTarget))); };
  return <Dialog title="Change the supplier" onClose={onClose}><form className="grid gap-4" onSubmit={submit} noValidate>
    <Field label="Name" error={fields.name}>{(props) => <input {...props} name="name" defaultValue={supplier.name} className="field" />}</Field>
    <Field label="Address" error={fields.address}>{(props) => <input {...props} name="address" defaultValue={supplier.address ?? ""} className="field" />}</Field>
    <Field label="Tax number" error={fields.taxId}>{(props) => <input {...props} name="taxId" defaultValue={supplier.taxId ?? ""} className="field" />}</Field>
    <Field label="Category" error={fields.category}>{(props) => <><input {...props} name="category" list="categories" defaultValue={supplier.category ?? ""} className="field" /><datalist id="categories">{categories.map((one) => <option key={one} value={one} />)}</datalist></>}</Field>
    <Field label="Approved bank account" error={fields.iban} hint="An invoice with another account raises an alarm.">{(props) => <input {...props} name="iban" defaultValue={supplier.iban ? writeIban(supplier.iban) : ""} className="field num" />}</Field>
    {save.isError && Object.keys(fields).length === 0 && <p role="alert" className="text-sm text-red">{save.error.message}</p>}
    <div className="flex justify-end gap-3"><Button onClick={onClose}>Cancel</Button><Button type="submit" look="main" busy={save.isPending}>Save</Button></div>
  </form></Dialog>;
}

export function Supplier({ id }: { id: string }) {
  const me = useMe(), client = useQueryClient(), toast = useToast(), [isOpen, setOpen] = useState(false), query = useQuery({ queryKey: ["supplier", id], queryFn: () => get<Data>(`suppliers/${id}`) });
  const forget = useMutation({ mutationFn: (field: string) => call("DELETE", `suppliers/${id}/lessons?field=${field}`), onSuccess: () => { void client.invalidateQueries({ queryKey: ["supplier", id] }); toast("Forgotten. The next invoice is read by the general rules."); }, onError: (error) => toast(error.message, true) });
  if (query.isPending) return <div className="wrap py-7"><Panel><Bones rows={8} /></Panel></div>;
  if (query.isError) return <div className="wrap py-7"><Trouble error={query.error} retry={() => void query.refetch()} /></div>;
  const one = query.data, changed = one.products.filter(({ first, last }) => Number(first) !== Number(last));
  return <div className="wrap pb-12"><Link href="/app/suppliers" className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-soft hover:text-ink"><ArrowLeft size={16} aria-hidden />Suppliers</Link>
    <Head title={one.name}>{me.role === "ADMIN" && <Button onClick={() => setOpen(true)}>Change</Button>}</Head>
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
      <div className="grid content-start gap-4">
        <Panel title="Details"><dl className="num grid gap-3 p-5">{[["Address", one.address], ["Tax number", one.taxId], ["Category", one.category], ["Currency", one.currency], ["Known since", date(String(one.createdAt))]].map(([name, value]) => <div key={name}><dt className="text-sm text-soft">{name}</dt><dd>{value ?? "–"}</dd></div>)}</dl>
          <div className="border-t border-line bg-green-pale/60 p-5"><p className="flex items-center gap-2 font-bold"><ShieldCheck size={18} className="text-green" aria-hidden />Approved bank account</p>{one.iban ? <><p className="num mt-1 text-lg">{writeIban(one.iban)}</p><p className="text-sm text-soft">{one.approvedBy ? `Approved by ${one.approvedBy}` : "Approved"} on {date(String(one.approvedAt))}. Another account on an invoice raises an alarm.</p></> : <p className="mt-1 text-soft">None yet. It is taken from the first invoice that you approve.</p>}</div></Panel>
        <Panel title="What it learned here">{one.lessons.length === 0 ? <p className="p-5 text-soft">Nothing was needed. When a value of this supplier is read from the wrong place, click the target beside it and show the right one.</p> : <ul className="divide-y divide-line">{one.lessons.map((lesson) => <li key={lesson.field} className="flex items-start gap-3 px-5 py-3"><GraduationCap size={18} className="mt-1 shrink-0 text-green" aria-hidden /><span className="min-w-0 flex-1"><b>{fieldTitle[lesson.field]}</b> is near “{lesson.anchor}”<span className="block text-[13px] text-soft">Shown by {lesson.taughtBy ?? "somebody"}, used {count(lesson.uses, "time")}</span></span>{me.role !== "VIEWER" && <button type="button" aria-label={`Forget ${fieldTitle[lesson.field].toLowerCase()}`} title="Forget it" onClick={() => forget.mutate(lesson.field)} className="rounded-md p-1.5 text-soft hover:bg-ground hover:text-red"><X size={16} aria-hidden /></button>}</li>)}</ul>}</Panel>
      </div>
      <div className="grid content-start gap-4">
        {one.months.length > 0 && <Panel title={`Approved per month${one.currency ? `, ${one.currency}` : ""}`}><div className="p-5"><Columns title="Approved per month" height={120} bars={one.months.map((row) => ({ key: row.month, label: month(row.month), value: Number(row.gross), text: amount(row.gross, one.currency) }))} /></div></Panel>}
        <Panel title="Prices"><div className="p-5">{one.products.length === 0 ? <p className="text-soft">The prices of approved invoices are compared here.</p> : <><p className="mb-3 text-soft">{changed.length === 0 ? "All prices stayed the same." : `${count(changed.length, "price")} changed since the first invoice.`}</p><div className="overflow-x-auto"><table className="num w-full text-left text-sm"><thead><tr className="border-b border-edge"><th className="py-2">What</th><th className="px-3 text-right">Bought</th><th className="px-3 text-right">First price</th><th className="text-right">Last price</th></tr></thead><tbody>{one.products.slice(0, 12).map((product) => { const step = Number(product.last) - Number(product.first); return <tr key={product.description} className="border-b border-line"><td className="py-2">{product.description}</td><td className="px-3 text-right">{product.times}×</td><td className="px-3 text-right">{Number(product.first).toFixed(product.first.endsWith("00") ? 2 : 4)}</td><td className={cx("text-right font-semibold", step > 0 && "text-red")}>{step !== 0 && (step > 0 ? <ArrowUpRight size={14} className="inline" aria-label="Went up" /> : <ArrowDownRight size={14} className="inline" aria-label="Went down" />)} {Number(product.last).toFixed(product.last.endsWith("00") ? 2 : 4)}</td></tr>; })}</tbody></table></div></>}</div></Panel>
        <Panel title="Invoices"><div className="overflow-x-auto"><table className="num w-full text-left"><tbody className="divide-y divide-line">{one.documents.map((row) => <tr key={row.id} className="hover:bg-green-pale/40"><td className="px-5 py-2.5"><Link href={`/app/documents/${row.id}`} className="font-semibold hover:underline">{row.number ?? "Without a number"}</Link></td><td className="px-3 text-sm whitespace-nowrap text-soft">{date(row.issued)}</td><td className="px-3"><StatusTag status={row.status} /></td><td className="px-5 text-right font-semibold whitespace-nowrap">{amount(row.gross, row.currency)}</td></tr>)}</tbody></table></div></Panel>
      </div>
    </div>
    {isOpen && <Change supplier={one} onClose={() => setOpen(false)} />}
  </div>;
}
