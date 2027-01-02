"use client";

import { ArrowUp, Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cx } from "./ui";

/** The parts of the start page. The one that is being read is marked, and on a phone they open from a button. */
export function Sections({ list }: { list: (readonly [id: string, name: string])[] }) {
  const [here, setHere] = useState(""), [isOpen, setOpen] = useState(false), frame = useRef<HTMLDivElement>(null), button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let waits = 0;
    const look = () => { waits = 0; setHere(list.findLast(([id]) => (document.getElementById(id)?.getBoundingClientRect().top ?? Infinity) < innerHeight * 0.4)?.[0] ?? ""); }, scroll = () => { waits ||= requestAnimationFrame(look); };
    look(); addEventListener("scroll", scroll, { passive: true }); return () => { removeEventListener("scroll", scroll); cancelAnimationFrame(waits); };
  }, [list]);
  useEffect(() => {
    if (!isOpen) return;
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); button.current?.focus(); } }, click = (event: PointerEvent) => { if (!frame.current?.contains(event.target as Node)) setOpen(false); };
    addEventListener("keydown", key); addEventListener("pointerdown", click); return () => { removeEventListener("keydown", key); removeEventListener("pointerdown", click); };
  }, [isOpen]);
  const link = (id: string, name: string, className: string) => <a key={id} href={`#${id}`} aria-current={here === id ? "true" : undefined} onClick={() => setOpen(false)} className={cx(className, here === id ? "font-semibold text-ink" : "text-soft hover:text-ink")}>{name}</a>;
  return <>
    <nav aria-label="Sections" className="hidden h-full gap-6 font-medium lg:flex">{list.map(([id, name]) => link(id, name, cx("relative flex items-center", here === id && "after:absolute after:inset-x-0 after:bottom-0 after:h-1 after:bg-[#33d796]")))}</nav>
    <div ref={frame} className="order-last -ml-4 lg:hidden"><button ref={button} type="button" aria-expanded={isOpen} aria-controls="menu" aria-label={isOpen ? "Close the menu" : "Open the menu"} onClick={() => setOpen(!isOpen)} className="grid size-11 place-items-center rounded-md hover:bg-ink/6">{isOpen ? <X size={22} aria-hidden /> : <Menu size={22} aria-hidden />}</button>
      <nav id="menu" aria-label="Sections" hidden={!isOpen} className="absolute inset-x-0 top-full border-b border-line bg-paper px-4 pb-3 shadow-sheet">{list.map(([id, name]) => link(id, name, "flex min-h-12 items-center border-t border-line text-lg"))}</nav></div>
  </>;
}

/** A way back from the end of a long page. */
export function ToTop() {
  const [isFar, setFar] = useState(false);
  useEffect(() => { const look = () => setFar(scrollY > innerHeight * 1.5); look(); addEventListener("scroll", look, { passive: true }); return () => removeEventListener("scroll", look); }, []);
  return isFar && <a href="#top" aria-label="Back to the top" title="Back to the top" className="fixed right-4 bottom-4 z-20 grid size-12 animate-[rise_.2s] place-items-center rounded-full border border-edge bg-paper shadow-sheet hover:border-ink md:right-6 md:bottom-6"><ArrowUp size={20} aria-hidden /></a>;
}
