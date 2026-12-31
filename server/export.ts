import { PDFDocument, rgb, StandardFonts, type PDFPage } from "pdf-lib";
import { randomUUID } from "node:crypto";
import { isIban, writeIban } from "../engine/bank";
import { cents, money } from "../engine/money";
import type { Me } from "./auth";
import { sql } from "./db";
import { Problem } from "./errors";
import { where, type Filter } from "./lists";
import { log } from "./log";
import { writeSheet, type Cell } from "./sheet";

type Out = { id: string; number: string | null; supplier_name: string | null; supplier_tax_id: string | null; issued: string | null; due: string | null; currency: string | null; net: string | null; tax: string | null; gross: string | null; iban: string | null; reference: string | null; category: string | null; status: string; paid_at: Date | null; name: string; note: string | null };
const most = 1000;
const invoices = (me: Me, filter: Filter) => sql<Out[]>`select id, number, supplier_name, supplier_tax_id, issued, due, currency, net, tax, gross, iban, reference, category, status, paid_at, name, note from documents d where ${where(me, filter)} order by d.issued, d.id limit ${most}`;
const heads = ["Number", "Supplier", "Tax number", "Date", "Due", "Currency", "Net", "Tax", "Total", "IBAN", "Reference", "Category", "Status", "Paid", "File", "Note"];
const day = (at: Date | null) => at?.toISOString().slice(0, 10) ?? null;
const cells = (row: Out): (string | null)[] => [row.number, row.supplier_name, row.supplier_tax_id, row.issued, row.due, row.currency, row.net, row.tax, row.gross, row.iban, row.reference, row.category, row.status, day(row.paid_at), row.name, row.note];
/** A text that starts like a formula would run in Excel. The mark in front stops that. */
const csvCell = (value: string | null) => { const text = value ?? "", safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
const stamp = () => new Date().toISOString().slice(0, 10);

export type Format = "csv" | "xlsx" | "json" | "pdf";
export async function exportInvoices(me: Me, filter: Filter, format: Format): Promise<{ body: Uint8Array; type: string; name: string }> {
  const rows = await invoices(me, filter), name = `invoices-${stamp()}.${format}`, encode = (text: string) => new TextEncoder().encode(text);
  if (rows.length === 0) throw new Problem(422, "There is nothing to export with this filter.");
  const lines = rows.length > 0 && format !== "csv" && format !== "pdf" ? await sql<{ document_id: string; description: string; quantity: string | null; unit_price: string | null; tax_rate: string | null; amount: string | null }[]>`select document_id, description, quantity, unit_price, tax_rate, amount from lines where document_id in ${sql(rows.map(({ id }) => id))} order by document_id, position` : [];
  await log(sql, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "EXPORT", message: `exported ${rows.length} ${rows.length === 1 ? "invoice" : "invoices"} as ${format.toUpperCase()}` });
  if (format === "csv") return { name, type: "text/csv; charset=utf-8", body: encode(`\ufeff${[heads, ...rows.map(cells)].map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`) };
  if (format === "json") return { name, type: "application/json", body: encode(JSON.stringify(rows.map(({ id, paid_at, ...row }) => ({ ...row, paid_on: day(paid_at), lines: lines.filter(({ document_id }) => document_id === id).map(({ document_id: _, ...line }) => line) })), null, 2)) };
  if (format === "xlsx") {
    const number = (value: string | null): Cell => (value === null ? null : Number(value)), byId = new Map(rows.map((row) => [row.id, row]));
    return { name, type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", body: writeSheet([
      { name: "Invoices", rows: [heads, ...rows.map((row) => cells(row).map((value, index): Cell => (index >= 6 && index <= 8 ? number(value) : value)))] },
      { name: "Lines", rows: [["Invoice", "Supplier", "Description", "Quantity", "Unit price", "Tax %", "Amount"], ...lines.map((line): Cell[] => [byId.get(line.document_id)!.number, byId.get(line.document_id)!.supplier_name, line.description, number(line.quantity), number(line.unit_price), number(line.tax_rate), number(line.amount)])] },
    ]) };
  }
  return { name, type: "application/pdf", body: await report(me, rows) };
}

/** The fonts that every PDF reader has know Western European letters only. */
const latin = (text: string) => [...text.normalize("NFC")].map((letter) => (/[\x20-\x7e\u00a0-\u00ff€–—’“”…]/.test(letter) ? letter : (letter.normalize("NFD")[0]!.match(/[\x20-\x7e]/)?.[0] ?? "?"))).join("");
async function report(me: Me, rows: Out[]) {
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica), strong = await pdf.embedFont(StandardFonts.HelveticaBold), ink = rgb(0.06, 0.12, 0.24), gray = rgb(0.4, 0.45, 0.5), green = rgb(0.02, 0.47, 0.34);
  pdf.setTitle("Invoices"); pdf.setAuthor(latin(me.workspace));
  let page: PDFPage, y = 0;
  const text = (value: string, x: number, options: { right?: boolean; bold?: boolean; size?: number; gray?: boolean; most?: number } = {}) => { const face = options.bold ? strong : font, size = options.size ?? 8.5; let plain = latin(value); while (options.most && plain.length > 3 && face.widthOfTextAtSize(plain, size) > options.most) plain = `${plain.slice(0, -2).trimEnd()}…`; page.drawText(plain, { x: options.right ? x - face.widthOfTextAtSize(plain, size) : x, y, size, font: face, color: options.gray ? gray : ink }); };
  const start = () => { page = pdf.addPage([842, 595]); y = 548; text("Invoices", 40, { bold: true, size: 18 }); text(`${me.workspace} · ${stamp()}`, 802, { right: true, gray: true }); y -= 30; [["Date", 40], ["Supplier", 100], ["Number", 270], ["Due", 370], ["Category", 430], ["Status", 505]].forEach(([name, x]) => text(name as string, x as number, { bold: true })); [["Net", 640], ["Tax", 705], ["Total", 802]].forEach(([name, x]) => text(name as string, x as number, { bold: true, right: true })); y -= 6; page.drawLine({ start: { x: 40, y }, end: { x: 802, y }, thickness: 1.2, color: green }); y -= 14; };
  start();
  for (const row of rows) {
    if (y < 50) start();
    text(row.issued ?? "", 40); text(row.supplier_name ?? row.name, 100, { most: 162 }); text(row.number ?? "", 270, { most: 94 }); text(row.due ?? "", 370); text(row.category ?? "", 430, { most: 70 }); text(row.paid_at ? "Paid" : row.status.toLowerCase().replace("_", " "), 505);
    text(row.net ?? "", 640, { right: true }); text(row.tax ?? "", 705, { right: true }); text(`${row.gross ?? ""} ${row.currency ?? ""}`, 802, { right: true, bold: true }); y -= 15;
  }
  y -= 8; const sums = Map.groupBy(rows.filter(({ gross, currency }) => gross && currency), ({ currency }) => currency!);
  for (const [currency, list] of sums) { if (y < 50) start(); const sum = (name: "net" | "tax" | "gross") => money(list.reduce((total, row) => total + (row[name] ? cents(row[name]) : 0n), 0n)); text(`${list.length} in ${currency}`, 505, { bold: true }); text(sum("net"), 640, { right: true, bold: true }); text(sum("tax"), 705, { right: true, bold: true }); text(`${sum("gross")} ${currency}`, 802, { right: true, bold: true }); y -= 15; }
  return pdf.save();
}

const xml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Banks take a small set of letters. Everything else is written without its marks. */
const sepa = (text: string, length: number) => xml([...text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss")].map((letter) => (/[A-Za-z0-9/\-?:().,'+ ]/.test(letter) ? letter : " ")).join("").replace(/\s+/g, " ").trim().slice(0, length));
/** One file with all payments for online banking, in the form pain.001.001.03. Nothing is paid by this: a person gives the file to the bank. */
export async function paymentFile(me: Me, ids: string[], date: string) {
  if (!me.ownIban || !isIban(me.ownIban)) throw new Problem(422, "Please enter the bank account of your company in the settings first.");
  return sql.begin(async (tx) => {
    const rows = await tx<{ id: string; number: string; supplier_name: string; iban: string | null; gross: string; currency: string; reference: string | null; approved: string | null; status: string; paid_at: Date | null }[]>`select d.id, d.number, d.supplier_name, d.iban, d.gross, d.currency, d.reference, s.iban as approved, d.status, d.paid_at from documents d left join suppliers s on s.id = d.supplier_id where d.workspace_id = ${me.workspaceId} and d.id in ${tx(ids)} order by d.due, d.id for update of d`;
    if (rows.length !== ids.length) throw new Problem(404, "One of these invoices doesn’t exist any more.");
    for (const row of rows) {
      const why = row.status !== "VALIDATED" ? "is not approved" : row.paid_at ? "is paid already" : row.currency !== "EUR" ? "is not in euro" : !row.iban || !isIban(row.iban) ? "has no bank account that is right" : row.approved !== row.iban ? "has another account than the approved one of the supplier" : cents(row.gross) <= 0n ? "has no amount to pay" : null;
      if (why) throw new Problem(422, `Invoice ${row.number} of ${row.supplier_name} ${why}.`);
    }
    const total = money(rows.reduce((sum, { gross }) => sum + cents(gross), 0n)), id = randomUUID().replaceAll("-", "").slice(0, 28), own = sepa(me.workspace, 70);
    const bank = me.ownBic ? `<BIC>${xml(me.ownBic)}</BIC>` : "<Othr><Id>NOTPROVIDED</Id></Othr>";
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03"><CstmrCdtTrfInitn><GrpHdr><MsgId>IF${id}</MsgId><CreDtTm>${new Date().toISOString().slice(0, 19)}</CreDtTm><NbOfTxs>${rows.length}</NbOfTxs><CtrlSum>${total}</CtrlSum><InitgPty><Nm>${own}</Nm></InitgPty></GrpHdr><PmtInf><PmtInfId>IF${id}-1</PmtInfId><PmtMtd>TRF</PmtMtd><NbOfTxs>${rows.length}</NbOfTxs><CtrlSum>${total}</CtrlSum><PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf><ReqdExctnDt>${date}</ReqdExctnDt><Dbtr><Nm>${own}</Nm></Dbtr><DbtrAcct><Id><IBAN>${me.ownIban}</IBAN></Id></DbtrAcct><DbtrAgt><FinInstnId>${bank}</FinInstnId></DbtrAgt><ChrgBr>SLEV</ChrgBr>
${rows.map((row) => `<CdtTrfTxInf><PmtId><EndToEndId>${sepa(row.number, 35)}</EndToEndId></PmtId><Amt><InstdAmt Ccy="EUR">${row.gross}</InstdAmt></Amt><Cdtr><Nm>${sepa(row.supplier_name, 70)}</Nm></Cdtr><CdtrAcct><Id><IBAN>${row.iban}</IBAN></Id></CdtrAcct><RmtInf><Ustrd>${sepa(`Invoice ${row.number}${row.reference ? ` ${row.reference}` : ""}`, 140)}</Ustrd></RmtInf></CdtTrfTxInf>`).join("\n")}
</PmtInf></CstmrCdtTrfInitn></Document>
`;
    await tx`update documents set paid_at = now(), version = version + 1 where id in ${tx(ids)}`;
    for (const row of rows) await log(tx, { workspaceId: me.workspaceId, documentId: row.id, userId: me.id, actor: me.name, kind: "PAY", message: `put ${row.gross} EUR to ${writeIban(row.iban!)} into a payment file` });
    return { name: `payments-${date}.xml`, body };
  });
}
