import { extract } from "../engine/extract";
import { useLessons as withLessons } from "../engine/learn";
import type { Lesson, Paper, Reading } from "../engine/types";
import { readXml } from "./einvoice";
import { readPdf } from "./pdf";
import { readPhoto, readScan } from "./photo";
import { readSheet, sheetPaper } from "./sheet";

export const kinds = ["PDF", "IMAGE", "SHEET", "XML"] as const;
export type Kind = (typeof kinds)[number];
/** Where the words came from: text inside of the file, recognized letters, or an electronic invoice. */
export type Source = "TEXT" | "PHOTO" | "DATA";

/** The first bytes say what a file is. Its name can say anything. */
export function kindOf(bytes: Uint8Array): Kind | null {
  const start = String.fromCharCode(...bytes.slice(0, 200));
  if (start.slice(0, 5) === "%PDF-") return "PDF";
  if (start.startsWith("\x89PNG\r\n") || start.startsWith("\xff\xd8\xff")) return "IMAGE";
  if (start.startsWith("PK\x03\x04")) return "SHEET";
  if (/^(ï»¿)?\s*<(\?xml|\w*:?(Invoice|CrossIndustryInvoice))/.test(start)) return "XML";
  return null;
}

export class Unreadable extends Error {}

/** The words are kept, so an invoice can be read again after somebody showed a place, without the slow part. */
export async function open(bytes: Uint8Array, kind: Kind): Promise<{ paper: Paper; data: Reading | null; source: Source }> {
  if (kind === "XML") { const data = readXml(new TextDecoder().decode(bytes)); if (!data) throw new Unreadable("This XML file is not an invoice in the UBL or CII form."); return { paper: { pages: [], words: [] }, data, source: "DATA" }; }
  if (kind === "SHEET") { let rows; try { rows = readSheet(bytes); } catch { throw new Unreadable("This is not an Excel file that can be opened. Only .xlsx works, not the old .xls."); } if (rows.length === 0) throw new Unreadable("The first sheet of this file is empty."); return { paper: sheetPaper(rows), data: null, source: "TEXT" }; }
  if (kind === "IMAGE") { let paper; try { paper = await readPhoto(bytes); } catch { throw new Unreadable("This picture can’t be opened."); } if (paper.words.length < 5) throw new Unreadable("There is no readable text in this picture. A sharper photo from straight above helps."); return { paper, data: null, source: "PHOTO" }; }
  let file;
  try { file = await readPdf(bytes); } catch (error) {
    const reason = error instanceof Error ? `${error.name} ${error.message}` : "";
    throw new Unreadable(/PAGES/.test(reason) ? "This PDF has more than 30 pages." : /Password/i.test(reason) ? "This PDF is locked with a password." : "This PDF is damaged and can’t be opened.");
  }
  const { attachments, ...paper } = file;
  const data = attachments.filter(({ name }) => /\.xml$/i.test(name)).map(({ content }) => readXml(new TextDecoder().decode(content))).find((one) => one !== null) ?? null;
  if (paper.words.length >= 8) return { paper, data, source: data ? "DATA" : "TEXT" };
  const scan = await readScan(bytes);
  if (scan.words.length < 5 && !data) throw new Unreadable("There is no readable text on these pages.");
  return { paper: scan, data, source: data ? "DATA" : "PHOTO" };
}

/** Data of an electronic invoice wins, but its places on the paper still come from the engine. */
export function understand(paper: Paper, data: Reading | null, lessons: Lesson[], own: string): Reading {
  const seen = paper.words.length > 0 ? extract(paper, own) : { fields: {}, lines: [], language: null };
  if (!data) return { ...seen, fields: withLessons(paper, seen.fields, lessons) };
  const fields = Object.fromEntries(Object.entries(data.fields).map(([name, field]) => { const same = seen.fields[name as keyof typeof seen.fields]; return [name, { ...field, box: same?.value === field.value ? same.box : null }]; }));
  return { fields, language: seen.language, lines: data.lines.map((line, index) => ({ ...line, box: data.lines.length === seen.lines.length ? (seen.lines[index]?.box ?? null) : null })) };
}
