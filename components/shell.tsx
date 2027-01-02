"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BarChart3, ClipboardList, FileText, Globe, History, LayoutGrid, LogOut, Search, Settings, Store } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, use, useState, type ReactNode } from "react";
import { call, Refused, type Me } from "./api";
import { Guide } from "./guide";
import { Palette } from "./palette";
import { Button, ButtonLink, cx, Logo, ToastProvider } from "./ui";

const Person = createContext<Me | null>(null);
export const useMe = () => use(Person)!;
const pages = [["/app", "Overview", LayoutGrid], ["/app/documents", "Documents", FileText], ["/app/orders", "Orders", ClipboardList], ["/app/suppliers", "Suppliers", Store], ["/app/reports", "Reports", BarChart3], ["/app/activity", "Activity", History], ["/app/settings", "Settings", Settings]] as const;

export function Shell({ me, children }: { me: Me; children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 10_000, retry: (times, error) => times < 2 && !(error instanceof Refused && error.status >= 400 && error.status < 500) } } }));
  const path = usePathname(), isHere = (href: string) => (href === "/app" ? path === href : path.startsWith(href));
  const leave = async () => { await call("POST", "logout"); location.assign("/"); };
  return <QueryClientProvider client={client}><Person value={me}><ToastProvider>
    <a href="#main" className="sr-only z-50 bg-ink px-4 py-2 text-white focus:not-sr-only focus:fixed">Skip to the content</a>
    <header className="sticky top-0 z-30 border-b border-line bg-paper"><div className="flex h-15 items-center gap-6 px-4 md:px-6">
      <Link href="/app" aria-label="InvoiceFlow, overview"><Logo /></Link>
      <nav aria-label="Pages" className="hidden h-full gap-1 md:flex">{pages.map(([href, name]) => <Link key={href} href={href} aria-current={isHere(href) ? "page" : undefined} className={cx("relative flex items-center px-3 font-semibold", isHere(href) ? "text-ink after:absolute after:inset-x-3 after:bottom-0 after:h-1 after:bg-[#33d796]" : "text-soft hover:text-ink")}>{name}</Link>)}</nav>
      <div className="ml-auto flex min-w-0 items-center gap-3 max-md:gap-1"><ButtonLink look="quiet" small href="/app/activity" title="Activity" aria-label="Activity" className="md:hidden"><History size={18} aria-hidden /></ButtonLink><ButtonLink look="quiet" small href="/" title="Back to the website" aria-label="Back to the website"><Globe size={18} aria-hidden /></ButtonLink><Button look="quiet" small title="Search everything" aria-label="Search everything, Ctrl K" onClick={() => dispatchEvent(new Event("open-search"))}><Search size={18} aria-hidden /><span className="text-soft max-lg:hidden">Ctrl K</span></Button><div className="min-w-0 text-right leading-tight max-sm:hidden"><p className="truncate text-sm font-semibold">{me.workspace}</p><p className="truncate text-[13px] text-soft">{me.isDemo ? "Demo" : me.name}</p></div><Button look="quiet" small aria-label={me.isDemo ? "Leave the demo" : "Log out"} title={me.isDemo ? "Leave the demo" : "Log out"} onClick={() => void leave()}><LogOut size={18} aria-hidden /></Button></div>
    </div></header>
    {me.isDemo && path === "/app" && <aside aria-label="About this demo" className="border-b border-line bg-paper px-4 py-2 text-sm md:px-6"><p className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="text-soft">All companies and invoices in this demo are made up. It is yours alone and is deleted after a day.</span><ButtonLink href="/register" small className="sm:ml-auto">Create a workspace</ButtonLink></p></aside>}
    <main id="main" tabIndex={-1} className="outline-none max-md:pb-[calc(60px+env(safe-area-inset-bottom))]">{children}</main><Palette pages={pages} /><Guide />
    <nav aria-label="Pages" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)] md:hidden">{pages.filter(([href]) => href !== "/app/activity").map(([href, name, Icon]) => <Link key={href} href={href} aria-current={isHere(href) ? "page" : undefined} className={cx("grid justify-items-center gap-0.5 border-t-3 py-1.5 text-[10.5px] font-semibold", isHere(href) ? "border-green text-ink" : "border-transparent text-soft")}><Icon size={20} aria-hidden />{name}</Link>)}</nav>
  </ToastProvider></Person></QueryClientProvider>;
}
/** The title of a page, and in one sentence what it is for. */
export const Head = ({ title, text, children }: { title: string; text?: string; children?: ReactNode }) => <div className="flex flex-wrap items-end justify-between gap-3 pt-7 pb-5"><div className="min-w-0"><h1 className="text-[28px] leading-tight font-bold">{title}</h1>{text && <p className="mt-1 text-soft">{text}</p>}</div>{children && <div className="flex flex-wrap gap-2">{children}</div>}</div>;
