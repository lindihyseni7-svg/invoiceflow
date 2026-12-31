import { parseDate } from "./dates";
import { boxOf, rowsOf, sureOf, textOf } from "./layout";
import { plain } from "./labels";
import { parseMoney } from "./money";
import { fieldNames, type Box, type FieldName, type Fields, type Lesson, type Paper, type Word } from "./types";

/** Letters and digits only, so the same supplier is found again when its name is written a little differently. */
export const supplierKey = (name: string) => plain(name).replace(/\b(gmbh|ug|ag|kg|ltd|limited|llc|inc|plc|sh p k|shpk|sh a|sha|n t p|ntp|b i|bi|d o o|doo|srl|co)\b/g, "").replace(/\s/g, "");

const overlaps = (word: Word, box: Box) => word.page === box.page && Math.min(word.x + word.w, box.x + box.w) - Math.max(word.x, box.x) > Math.min(word.w, box.w) * 0.5 && Math.min(word.y + word.h, box.y + box.h) - Math.max(word.y, box.y) > Math.min(word.h, box.h) * 0.5;
export const wordsIn = (paper: Paper, box: Box) => paper.words.filter((word) => overlaps(word, box)).sort((a, b) => (Math.abs(a.y - b.y) > a.h * 0.6 ? a.y - b.y : a.x - b.x));

/** The value in the plain form of its field, or null when it can't be one. */
export function tidy(field: FieldName, text: string): string | null {
  const bare = text.replace(/\s+/g, " ").trim();
  if (!bare) return null;
  if (field === "issued" || field === "due") return parseDate(bare);
  if (field === "net" || field === "tax" || field === "gross") return parseMoney(bare);
  if (field === "iban" || field === "supplierTaxId") return bare.replace(/[\s.:-]/g, "").toUpperCase();
  if (field === "currency") return /€|EUR/i.test(bare) ? "EUR" : /\$|USD/.test(bare) ? "USD" : /£|GBP/.test(bare) ? "GBP" : /CHF/.test(bare) ? "CHF" : /ALL|lek/i.test(bare) ? "ALL" : null;
  return bare.slice(0, 200);
}

/** Remembers a place by the nearest words that will be on the next invoice too: letters without digits, to the left or above. */
export function learn(paper: Paper, field: FieldName, box: Box): Lesson | null {
  const rows = rowsOf(paper).filter(({ page }) => page === box.page);
  let near: { anchor: string; box: Box; distance: number } | null = null;
  for (const row of rows) for (const [index, word] of row.words.entries()) {
    if (/\d/.test(word.text) || plain(word.text).length < 2 || overlaps(word, box)) continue;
    const after = row.words[index + 1], words = after && !/\d/.test(after.text) && after.x - word.x - word.w < word.h && !overlaps(after, box) ? [word, after] : [word];
    const one = boxOf(words), dx = Math.max(0, box.x - one.x - one.w), dy = Math.abs(box.y + box.h / 2 - one.y - one.h / 2);
    if (one.x > box.x + box.w || one.y > box.y + box.h) continue;
    // The same words twice on one page would be a guess.
    const anchor = plain(textOf(words));
    if (rows.flatMap((other) => other.words.map((_, at) => plain(textOf(other.words.slice(at, at + words.length))))).filter((text) => text === anchor).length > 1) continue;
    const distance = dx + dy * 3;
    if (!near || distance < near.distance) near = { anchor, box: one, distance };
  }
  if (!near || near.distance > 400) return null;
  return { field, page: box.page === 0 ? "FIRST" : "LAST", anchor: near.anchor, dx: box.x - near.box.x, dy: box.y - near.box.y, w: box.w, h: box.h };
}

/** Looks at the places that a person showed for this supplier before. They win against everything that was only guessed. */
export function useLessons(paper: Paper, fields: Fields, lessons: Lesson[]): Fields {
  const next: Fields = { ...fields };
  for (const lesson of lessons) {
    if (!fieldNames.includes(lesson.field)) continue;
    const page = lesson.page === "FIRST" ? 0 : paper.pages.length - 1, length = lesson.anchor.split(" ").length;
    for (const row of rowsOf(paper).filter((one) => one.page === page)) {
      const at = row.words.findIndex((_, index) => plain(textOf(row.words.slice(index, index + length))) === lesson.anchor);
      if (at < 0) continue;
      const anchor = boxOf(row.words.slice(at, at + length));
      // A longer number needs more space than the one it was learned from.
      const isRight = lesson.dx > 30 && Math.abs(lesson.dy) < 6, box = { page, x: anchor.x + lesson.dx - 4, y: anchor.y + lesson.dy - 1, w: lesson.w + (isRight ? 24 : 12), h: lesson.h + 2 };
      const words = wordsIn(paper, box), value = tidy(lesson.field, textOf(words));
      if (value !== null) next[lesson.field] = { value, box: boxOf(words), sure: 0.96 * sureOf(words), method: "LEARNED", label: lesson.anchor };
      break;
    }
  }
  return next;
}
