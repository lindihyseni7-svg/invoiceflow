import { isIban, taxIdProblem } from "./bank";
import { parseDate } from "./dates";
import { companyForms, customerLabels, labels, plain } from "./labels";
import { boxOf, piecesOf, rowsOf, shared, sureOf, textOf, type Row } from "./layout";
import { cents, money, parseMoney } from "./money";
import { headOf, readLines } from "./table";
import type { Box, FieldName, Fields, Found, Language, Paper, Reading, Word } from "./types";

type Labelled = keyof typeof labels;
type Match = { field: Labelled; language: Language | null; weight: number; row: Row; from: number; to: number; box: Box; text: string };
type Candidate = Found & { box: Box; row: Row };

const phrases = (Object.entries(labels) as [Labelled, (typeof labels)[Labelled]][]).flatMap(([field, list]) => list.map(([phrase, language, weight]) => ({ field, phrase, language, weight })));
const byPhrase = Map.groupBy(phrases, ({ phrase }) => phrase);

/** "Nr:2026/14" is a label and a value without a space between them. */
function split(paper: Paper): Paper {
  return { ...paper, words: paper.words.flatMap((word) => {
    const match = /^([^\d:]{2,}:)(\S+)$/.exec(word.text);
    if (!match || /^https?:/.test(word.text)) return [word];
    const share = match[1]!.length / word.text.length;
    return [{ ...word, text: match[1]!, w: word.w * share }, { ...word, text: match[2]!, x: word.x + word.w * share, w: word.w * (1 - share) }];
  }) };
}

function findLabels(rows: Row[]): Match[] {
  return rows.flatMap((row) => {
    const pieces = piecesOf(row), starts = new Set(pieces.map((piece) => piece[0]));
    const all: Match[] = [];
    for (let from = 0; from < row.words.length; from++) for (let count = 1; count <= 5 && from + count <= row.words.length; count++) {
      const words = row.words.slice(from, from + count);
      // A label is written in one piece.
      if (count > 1 && words.slice(1).some((word) => starts.has(word) )) break;
      for (const { field, language, weight } of byPhrase.get(plain(textOf(words))) ?? []) all.push({ field, language, row, from, to: from + count, box: boxOf(words), text: textOf(words).replace(/[:\s]+$/, ""), weight: weight * (starts.has(words[0]) ? 1 : 0.6) });
    }
    // "Total" inside of "Total VAT" doesn't count.
    return all.filter((one) => !all.some((other) => other.to - other.from > one.to - one.from && other.from <= one.from && other.to >= one.to));
  });
}

type Read = (words: Word[]) => { value: string; words: Word[] } | null;
const joined = (words: Word[], most: number, read: (text: string) => string | null): { value: string; words: Word[] } | null => {
  for (let from = 0; from < Math.min(words.length, 3); from++) for (let count = Math.min(most, words.length - from); count > 0; count--) {
    const part = words.slice(from, from + count), value = read(textOf(part));
    if (value !== null) return { value, words: part };
  }
  return null;
};
const readDate: Read = (words) => joined(words, 4, (text) => parseDate(text.replace(/^[:.\s]+/, "")));
/** Of several numbers in a row the last one is the amount: "VAT 18% of 200.00: 36.00". */
const readMoney: Read = (words) => {
  for (let to = words.length; to > 0; to--) for (let from = Math.max(0, to - 3); from < to; from++) {
    const part = words.slice(from, to), text = textOf(part);
    // A rate stands before the amount: "18% 219.87" is not eighteen thousand.
    if (part.some((word) => word.text.includes("%")) || !/\d/.test(part[0]!.text + part.at(-1)!.text)) continue;
    const value = parseMoney(text);
    if (value !== null && /[.,]\d{2}(\D|$)|^\D*\d+\D*$/.test(text)) return { value, words: part };
  }
  return null;
};
const readNumber: Read = (words) => {
  const [first, second] = words.filter(({ text }) => /[a-z0-9]/i.test(text));
  if (!first) return null;
  const tidy = (text: string) => text.replace(/^[#:.]+|[:,.;]+$/g, "");
  const isPrefix = /^[a-z]{1,5}[-.]?$/i.test(first.text) && second !== undefined && /^\d[\w/-]*$/.test(second.text) && plain(first.text) !== "nr" && plain(first.text) !== "no";
  const used = isPrefix ? [first, second] : /^(nr|no|#)\.?:?$/i.test(first.text) && second ? [second] : [first];
  const value = tidy(textOf(used));
  return /\d/.test(value) && /^[A-Z0-9][A-Z0-9 ./_-]{0,39}$/i.test(value) && parseDate(value) === null && !/^\d+[.,]\d{2}$/.test(value) ? { value, words: used } : null;
};
const taxShape = /^(?:DE\d{9}|ATU\d{8}|GB\d{9}(?:\d{3})?|[A-Z]\d{8}[A-Z]|\d{9}|(?:FR|IT|NL|BE|HR|SI|BG|RO|PL|CZ|SK|HU|SE|DK|FI|IE|PT|ES|GR|EL|LU)[A-Z0-9]{8,12})$/;
const readTaxId: Read = (words) => joined(words, 4, (text) => { const id = text.replace(/[\s.:-]/g, "").toUpperCase(); return taxShape.test(id) ? id : null; });
const readReference: Read = (words) => { const piece = words.slice(0, 5), value = textOf(piece).replace(/^[:\s]+/, ""); return /\d/.test(value) && value.length <= 40 && parseDate(value) === null ? { value, words: piece } : null; };
const readers: Partial<Record<Labelled, Read>> = { number: readNumber, issued: readDate, due: readDate, net: readMoney, tax: readMoney, gross: readMoney, supplierTaxId: readTaxId, reference: readReference };

function candidatesOf(field: Labelled, matches: Match[], rows: Row[]): Candidate[] {
  const read = readers[field];
  if (!read) return [];
  const isAmount = field === "net" || field === "tax" || field === "gross";
  return matches.filter((match) => match.field === field).flatMap((match) => {
    const found: Candidate[] = [];
    const add = (result: ReturnType<Read>, row: Row, factor: number) => {
      if (!result) return;
      const one: Candidate ={ value: result.value, box: boxOf(result.words), row, sure: match.weight * factor * sureOf(result.words) * (field === "number" && result.value.length < 3 ? 0.5 : 1), method: "LABEL", label: match.text };
      found.push(one);
      // In a photo the comma can be too small to see: "1,50" becomes "150". Only a sum that fits can prove it.
      if (isAmount && one.sure < match.weight * factor && !/[.,]\d{2}(\D|$)/.test(textOf(result.words))) found.push({ ...one, value: money(cents(one.value) / 100n), sure: one.sure * 0.9 });
    };
    // To the right, but not behind the next label.
    const next = Math.min(match.row.words.length, ...matches.filter((other) => other.row === match.row && other.from >= match.to && other.field !== field && !(isAmount && other.field !== "gross")).map(({ from }) => from));
    const right = match.row.words.slice(match.to, next);
    const near = right[0] && !isAmount ? right.filter((word, index) => index === 0 || word.x - (right[index - 1]!.x + right[index - 1]!.w) < 26) : right;
    if (near.length > 0 && (isAmount || near[0]!.x - (match.box.x + match.box.w) < 220)) add(read(near), match.row, 1);
    // Below: one of the next rows, where it starts under the label.
    if (found.length === 0) for (const row of rows) {
      if (row.page !== match.row.page || row.y <= match.row.y + match.row.h * 0.5 || row.y - (match.row.y + match.row.h) > match.row.h * 2.6) continue;
      const piece = piecesOf(row).find((words) => { const box = boxOf(words); return shared(box, match.box) > 0.35 || Math.abs(box.x - match.box.x) < 5; });
      if (piece && !matches.some((other) => other.row === row && row.words[other.from] === piece[0])) { add(read(piece), row, 0.93); if (found.length > 0) break; }
    }
    return found;
  });
}
const best = (list: Candidate[]) => list.reduce<Candidate | undefined>((top, one) => (!top || one.sure > top.sure ? one : top), undefined);
const found = (candidate: Candidate, sure = candidate.sure): Found => ({ value: candidate.value, box: candidate.box, sure: Math.min(0.99, sure), method: candidate.method, ...(candidate.label && { label: candidate.label }) });

/** The three totals prove each other. When net and tax make the gross amount, they are the right ones. */
function readTotals(matches: Match[], rows: Row[]): Fields {
  const net = candidatesOf("net", matches, rows), tax = candidatesOf("tax", matches, rows), gross = candidatesOf("gross", matches, rows);
  // Two rates give two rows with tax, and together they are the tax.
  const byRate = [...Map.groupBy(tax, ({ row }) => row).values()].slice(0, 4), sums = byRate.length > 1 ? byRate.reduce<Candidate[][]>((all, options) => all.flatMap((some) => options.slice(0, 3).map((one) => [...some, one])), [[]]) : [];
  for (const rated of sums) tax.push({ ...rated[0]!, value: money(rated.reduce((sum, { value }) => sum + cents(value), 0n)), box: rated.every(({ box }) => box.page === rated[0]!.box.page) ? boxOf(rated.map(({ box }) => box)) : rated[0]!.box, sure: 0.7, method: "SUM" });
  let top: { score: number; net?: Candidate; tax?: Candidate; gross?: Candidate } = { score: -1 };
  for (const a of [undefined, ...net]) for (const b of [undefined, ...tax]) for (const c of [undefined, ...gross]) {
    const fits = a && b && c && cents(a.value) + cents(b.value) === cents(c.value);
    // Without that proof, the gross amount is the biggest of the three.
    const odd = (a && c && cents(a.value) > cents(c.value) && cents(c.value) > 0n) || (b && c && cents(b.value) >= cents(c.value) && cents(c.value) > 0n);
    const score = (a?.sure ?? 0) + (b?.sure ?? 0) + (c?.sure ?? 0) + (fits ? 2 : 0) - (odd ? 0.4 : 0) + (c ? Number(c.row.page) * 0.02 : 0);
    if (score > top.score) top = { score, ...(a && { net: a }), ...(b && { tax: b }), ...(c && { gross: c }) };
  }
  const isProved = top.net && top.tax && top.gross && cents(top.net.value) + cents(top.tax.value) === cents(top.gross.value);
  const sure = (candidate: Candidate) => (isProved ? Math.max(candidate.sure, 0.98) : candidate.sure * 0.85);
  const fields: Fields = { ...(top.net && { net: found(top.net, sure(top.net)) }), ...(top.tax && { tax: found(top.tax, sure(top.tax)) }), ...(top.gross && { gross: found(top.gross, sure(top.gross)) }) };
  const sum = (value: bigint): Found => ({ value: money(value), box: null, sure: 0.7, method: "SUM" });
  if (fields.net && fields.gross && !fields.tax && cents(fields.gross.value) >= cents(fields.net.value)) fields.tax = sum(cents(fields.gross.value) - cents(fields.net.value));
  else if (fields.gross && fields.tax && !fields.net) fields.net = sum(cents(fields.gross.value) - cents(fields.tax.value));
  return fields;
}

/** The place where the customer is written. Names and tax numbers in there belong to somebody else. */
function customerBlocks(rows: Row[]): Box[] {
  return rows.flatMap((row) => piecesOf(row).filter((piece) => { const text = plain(textOf(piece)); return customerLabels.includes(text) || customerLabels.slice(0, -1).some((label) => text.startsWith(`${label} `) && piece.length < 9); }).map((piece) => { const box = boxOf(piece); return { ...box, x: box.x - 8, y: box.y - 1, w: Math.max(box.w, 175), h: 96 }; }));
}
const isInside = (box: Box, blocks: Box[]) => blocks.some((block) => block.page === box.page && box.y >= block.y && box.y <= block.y + block.h && box.x >= block.x && box.x <= block.x + block.w);

function readSupplier(rows: Row[], blocks: Box[], height: number, own: string): Fields {
  const pieces = rows.filter(({ page }) => page === 0).flatMap((row) => piecesOf(row).map((words) => ({ words, box: boxOf(words), text: textOf(words) }))).filter(({ box, text }) => !isInside(box, blocks) && !(own && plain(text).startsWith(own)));
  const biggest = Math.max(...pieces.map(({ box }) => box.h), 1);
  const scored = pieces.map((piece) => {
    const name = companyForms.exec(piece.text), isTop = piece.box.y < height * 0.3, isFoot = piece.box.y > height * 0.82;
    let score = (name ? 0.6 : 0) + (isTop ? 0.2 : isFoot ? 0.1 : 0) + (piece.box.h / biggest) * 0.15;
    // The small row above the address of a letter: name, street and town of the sender.
    if (name && isTop && /\s[·•|]\s/.test(piece.text)) score += 0.3;
    if (!name && (!isTop || /\d|@|www/.test(piece.text) || piece.text.length < 4 || byPhrase.has(plain(piece.text)) || /^(tax )?(invoice|rechnung|fature|fatura|original|copy|kopje)\b/.test(plain(piece.text)))) score = 0;
    return { ...piece, score, name };
  });
  const top = scored.reduce<(typeof scored)[number] | undefined>((high, one) => (one.score > (high?.score ?? 0) ? one : high), undefined);
  if (!top) return {};
  // "Muster GmbH · Hauptstr. 1 · 10115 Berlin" has all of it in one row.
  const parts = top.text.split(/\s+[·•|–]\s+/), name = parts[0]!.replace(/,$/, "");
  const count = parts.length > 1 ? parts[0]!.split(" ").length : top.words.length, words = top.words.slice(0, count);
  const fields: Fields = { supplierName: { value: name.slice(0, 120), box: boxOf(words), sure: Math.min(0.97, (top.name ? 0.88 : 0.5) + (top.score > 0.9 ? 0.08 : 0)) * sureOf(words), method: "PLACE" } };
  if (parts.length > 1) { const rest = top.words.slice(count + 1); fields.supplierAddress = { value: parts.slice(1).filter((part) => !/@|www|tel/i.test(part)).join(", "), box: boxOf(rest), sure: 0.85 * sureOf(rest), method: "PLACE" }; return fields; }
  const below = pieces.filter(({ box }) => box.y > top.box.y && box.y - (top.box.y + top.box.h) < 46 && (Math.abs(box.x - top.box.x) < 6 || Math.abs(box.x + box.w - top.box.x - top.box.w) < 6)).sort((a, b) => a.box.y - b.box.y);
  const address: typeof below = [];
  for (const piece of below) {
    if (/@|www\.|\btel\b|phone|telefon|iban|:/i.test(piece.text) || taxShape.test(piece.text.replace(/\W/g, "").slice(-11)) || byPhrase.has(plain(piece.text))) break;
    if (/[a-z]/i.test(piece.text)) address.push(piece);
    if (address.length === 3) break;
  }
  if (address.some(({ text }) => /\d/.test(text))) { const all = address.flatMap((piece) => piece.words); fields.supplierAddress = { value: address.map(({ text }) => text.replace(/,$/, "")).join(", ").slice(0, 200), box: boxOf(all), sure: 0.85 * sureOf(all), method: "PLACE" }; }
  return fields;
}

/** Recognized text mixes up letters and digits that look the same. The check digits say whether the other reading is right. */
function repaired(iban: string): string | null {
  const digits = (text: string) => text.replace(/[OQ]/g, "0").replace(/[IL]/g, "1").replace(/S/g, "5").replace(/B/g, "8").replace(/Z/g, "2");
  const tries = [iban, iban.slice(0, 2) + digits(iban.slice(2, 4)) + iban.slice(4), iban.slice(0, 2) + digits(iban.slice(2)), iban.slice(0, 2) + digits(iban.slice(2)).replace("00", "0")];
  return tries.find(isIban) ?? null;
}

function readIban(rows: Row[], blocks: Box[]): Found | null {
  for (const row of rows) for (let from = 0; from < row.words.length; from++) {
    if (!/^[A-Z]{2}[\dOQILSBZ]{2}/.test(row.words[from]!.text)) continue;
    for (let count = 1; count <= 9 && from + count <= row.words.length; count++) {
      const words = row.words.slice(from, from + count), text = textOf(words).replace(/[\s,;]/g, "").toUpperCase();
      const iban = sureOf(words) < 1 ? repaired(text) : isIban(text) ? text : null;
      if (iban && !isInside(boxOf(words), blocks)) return { value: iban, box: boxOf(words), sure: 0.99 * Math.max(0.9, sureOf(words)), method: "PATTERN", label: "IBAN" };
    }
  }
  // A wrong one that stands behind the word IBAN is worth a look too. The checks say what is wrong with it.
  for (const row of rows) for (const [index, word] of row.words.entries()) {
    if (plain(word.text) !== "iban") continue;
    const words = row.words.slice(index + 1).filter((one, at, all) => at === 0 || one.x - (all[at - 1]!.x + all[at - 1]!.w) < one.h * 1.6), text = textOf(words).replace(/\s/g, "").toUpperCase();
    if (/^[A-Z]{2}[A-Z0-9]{13,32}$/.test(text) && !isInside(boxOf(words), blocks)) return { value: text, box: boxOf(words), sure: 0.4, method: "LABEL", label: "IBAN" };
  }
  return null;
}

const currencies: [RegExp, string][] = [[/€|\bEUR\b|\beuro\b/i, "EUR"], [/\$|\bUSD\b/, "USD"], [/£|\bGBP\b/, "GBP"], [/\bCHF\b/, "CHF"], [/\bALL\b|\blek[eë]?\b/i, "ALL"]];
function readCurrency(rows: Row[], gross: Found | undefined): Found | null {
  const counts = new Map<string, { count: number; box: Box; words: Word[] }>();
  for (const row of rows) for (const word of row.words) for (const [sign, code] of currencies) if (sign.test(word.text)) {
    const now = counts.get(code) ?? { count: 0, box: boxOf([word]), words: [word] };
    // The one beside the total says most.
    const isNear = gross?.box && gross.box.page === row.page && Math.abs(gross.box.y - row.y) < 4;
    if (isNear) now.box = boxOf([word]);
    counts.set(code, { ...now, count: now.count + (isNear ? 5 : 1) });
  }
  const top = [...counts].sort((a, b) => b[1].count - a[1].count);
  return top[0] ? { value: top[0][0], box: top[0][1].box, sure: (top.length === 1 ? 0.97 : 0.8) * sureOf(top[0][1].words), method: "PATTERN" } : null;
}

/** The own company is the customer on every invoice, so its name is never the supplier. */
export function extract(paper: Paper, own = ""): Reading {
  const rows = rowsOf(split(paper)), heads = new Set(rows.filter((row) => headOf(row) !== null)), matches = findLabels(rows).filter(({ row }) => !heads.has(row)), blocks = customerBlocks(rows);
  const outside = matches.filter(({ box }) => !isInside(box, blocks));
  const fields: Fields = { ...readTotals(matches, rows), ...readSupplier(rows, blocks, paper.pages[0]?.height ?? 842, plain(own)) };
  for (const field of ["number", "issued", "due", "supplierTaxId", "reference"] as const satisfies FieldName[]) { const top = best(candidatesOf(field, field === "supplierTaxId" ? outside : matches, rows)); if (top) fields[field] = found(top); }
  // A date with no label at all, and only one of them: it is the date of the invoice.
  if (!fields.issued) {
    const dates = rows.flatMap((row) => row.words.map((_, from) => joined(row.words.slice(from, from + 3), 3, parseDate)).filter((one) => one !== null));
    const other = dates.find(({ value }) => value !== fields.due?.value);
    if (other) fields.issued = { value: other.value, box: boxOf(other.words), sure: 0.45 * sureOf(other.words), method: "PATTERN" };
  }
  if (fields.issued && fields.due && fields.issued.box && fields.due.box && fields.issued.value === fields.due.value && Math.abs(fields.issued.box.y - fields.due.box.y) < 1 && Math.abs(fields.issued.box.x - fields.due.box.x) < 1) delete fields.due;
  if (fields.supplierTaxId && taxIdProblem(fields.supplierTaxId.value) === null) fields.supplierTaxId.sure = Math.min(0.98, fields.supplierTaxId.sure + 0.05);
  // The form of some tax numbers is so clear that they need no label.
  if (!fields.supplierTaxId) for (const row of rows) for (const word of row.words) if (/^(?:DE\d{9}|ATU\d{8}|GB\d{9})$/.test(word.text) && taxIdProblem(word.text) === null && !isInside(word, blocks)) fields.supplierTaxId = { value: word.text, box: boxOf([word]), sure: 0.8 * word.sure, method: "PATTERN" };
  const iban = readIban(rows, blocks), currency = readCurrency(rows, fields.gross);
  if (iban) fields.iban = iban;
  if (currency) fields.currency = currency;
  if (fields.reference && fields.reference.value === fields.number?.value) delete fields.reference;
  const counts = new Map<Language, number>();
  for (const { language, weight } of matches) if (language) counts.set(language, (counts.get(language) ?? 0) + weight);
  const language = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, lines = readLines(rows);
  // Albanian has no é. In a photo it is an ë that lost a dot.
  if (language === "sq") { const fix = (text: string) => text.replace(/é/g, "ë"); for (const field of Object.values(fields)) field.value = fix(field.value); for (const line of lines) line.description = fix(line.description); }
  return { fields, lines, language };
}
