import type { Box, Paper, Word } from "./types";

export type Row = { page: number; y: number; h: number; middle: number; words: Word[] };
/** Words on the same height are one row, from left to right. */
export function rowsOf(paper: Paper): Row[] {
  const rows: Row[] = [], slope = paper.slope ?? 0, middle = (word: Box) => word.y + word.h / 2 - word.x * slope;
  const sorted = paper.words.filter(({ text }) => text.trim()).sort((a, b) => a.page - b.page || middle(a) - middle(b) || a.x - b.x);
  for (const word of sorted) {
    const row = rows.at(-1);
    if (row && row.page === word.page && Math.abs(middle(word) - row.middle) < Math.min(row.h, word.h) * 0.6) { row.words.push(word); row.middle += (middle(word) - row.middle) / row.words.length; const y = Math.min(row.y, word.y); row.h = Math.max(row.y + row.h, word.y + word.h) - y; row.y = y; }
    else rows.push({ page: word.page, y: word.y, h: word.h, words: [word], middle: middle(word) });
  }
  for (const row of rows) row.words.sort((a, b) => a.x - b.x);
  return rows;
}

/** A row in pieces, cut where the space is wider than between two words. */
export function piecesOf(row: Row): Word[][] {
  const pieces: Word[][] = [];
  for (const word of row.words) {
    const piece = pieces.at(-1), before = piece?.at(-1);
    if (before && word.x - (before.x + before.w) < Math.max(before.h * 0.95, word.h * 0.95, 6.2)) piece!.push(word); else pieces.push([word]);
  }
  return pieces;
}
export const textOf = (words: Word[]) => words.map(({ text }) => text).join(" ").replace(/\s+/g, " ").trim();
export function boxOf(words: Box[]): Box {
  const x = Math.min(...words.map((word) => word.x)), y = Math.min(...words.map((word) => word.y));
  return { page: words[0]!.page, x, y, w: Math.max(...words.map((word) => word.x + word.w)) - x, h: Math.max(...words.map((word) => word.y + word.h)) - y };
}
export const sureOf = (words: Word[]) => Math.min(...words.map(({ sure }) => sure));
/** How much two boxes share from left to right, compared to the smaller one. */
export function shared(a: Box, b: Box) { return Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) / Math.max(1, Math.min(a.w, b.w)); }
