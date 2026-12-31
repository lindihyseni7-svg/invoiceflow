import { columnLabels, labels, plain, type ColumnName } from "./labels";
import { boxOf, piecesOf, shared, textOf, type Row } from "./layout";
import { cents, parseMoney, parseNumber, times } from "./money";
import type { Box, Line, Word } from "./types";

type Column = { name: ColumnName; from: number; to: number; box: Box };
const names = Object.entries(columnLabels) as [ColumnName, string[]][];
const ends = [...labels.net, ...labels.gross].filter(([, , weight]) => weight >= 0.75).map(([phrase]) => phrase);

/** A row is the head of a table when at least three of its pieces are names of columns, and one is an amount or a description. */
export function headOf(row: Row): Column[] | null {
  const found: { name: ColumnName; box: Box }[] = [];
  const words = row.words;
  for (let index = 0; index < words.length; ) {
    let match: { name: ColumnName; count: number } | null = null;
    for (let count = Math.min(3, words.length - index); count > 0 && !match; count--) {
      const phrase = plain(textOf(words.slice(index, index + count))) || textOf(words.slice(index, index + count));
      const fits = names.filter(([, phrases]) => phrases.includes(phrase)).map(([name]) => name);
      // "Total" is the last column, "Nr" the first one. A name that is taken already goes to the next that fits.
      const name = fits.find((one) => !found.some((other) => other.name === one));
      if (name) match = { name, count };
    }
    if (match) found.push({ name: match.name, box: boxOf(words.slice(index, index + match.count)) });
    index += match?.count ?? 1;
  }
  const has = (name: ColumnName) => found.some((one) => one.name === name);
  if (found.length < 3 || !has("amount") || !(has("description") || has("quantity"))) return null;
  // An amount column stands at the end. "Net" in the middle and "Total" after it are the price and the amount.
  return found.map(({ name, box }, index) => ({ name, box, from: index === 0 ? -Infinity : (found[index - 1]!.box.x + found[index - 1]!.box.w + box.x) / 2, to: index === found.length - 1 ? Infinity : (box.x + box.w + found[index + 1]!.box.x) / 2 }));
}

/** The column that shares most with the piece. Numbers hang on the right side of their column, texts on the left. */
function columnOf(piece: Word[], columns: Column[]): Column {
  const box = boxOf(piece), isNumber = parseNumber(textOf(piece)) !== null;
  const distance = ({ box: head, from, to }: Column) => {
    const edge = isNumber ? Math.min(Math.abs(head.x + head.w - box.x - box.w), Math.abs(head.x + head.w / 2 - box.x - box.w / 2), Math.abs(head.x - box.x)) : Math.abs(head.x - box.x);
    return edge - shared(head, box) * 20 + (box.x + box.w / 2 >= from && box.x + box.w / 2 <= to ? 0 : 15);
  };
  const usable = columns.filter(({ name }) => (isNumber ? true : name !== "amount" && name !== "unitPrice" && name !== "quantity" && name !== "taxRate"));
  return (usable.length > 0 ? usable : columns).reduce((best, column) => (distance(column) < distance(best) ? column : best));
}

export function readLines(rows: Row[]): Line[] {
  const lines: Line[] = [];
  let columns: Column[] | null = null, page = -1, isOver = false;
  for (const row of rows) {
    const head = headOf(row);
    if (head) { columns = head; page = row.page; isOver = false; continue; }
    if (!columns || isOver) continue;
    // A table goes on on the next page only below its repeated head.
    if (row.page !== page) { columns = null; continue; }
    const text = plain(textOf(row.words));
    if (ends.some((phrase) => text.startsWith(phrase)) && row.words.length < 9) { isOver = true; continue; }
    const cells = new Map<ColumnName, Word[]>();
    for (const piece of piecesOf(row)) {
      // "18 %" and "12 pcs" come in one piece with their number, and a long description can touch the quantity.
      const column = columnOf(piece, columns);
      cells.set(column.name, [...(cells.get(column.name) ?? []), ...piece]);
    }
    const cell = (name: ColumnName) => textOf(cells.get(name) ?? []);
    const amount = parseMoney(cell("amount")), last = lines.at(-1);
    if (amount === null) {
      // More words about the line above.
      const more = cell("description");
      if (more && last && last.box && last.box.page === row.page && row.y - (last.box.y + last.box.h) < row.h * 1.6 && cells.size <= 2) { last.description = `${last.description} ${more}`.slice(0, 300); last.box = boxOf([last.box, ...row.words]); }
      continue;
    }
    const quantityText = cell("quantity"), quantity = parseNumber(quantityText, "COUNT") ?? parseNumber(quantityText.split(" ")[0] ?? "", "COUNT");
    const unitPrice = parseNumber(cell("unitPrice"), "MONEY"), taxRate = parseNumber(cell("taxRate").replace("%", ""), "COUNT");
    // "1.500" is one and a half or fifteen hundred. The amount of the line knows which one.
    const thousands = quantity && /^\d{1,3}\.\d{3}$/.test(quantity) ? quantity.replace(".", "") : null;
    const isThousands = thousands && unitPrice && times(thousands, unitPrice) === cents(amount) && times(quantity!, unitPrice) !== cents(amount);
    const line: Line = { description: cell("description") || cell("position"), quantity: isThousands ? thousands : quantity, unitPrice, taxRate, amount, box: boxOf(row.words) };
    // Without a column for the price, or with one that can't be read, two numbers give the third.
    if (line.quantity && !line.unitPrice && Number(line.quantity) === 1) line.unitPrice = amount;
    if (!line.quantity && line.unitPrice && times("1", line.unitPrice) === times("1", amount)) line.quantity = "1";
    lines.push(line);
  }
  return lines.length > 0 ? lines : linesWithoutHead(rows);
}

/** Light letters on a dark bar are often lost in a photo, and with them the names of the columns. Then a row is a line when two of its numbers make a third one. */
function linesWithoutHead(rows: Row[]): Line[] {
  return rows.flatMap((row): Line[] => {
    const pieces = piecesOf(row).map((words) => ({ words, text: textOf(words) }));
    const numbers = pieces.filter(({ text }) => parseNumber(text) !== null), amount = parseMoney(numbers.at(-1)?.text ?? "");
    if (numbers.length < 3 || amount === null || pieces.at(-1)?.words !== numbers.at(-1)!.words) return [];
    for (let a = 0; a < numbers.length - 2; a++) for (let b = a + 1; b < numbers.length - 1; b++) for (const quantity of new Set([parseNumber(numbers[a]!.text, "COUNT")!, parseNumber(numbers[a]!.text)!])) {
      const unitPrice = parseNumber(numbers[b]!.text)!;
      const words = pieces.filter(({ text }) => /[a-z]{2}/i.test(text)).flatMap((piece) => piece.words);
      if (times(quantity, unitPrice) !== cents(amount) || words.length === 0 || cents(amount) === 0n) continue;
      return [{ description: textOf(words).replace(/^\d{1,3}\s/, ""), quantity, unitPrice, taxRate: numbers.length > b + 2 ? parseNumber(numbers[b + 1]!.text.replace("%", ""), "COUNT") : null, amount, box: boxOf(row.words) }];
    }
    return [];
  });
}
