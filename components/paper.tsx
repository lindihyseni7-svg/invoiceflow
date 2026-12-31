"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Box, Paper } from "@/engine/types";
import { cx } from "./ui";

export type Mark = { key: string; box: Box; tone: "ok" | "bad" | "unsure"; title: string };
type Props = { id: string; kind: "PDF" | "IMAGE" | "SHEET" | "XML"; paper: Paper; marks: Mark[]; active: string | null; onActive: (key: string) => void; /** Says what is asked for while a person points at a place. */ asking: string | null; onPoint: (box: Box) => void };

type PdfDocument = Awaited<ReturnType<typeof openPdf>>;
async function openPdf(url: string) {
  const pdf = await import("pdfjs-dist"); pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  return pdf.getDocument({ url }).promise;
}

function PdfPage({ file, number }: { file: PdfDocument; number: number }) {
  const canvas = useRef<HTMLCanvasElement>(null), [width, setWidth] = useState(0);
  // On a phone the paper is hidden at first and has no width. It is drawn when it can be seen.
  useEffect(() => { const watch = new ResizeObserver(([entry]) => setWidth(Math.round(entry!.contentRect.width))); watch.observe(canvas.current!); return () => watch.disconnect(); }, []);
  useEffect(() => {
    if (width === 0) return;
    let task: { cancel: () => void } | undefined, isOver = false;
    void (async () => {
      const page = await file.getPage(number), element = canvas.current;
      if (isOver || !element) return;
      // As sharp as the screen, but never larger than a phone can hold.
      const pixels = Math.min(width * Math.min(devicePixelRatio, 2), 2400), view = page.getViewport({ scale: pixels / page.getViewport({ scale: 1 }).width });
      element.width = Math.round(view.width); element.height = Math.round(view.height);
      const render = page.render({ canvas: element, viewport: view }); task = render;
      await render.promise;
    })().catch(() => undefined);
    return () => { isOver = true; task?.cancel(); };
  }, [file, number, width]);
  return <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full" />;
}

const tones = { ok: "bg-mark/45 outline-green/45", bad: "bg-red/14 outline-red", unsure: "bg-[#ffd76b]/40 outline-[#a87500]" };

export function PaperView({ id, kind, paper, marks, active, onActive, asking, onPoint }: Props) {
  const [file, setFile] = useState<PdfDocument | null>(null), [isBroken, setBroken] = useState(false), [zoom, setZoom] = useState(1), [drag, setDrag] = useState<{ page: number; x: number; y: number; toX: number; toY: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null), wasDragged = useRef(false);

  useEffect(() => {
    if (kind !== "PDF") return;
    let isOver = false, opened: PdfDocument | undefined;
    openPdf(`/api/documents/${id}/file`).then((one) => { opened = one; if (isOver) void one.loadingTask.destroy(); else setFile(one); }).catch(() => { if (!isOver) setBroken(true); });
    return () => { isOver = true; void opened?.loadingTask.destroy(); };
  }, [id, kind]);
  // The place that belongs to the chosen field comes into view.
  useEffect(() => {
    const mark = active && scroller.current?.querySelector<HTMLElement>(`[data-mark="${CSS.escape(active)}"]`), box = scroller.current;
    if (!mark || !box) return;
    const place = mark.getBoundingClientRect(), frame = box.getBoundingClientRect();
    if (place.top < frame.top + 40 || place.bottom > frame.bottom - 40 || place.left < frame.left || place.right > frame.right) box.scrollBy({ top: place.top - frame.top - frame.height / 3, left: place.left - frame.left - frame.width / 3, behavior: "smooth" });
  }, [active]);

  const at = (event: React.PointerEvent, page: number) => { const { width, height, left, top } = event.currentTarget.getBoundingClientRect(), size = paper.pages[page]!; return { x: ((event.clientX - left) / width) * size.width, y: ((event.clientY - top) / height) * size.height }; };
  const place = (box: Box) => { const page = paper.pages[box.page]!; return { left: `${(box.x / page.width) * 100}%`, top: `${(box.y / page.height) * 100}%`, width: `${(box.w / page.width) * 100}%`, height: `${(box.h / page.height) * 100}%` }; };
  const pad = (box: Box): Box => ({ ...box, x: box.x - 3, y: box.y - 2, w: box.w + 6, h: box.h + 4 });

  return <div className="relative flex h-full min-h-0 flex-col">
    {asking && <p role="status" className="bg-ink px-4 py-2.5 text-sm font-medium text-white"><b>{asking}:</b> click the right word on the paper, or drag over several.</p>}
    <div ref={scroller} tabIndex={0} role="region" aria-label="The document" className="min-h-0 flex-1 overflow-auto bg-[#dfe5e3] p-3 md:p-5">
      <div className="mx-auto grid gap-4" style={{ width: `${zoom * 100}%`, maxWidth: kind === "SHEET" ? undefined : `${zoom * 860}px`, minWidth: kind === "SHEET" ? paper.pages[0]!.width : undefined }}>
        {paper.pages.map((page, number) => <div key={number} className={cx("relative bg-paper shadow-sheet", asking && "cursor-crosshair touch-none select-none")} style={{ aspectRatio: `${page.width} / ${page.height}`, containerType: "inline-size" }}
          onPointerDown={(event) => { if (!asking) return; const { x, y } = at(event, number); wasDragged.current = false; setDrag({ page: number, x, y, toX: x, toY: y }); }}
          onPointerMove={(event) => { if (!drag || drag.page !== number) return; const { x, y } = at(event, number); if (Math.hypot(x - drag.x, y - drag.y) > 6) wasDragged.current = true; setDrag({ ...drag, toX: x, toY: y }); }}
          onPointerUp={() => { if (drag && wasDragged.current) onPoint({ page: number, x: Math.min(drag.x, drag.toX), y: Math.min(drag.y, drag.toY), w: Math.abs(drag.toX - drag.x), h: Math.abs(drag.toY - drag.y) }); setDrag(null); }} onPointerLeave={() => setDrag(null)}>
          {kind === "PDF" && file && number < file.numPages && <PdfPage file={file} number={number + 1} />}
          {kind === "PDF" && !file && !isBroken && <div role="status" className="absolute inset-0 grid place-items-center text-soft">Opening the paper…</div>}
          {/* eslint-disable-next-line @next/next/no-img-element -- it needs the cookie, and the server made it small already */}
          {kind === "IMAGE" && <img src={`/api/documents/${id}/picture`} alt="The photo of the invoice" className="absolute inset-0 size-full" />}
          {(kind === "SHEET" || isBroken) && <div aria-hidden className="absolute inset-0" style={kind === "SHEET" ? { backgroundImage: "linear-gradient(#e3e8e7 1px, transparent 1px), linear-gradient(90deg, #e3e8e7 1px, transparent 1px)", backgroundSize: `${(110 / page.width) * 100}% ${(20 / page.height) * 100}%` } : undefined}>{paper.words.filter((word) => word.page === number).map((word, index) => <span key={index} className="absolute whitespace-nowrap" style={{ ...place(word), fontSize: `${(word.h / page.width) * 100}cqw`, lineHeight: 1 }}>{word.text}</span>)}</div>}
          {asking ? paper.words.map((word, index) => word.page === number && <button key={index} type="button" aria-label={word.text} onClick={() => { if (!wasDragged.current) onPoint(word); }} className="absolute rounded-[2px] outline-1 outline-ink/20 hover:bg-mark/60 hover:outline-2 hover:outline-green" style={place(pad(word))} />)
            : marks.filter(({ box }) => box.page === number).map(({ key, box, tone, title }) => <button key={key} type="button" data-mark={key} aria-label={`${title} on the paper`} title={title} onClick={() => onActive(key)} className={cx("absolute rounded-[3px] outline-[1.5px] mix-blend-multiply hover:outline-2", tones[tone], active === key && "animate-[glow_.9s] outline-[3px]!")} style={place(pad(box))} />)}
          {drag?.page === number && <div className="pointer-events-none absolute border-2 border-green bg-mark/30" style={place({ page: number, x: Math.min(drag.x, drag.toX), y: Math.min(drag.y, drag.toY), w: Math.abs(drag.toX - drag.x), h: Math.abs(drag.toY - drag.y) })} />}
        </div>)}
      </div>
    </div>
    <div className="absolute right-4 bottom-4 flex overflow-hidden rounded-md border border-edge bg-paper shadow-sheet"><button type="button" aria-label="Smaller" disabled={zoom <= 0.6} onClick={() => setZoom(zoom / 1.25)} className="p-2.5 hover:bg-ground disabled:opacity-40"><Minus size={16} aria-hidden /></button><button type="button" aria-label="Larger" disabled={zoom >= 3} onClick={() => setZoom(zoom * 1.25)} className="border-l border-line p-2.5 hover:bg-ground disabled:opacity-40"><Plus size={16} aria-hidden /></button></div>
  </div>;
}
