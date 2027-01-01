"use client";

import { useEffect, useRef } from "react";

type Made = { seller: string; number: string; date: string; lines: [string, string][]; total: string; word: [string, string, string] };
/** Made-up invoices in the three languages that the reader knows. */
const made: Made[] = [
  { seller: "Sample Paper Ltd", number: "INV-2041", date: "2027-01-04", lines: [["Paper A4, 40 boxes", "312.00"], ["Envelopes", "48.50"]], total: "360.50", word: ["INVOICE", "Invoice no.", "Total"] },
  { seller: "Shembull Ndërtim", number: "F-118/27", date: "2027-01-07", lines: [["Çimento, 60 thasë", "510.00"], ["Transporti", "35.00"]], total: "545.00", word: ["FATURË", "Nr. i faturës", "Totali"] },
  { seller: "Muster Technik GmbH", number: "R-90311", date: "2027-01-09", lines: [["Wartung Server", "890.00"], ["Festplatte 2 TB", "129.90"]], total: "1,019.90", word: ["RECHNUNG", "Rechnung Nr.", "Gesamt"] },
  { seller: "Example Foods", number: "2027-0077", date: "2027-01-11", lines: [["Coffee beans, 12 kg", "214.80"], ["Milk, 30 l", "33.60"]], total: "248.40", word: ["INVOICE", "Invoice no.", "Total"] },
  { seller: "Provë Print", number: "FT-5520", date: "2027-01-12", lines: [["Fletushka, 2000 copë", "160.00"], ["Dizajni", "75.00"]], total: "235.00", word: ["FATURË", "Nr. i faturës", "Totali"] },
];
const wide = 250, high = 330, ink = "#12203a", green = "#00734b", mark = "#8ff0c4";
/** The same invoice twice: as paper, and as what the program sees on it. */
function pictures(one: Made, dots: number) {
  const draw = (isRead: boolean) => {
    const sheet = document.createElement("canvas"); sheet.width = wide * dots; sheet.height = high * dots; const c = sheet.getContext("2d")!, font = getComputedStyle(document.body).fontFamily; c.scale(dots, dots); c.fillStyle = isRead ? ink : "#fff"; c.fillRect(0, 0, wide, high);
    const write = (text: string, x: number, y: number, size: number, weight = 400, color = isRead ? "#c9d6e8" : ink, align: CanvasTextAlign = "left") => { c.font = `${weight} ${size}px ${font}`; c.textAlign = align; c.fillStyle = color; c.fillText(text, x, y); };
    /** A value: on the paper just text, in the data with its box and its name. */
    const value = (text: string, x: number, y: number, size: number, name: string, align: CanvasTextAlign = "left") => { c.font = `700 ${size}px ${font}`; const width = c.measureText(text).width, left = align === "right" ? x - width : x; if (isRead) { c.fillStyle = mark; c.fillRect(left - 5, y - size, width + 10, size + 6); write(name, left - 5, y - size - 4, 8.5, 600, mark); } write(text, x, y, size, 700, ink, align); };
    if (isRead) { c.strokeStyle = "rgb(143 240 196 / .16)"; c.lineWidth = 1; for (let y = 0; y < high; y += 15) { c.beginPath(); c.moveTo(0, y + 0.5); c.lineTo(wide, y + 0.5); c.stroke(); } }
    value(one.seller, 20, 40, 13, "supplier"); write(one.word[0], 20, 84, 20, 750, isRead ? "#fff" : ink); write(one.word[1], 20, 114, 10, 400); value(one.number, 20, 134, 12, isRead ? "number" : ""); value(one.date, 230, 134, 12, "date", "right");
    c.fillStyle = isRead ? "#33435f" : "#d5dcdb"; c.fillRect(20, 152, 210, 1); one.lines.forEach(([text, sum], index) => { write(text, 20, 176 + index * 28, 10.5); value(sum, 230, 176 + index * 28, 10.5, "", "right"); }); c.fillStyle = isRead ? "#33435f" : "#d5dcdb"; c.fillRect(20, 222, 210, 1);
    write(one.word[2], 20, 258, 14, 700, isRead ? "#fff" : ink); value(`${one.total} €`, 230, 258, 17, "total", "right"); write(isRead ? "the sum of the lines is right" : "IBAN XK00 0000 0000 0000", 20, 300, 9.5, isRead ? 600 : 400, isRead ? mark : "#51607a"); return sheet;
  };
  return [draw(false), draw(true)] as const;
}
type Sheet = { x: number; y: number; far: number; turn: number; lean: number; vx: number; vy: number; spin: number; phase: number; kind: number };
/** Invoices that fly by. The cursor is the scanner: under it, paper becomes data. */
export function Papers({ className }: { className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current!, frame = element.parentElement!, c = element.getContext("2d"); if (!c) return;
    const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches, dots = Math.min(2, devicePixelRatio || 1); let drawn: (readonly [HTMLCanvasElement, HTMLCanvasElement])[] = [], width = 0, height = 0, call = 0, last = 0, time = 0, isSeen = true; const scan = { x: 0, y: 0, fx: 0, fy: 0, isIn: false };
    const sheets: Sheet[] = Array.from({ length: 9 }, (_, index) => ({ x: 0.5 + ((index * 0.37) % 1) * 0.6, y: (index * 0.618) % 1, far: [1, 0.62, 0.82, 0.5, 0.92, 0.7, 0.56, 0.78, 0.66][index]!, turn: Math.sin(index * 2.3) * 0.3, lean: 0, vx: 0, vy: 0, spin: 0, phase: index * 1.7, kind: index % made.length })).sort((a, b) => a.far - b.far);
    const put = (one: Sheet, isRead: boolean) => { const k = one.far * (width < 640 ? 0.72 : 1.06), flip = Math.cos(time * 0.5 + one.phase) * 0.24 + one.lean; c.save(); c.translate(one.x * width, one.y * height); c.rotate(one.turn + Math.sin(time * 0.4 + one.phase) * 0.06); c.transform(k * (1 - Math.abs(flip) * 0.3), flip * 0.22, 0, k, 0, 0); if (!isRead) { c.shadowColor = "rgb(18 32 58 / .25)"; c.shadowBlur = 26 * k * dots; c.shadowOffsetY = 12 * k * dots; } c.drawImage(drawn[one.kind]![isRead ? 1 : 0], -wide / 2, -high / 2, wide, high); c.restore(); };
    const draw = (now: number) => {
      const step = Math.max(0, Math.min(0.05, (now - last) / 1000 || 0)); last = now; time += step; const beat = { x: width * (width < 900 ? 0.5 + Math.sin(time * 0.5) * 0.35 : 0.72 + Math.sin(time * 0.5) * 0.17), y: height * (width < 768 ? 0.78 + Math.cos(time * 0.37) * 0.06 : 0.5 + Math.cos(time * 0.37) * 0.2) }, goal = scan.isIn ? scan : beat; const ox = scan.fx, oy = scan.fy; scan.fx += (goal.x - scan.fx) * (last && step ? Math.min(1, step * 9) : 1); scan.fy += (goal.y - scan.fy) * (step ? Math.min(1, step * 9) : 1); const wind = step ? [(scan.fx - ox) / step, (scan.fy - oy) / step] : [0, 0];
      c.setTransform(dots, 0, 0, dots, 0, 0); c.clearRect(0, 0, width, height);
      for (const one of sheets) {
        const dx = one.x * width - scan.fx, dy = one.y * height - scan.fy, near = Math.exp(-(dx * dx + dy * dy) / 26_000); one.vx += wind[0]! * near * 0.012 * step * 60; one.vy += wind[1]! * near * 0.012 * step * 60; one.spin += (wind[0]! * dy - wind[1]! * dx) * near * -0.0000002 * step * 60; const calm = Math.exp(-step * 1.8); one.vx *= calm; one.vy *= calm; one.spin *= calm; one.lean += (Math.max(-0.6, Math.min(0.6, one.vx * 0.004)) - one.lean) * Math.min(1, step * 5);
        one.x += ((one.vx - 16 * one.far) * step) / Math.max(1, width); one.y += ((one.vy + Math.sin(time * 0.7 + one.phase) * 9) * step) / Math.max(1, height); one.turn += one.spin * step * 60; one.turn = Math.max(-0.55, Math.min(0.55, one.turn)); one.turn -= one.turn * step * 0.12; one.y += (Math.max(width < 768 ? 0.66 : 0.2, Math.min(width < 768 ? 0.88 : 0.8, one.y)) - one.y) * Math.min(1, step * 2);
        const edge = (wide * one.far) / Math.max(1, width); if (one.x < (width < 900 ? 0 : 0.47) - edge * 0.3) { one.x = 1 + edge; one.y = Math.random() * 0.6 + 0.2; one.turn = (Math.random() - 0.5) * 0.6; } if (one.x > 1 + edge * 1.2) one.x = 1 + edge; put(one, false);
      }
      // The window of the scanner: the same sheets once more, but read.
      const w = width < 640 ? 150 : 250, h = width < 640 ? 130 : 210, x = scan.fx - w / 2, y = scan.fy - h / 2; c.save(); c.beginPath(); c.roundRect(x, y, w, h, 7); c.clip(); c.fillStyle = "rgb(18 32 58 / .1)"; c.fillRect(x, y, w, h); for (const one of sheets) put(one, true); const line = y + ((time * 0.6) % 1) * h, beam = c.createLinearGradient(0, line - 34, 0, line); beam.addColorStop(0, "rgb(143 240 196 / 0)"); beam.addColorStop(1, "rgb(143 240 196 / .5)"); c.fillStyle = beam; c.fillRect(x, line - 34, w, 34); c.fillStyle = "#33d796"; c.fillRect(x, line, w, 2); c.restore();
      c.strokeStyle = green; c.lineWidth = 3.5; c.lineCap = "round"; for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]] as const) { c.beginPath(); c.moveTo(cx, cy + 24 * sy); c.lineTo(cx, cy + 6 * sy); c.quadraticCurveTo(cx, cy, cx + 6 * sx, cy); c.lineTo(cx + 24 * sx, cy); c.stroke(); }
      call = !isStill && isSeen && !document.hidden ? requestAnimationFrame(draw) : 0;
    };
    const wakeUp = () => { if (!call && drawn.length > 0) { last = performance.now(); call = requestAnimationFrame(draw); } }, size = new ResizeObserver(() => { width = frame.clientWidth; height = frame.clientHeight; element.width = width * dots; element.height = height * dots; if (!scan.fx) { scan.fx = width * 0.72; scan.fy = height * (width < 768 ? 0.78 : 0.5); if (width < 768) for (const [index, one] of sheets.entries()) { one.x = (index * 0.37) % 1; one.y = 0.66 + ((index * 0.618) % 1) * 0.22; } } wakeUp(); }); size.observe(frame);
    const place = (event: PointerEvent) => { const box = element.getBoundingClientRect(); scan.x = event.clientX - box.left; scan.y = event.clientY - box.top; scan.isIn = scan.y < box.height; wakeUp(); }, out = () => { scan.isIn = false; }, seen = new IntersectionObserver(([entry]) => { isSeen = entry!.isIntersecting; if (isSeen) wakeUp(); }); seen.observe(frame);
    void document.fonts.ready.then(() => { drawn = made.map((one) => pictures(one, dots * 1.2)); wakeUp(); }); const area = frame.parentElement!; area.addEventListener("pointermove", place); area.addEventListener("pointerleave", out); document.addEventListener("visibilitychange", wakeUp);
    return () => { cancelAnimationFrame(call); size.disconnect(); seen.disconnect(); area.removeEventListener("pointermove", place); area.removeEventListener("pointerleave", out); document.removeEventListener("visibilitychange", wakeUp); drawn = []; };
  }, []);
  return <div aria-hidden className={className}><canvas ref={canvas} className="size-full" /></div>;
}
