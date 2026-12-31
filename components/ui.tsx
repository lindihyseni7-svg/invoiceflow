"use client";

import { AlertTriangle, Check, ChevronLeft, ChevronRight, CircleX, Loader2, X } from "lucide-react";
import Link from "next/link";
import { createContext, use, useCallback, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { Status } from "@/server/documents";
import { statusTitle } from "./format";

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

const looks = { main: "bg-green text-white hover:bg-green-deep", plain: "bg-paper border border-edge text-ink hover:border-ink", quiet: "text-ink hover:bg-ink/6", danger: "bg-red text-white hover:bg-[#8c1a14]", dark: "bg-ink text-white hover:bg-[#22345a]" };
type Look = { look?: keyof typeof looks; small?: boolean; busy?: boolean };
const buttonClass = ({ look = "plain", small }: Look, more?: string) => cx("inline-flex items-center justify-center gap-2 rounded-md font-semibold whitespace-nowrap select-none disabled:opacity-55", small ? "min-h-8 px-2.5 text-sm" : "min-h-10 px-4", looks[look], more);
export function Button({ look, small, busy, className, children, ...rest }: ComponentProps<"button"> & Look) { return <button type="button" {...rest} disabled={rest.disabled || busy} aria-busy={busy || undefined} className={buttonClass({ ...(look && { look }), ...(small && { small }) }, className)}>{busy && <Loader2 size={16} className="animate-spin" aria-hidden />}{children}</button>; }
export function ButtonLink({ look, small, className, ...rest }: ComponentProps<typeof Link> & Look) { return <Link {...rest} className={buttonClass({ ...(look && { look }), ...(small && { small }) }, className as string)} />; }

export function Field({ label, error, hint, children }: { label: string; error?: string | undefined; hint?: ReactNode; children: (props: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode }) {
  const id = useId(), note = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return <div className="grid gap-1.5"><label htmlFor={id} className="text-sm font-semibold">{label}</label>{children({ id, ...(error && { "aria-invalid": true as const }), ...(note && { "aria-describedby": note }) })}{error ? <p id={note} className="flex items-start gap-1.5 text-sm text-red"><CircleX size={15} className="mt-0.5 shrink-0" aria-hidden />{error}</p> : hint ? <p id={note} className="text-sm text-soft">{hint}</p> : null}</div>;
}

const tones: Record<Status, string> = { UPLOADED: "bg-ground text-soft border-line", PROCESSING: "bg-ground text-ink border-edge", NEEDS_REVIEW: "bg-paper text-ink border-ink", VALIDATED: "bg-green-pale text-green-deep border-[#a9dcc5]", REJECTED: "bg-ink text-white border-ink", FAILED: "bg-red-pale text-red border-[#eebbb7]" };
export const StatusTag = ({ status }: { status: Status }) => <span className={cx("inline-flex items-center gap-1 rounded-sm border px-1.5 text-[13px] leading-5.5 font-semibold whitespace-nowrap", tones[status])}>{status === "PROCESSING" && <Loader2 size={12} className="animate-spin" aria-hidden />}{status === "VALIDATED" && <Check size={13} aria-hidden />}{statusTitle[status]}</span>;

export const Panel = ({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) => <section className={cx("min-w-0 rounded-lg border border-line bg-paper", className)}>{title && <header className="flex min-h-13 items-center justify-between gap-3 border-b border-line px-5 py-2"><h2 className="text-base font-bold">{title}</h2>{action}</header>}{children}</section>;
export const Bones = ({ rows = 5 }: { rows?: number }) => <div role="status" aria-label="Loading" className="grid gap-3 p-5">{Array.from({ length: rows }, (_, index) => <div key={index} className="h-9 animate-[pulse-soft_1.4s_infinite] rounded-md bg-ground" style={{ width: `${100 - (index % 3) * 12}%` }} />)}</div>;
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="grid justify-items-center gap-2 px-6 py-14 text-center"><p className="text-lg font-bold">{title}</p>{children && <div className="max-w-md text-soft">{children}</div>}</div>;
export const Trouble = ({ error, retry }: { error: Error; retry?: () => void }) => <div role="alert" className="m-4 flex flex-wrap items-center gap-3 rounded-md border border-[#eebbb7] bg-red-pale px-4 py-3 text-red"><AlertTriangle size={18} aria-hidden /><span className="min-w-0 flex-1">{error.message}</span>{retry && <Button small onClick={retry}>Try again</Button>}</div>;

/** The dialog of the browser: it keeps the focus inside, closes with Escape and gives the focus back. */
export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => { const element = dialog.current; if (element && !element.open) element.showModal(); }, []);
  return <dialog ref={dialog} aria-labelledby={id} onClose={onClose} onClick={(event) => { if (event.target === dialog.current) dialog.current?.close(); }} className={cx("w-[calc(100%-24px)] rounded-lg bg-paper p-0 shadow-sheet", wide ? "max-w-2xl" : "max-w-md")}><div className="grid gap-5 p-6"><header className="flex items-start justify-between gap-4"><h2 id={id} className="text-xl font-bold">{title}</h2><button type="button" aria-label="Close" onClick={() => dialog.current?.close()} className="-m-2 rounded-md p-2 hover:bg-ground"><X size={18} aria-hidden /></button></header>{children}</div></dialog>;
}

type Toast = { id: number; text: string; isBad: boolean };
const Toasts = createContext<(text: string, isBad?: boolean) => void>(() => undefined);
export const useToast = () => use(Toasts);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]), next = useRef(0);
  const add = useCallback((text: string, isBad = false) => { const id = ++next.current; setList((all) => [...all.slice(-2), { id, text, isBad }]); setTimeout(() => setList((all) => all.filter((one) => one.id !== id)), isBad ? 9000 : 5000); }, []);
  return <Toasts value={add}>{children}<div aria-live="polite" className="pointer-events-none fixed inset-x-3 bottom-20 z-50 grid justify-items-center gap-2 md:bottom-6">{list.map(({ id, text, isBad }) => <div key={id} className={cx("pointer-events-auto flex max-w-lg animate-[rise_.2s] items-start gap-2.5 rounded-md px-4 py-3 text-white shadow-sheet", isBad ? "bg-red" : "bg-ink")}>{isBad ? <CircleX size={18} className="mt-0.5 shrink-0" aria-hidden /> : <Check size={18} className="mt-0.5 shrink-0 text-mark" aria-hidden />}<span>{text}</span></div>)}</div></Toasts>;
}

export function Pager({ page, size, count, onPage }: { page: number; size: number; count: number; onPage: (page: number) => void }) {
  const last = Math.max(1, Math.ceil(count / size));
  if (last === 1) return null;
  return <nav aria-label="Pages of the list" className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm"><span className="num text-soft">{(page - 1) * size + 1}–{Math.min(count, page * size)} of {count}</span><span className="flex gap-2"><Button small disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft size={16} aria-hidden />Before</Button><Button small disabled={page >= last} onClick={() => onPage(page + 1)}>Next<ChevronRight size={16} aria-hidden /></Button></span></nav>;
}
export const Logo = ({ light }: { light?: boolean }) => <span className={cx("inline-flex items-center gap-2 text-lg font-extrabold tracking-tight", light ? "text-white" : "text-ink")}><svg width="26" height="28" viewBox="0 0 26 28" aria-hidden><path d="M3 1h14l6 6v20H3z" fill={light ? "#fff" : "#12203a"} /><path d="M17 1v6h6" fill={light ? "#9fb0cc" : "#51607a"} /><path d="M0 13h19v7.500H0z" fill="#33d796" /><path d="m5.500 16.200 2.700 2.600 5.300-5.200" fill="none" stroke="#12203a" strokeWidth="2" /></svg>InvoiceFlow</span>;
