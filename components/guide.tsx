"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, cx } from "./ui";

const stops = [
  ["/app", "What is waiting", "Invoices that need a look, what is due soon, and what was stopped. A click opens the list."],
  ["/app/documents", "Drop a file, and it is read", "PDF, photo, scan, Excel or e-invoice. Open one, and point at a value: you see where it stands on the paper."],
  ["/app/documents", "Correct it once", "When a value is wrong, mark the right place on the paper. The next invoice of this supplier is read from there."],
  ["/app/orders", "Ordered, arrived, billed", "Write down what you ordered and what came. Every invoice is compared with both, line by line."],
  ["/app/suppliers", "A new bank account is stopped", "Each supplier has an approved IBAN. When an invoice names another one, somebody has to say yes first."],
  ["/app", "Find everything with Ctrl K", "An invoice number, a supplier or a page: write two letters. On a phone it is the magnifying glass at the top."],
] as const, key = "invoiceflow-guide";
/** A short walk through the app. It comes once, can be closed, and comes back from the search. */
export function Guide() {
  const router = useRouter(), [at, setAt] = useState<number | null>(null), close = () => { setAt(null); localStorage.setItem(key, "seen"); };
  useEffect(() => { const start = () => { router.push("/app"); setAt(0); }, first = setTimeout(() => { if (!localStorage.getItem(key)) setAt(0); }, 900); addEventListener("guide", start); return () => { clearTimeout(first); removeEventListener("guide", start); }; }, [router]);
  if (at === null) return null; const [, title, text] = stops[at]!, go = (next: number) => { const stop = stops[next]; if (!stop) { close(); return; } setAt(next); router.push(stop[0]); };
  return <aside aria-label="Guide" className="no-print fixed inset-x-3 bottom-20 z-40 animate-[rise_.25s] rounded-lg bg-ink p-5 text-white shadow-sheet sm:left-auto sm:w-96 lg:right-6 lg:bottom-6">
    <div className="flex items-start justify-between gap-3"><h2 className="text-lg font-bold">{title}</h2><button type="button" aria-label="Close the guide" onClick={close} className="-m-1.5 rounded-full p-1.5 hover:bg-white/15"><X size={18} aria-hidden /></button></div><p aria-live="polite" className="mt-1.5 text-white/85">{text}</p>
    <div className="mt-4 flex items-center gap-2"><span aria-label={`Step ${at + 1} of ${stops.length}`} role="img" className="mr-auto flex gap-1.5">{stops.map((_, index) => <span key={index} className={cx("h-1.5 rounded-full", index === at ? "w-5 bg-mark" : "w-1.5 bg-white/40")} />)}</span>{at > 0 && <Button small look="dark" onClick={() => go(at - 1)}>Back</Button>}<Button small look="main" onClick={() => go(at + 1)}>{at === stops.length - 1 ? "Done" : "Next"}</Button></div>
  </aside>;
}
