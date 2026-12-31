import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import { makeIban } from "../engine/bank";
import { addDays } from "../engine/dates";
import { cents, money, taxOn, times } from "../engine/money";
import type { Language } from "../engine/types";

/** Everything in here is made up: the companies, their numbers and what they sell. */
export type Item = { description: string; quantity: string; unitPrice: string; taxRate: string };
export type Supplier = { name: string; street: string; city: string; taxId: string; taxLabel: string; iban: string; language: Language; look: Look; currency: string; color: RGB };
export type Look = "classic" | "right" | "band" | "dense" | "plain" | "letter" | "odd";
export type Invoice = { supplier: Supplier; number: string; issued: string; due: string; items: Item[]; reference?: string; /** Mistakes that the checks have to find. */ wrongGross?: string; iban?: string };
/** What is really printed on the paper. The accuracy is measured against it. */
export type Truth = { number: string; issued: string; due: string; currency: string; net: string; tax: string; gross: string; supplierName: string; supplierTaxId: string; iban: string; lines: { quantity: string; unitPrice: string; amount: string }[] };

const words = {
  en: { invoice: "INVOICE", number: "Invoice no.", issued: "Invoice date", due: "Due date", to: "Bill to", pos: "Pos", description: "Description", quantity: "Qty", price: "Unit price", tax: "VAT %", amount: "Amount", net: "Subtotal", vat: "VAT", gross: "Total due", thanks: "Thank you for your order.", ref: "Reference" },
  de: { invoice: "Rechnung", number: "Rechnungsnummer", issued: "Rechnungsdatum", due: "Zahlbar bis", to: "Rechnung an", pos: "Pos", description: "Beschreibung", quantity: "Menge", price: "Einzelpreis", tax: "MwSt %", amount: "Betrag", net: "Nettobetrag", vat: "MwSt", gross: "Gesamtbetrag", thanks: "Vielen Dank für Ihren Auftrag.", ref: "Referenz" },
  sq: { invoice: "FATURË", number: "Nr. i faturës", issued: "Data e faturës", due: "Afati i pagesës", to: "Blerësi", pos: "Nr", description: "Përshkrimi", quantity: "Sasia", price: "Çmimi", tax: "TVSH %", amount: "Vlera", net: "Vlera pa TVSH", vat: "TVSH", gross: "Totali me TVSH", thanks: "Faleminderit për besimin.", ref: "Referenca" },
} as const;

export const suppliers: Supplier[] = [
  { name: "Drita Office Sh.p.k.", street: "Rr. Shembull 14", city: "10000 Prishtinë", taxId: "810000014", taxLabel: "NUI", iban: makeIban("XK", "1212012345678906"), language: "sq", look: "classic", currency: "EUR", color: rgb(0.1, 0.35, 0.3) },
  { name: "Beispiel Papier GmbH", street: "Musterstraße 8", city: "80331 München", taxId: "DE136695976", taxLabel: "USt-IdNr.", iban: makeIban("DE", "500105175407324931"), language: "de", look: "right", currency: "EUR", color: rgb(0.12, 0.2, 0.45) },
  { name: "Northlake Hosting Ltd", street: "21 Sample Road", city: "Leeds LS1 0AA", taxId: "GB123456789", taxLabel: "VAT no.", iban: makeIban("GB", "NWBK60161331926819"), language: "en", look: "band", currency: "GBP", color: rgb(0.45, 0.12, 0.3) },
  { name: "Transporti Lepenci Sh.p.k.", street: "Rr. e Provës 3", city: "71000 Kaçanik", taxId: "810000333", taxLabel: "Nr. fiskal", iban: makeIban("XK", "1505001234567803"), language: "sq", look: "dense", currency: "EUR", color: rgb(0.7, 0.35, 0.05) },
  { name: "Muster Werkzeuge KG", street: "Testweg 101", city: "4020 Linz", taxId: "ATU13585627", taxLabel: "USt-IdNr.", iban: makeIban("AT", "1904300234573201"), language: "de", look: "letter", currency: "EUR", color: rgb(0.15, 0.15, 0.15) },
  // Prints the number of the customer where others have the number of the invoice. Somebody has to show the right one once.
  { name: "Probedruck Studio UG", street: "Farbenweg 5", city: "50667 Köln", taxId: "DE100000008", taxLabel: "USt-IdNr.", iban: makeIban("DE", "370400440532013000"), language: "de", look: "odd", currency: "EUR", color: rgb(0.55, 0.1, 0.45) },
  { name: "Example Coffee Roasters Inc.", street: "500 Placeholder Ave", city: "Springfield", taxId: "FR12345678901", taxLabel: "VAT ID", iban: makeIban("FR", "20041010050500013M02606"), language: "en", look: "plain", currency: "EUR", color: rgb(0.3, 0.2, 0.1) },
];
/** Those that the rules read without help. */
export const common = suppliers.filter(({ look }) => look !== "odd");
export const goods: Record<Language, [string, string][]> = {
  sq: [["Letër A4, 80 g, 5 pako", "18.50"], ["Toner i zi", "64.90"], ["Dosje plastike", "0.85"], ["Karrige zyre", "119.00"], ["Transport i mallit", "45.00"], ["Stilolaps, 50 copë", "9.95"]],
  de: [["Kopierpapier A4, 2500 Blatt", "24.90"], ["Schrauben M6, verzinkt", "0.1250"], ["Akkuschrauber 18 V", "149.00"], ["Versand und Verpackung", "8.90"], ["Ordner, breit", "2.35"], ["Bohrer-Set, 25-teilig", "39.50"]],
  en: [["Cloud server, 4 cores", "38.00"], ["Backup storage, per month", "12.50"], ["Coffee beans, 1 kg", "21.80"], ["Support, per hour", "72.00"], ["Domain name, 1 year", "11.99"], ["Paper cups, 1000 pieces", "34.25"]],
};

export function writeAmount(plain: string, language: Language) {
  const [whole, part = "00"] = plain.split("."), [thousand, decimal] = language === "en" ? [",", "."] : [".", ","];
  return `${whole!.replace(/\B(?=(\d{3})+$)/g, thousand)}${decimal}${part}`;
}
export function writeDate(date: string, language: Language, look: Look) {
  const [year, month, day] = date.split("-") as [string, string, string];
  if (language === "en" && look === "band") return `${Number(day)} ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(month) - 1]} ${year}`;
  return look === "plain" ? date : look === "dense" ? `${day}/${month}/${year}` : `${day}.${month}.${year}`;
}

export function truthOf(invoice: Invoice): Truth {
  const lines = invoice.items.map(({ quantity, unitPrice }) => ({ quantity, unitPrice, amount: money(times(quantity, unitPrice)) }));
  const net = lines.reduce((sum, { amount }) => sum + cents(amount), 0n);
  const rates = [...new Set(invoice.items.map(({ taxRate }) => taxRate))];
  const tax = rates.reduce((sum, rate) => sum + taxOn(invoice.items.reduce((part, item, index) => part + (item.taxRate === rate ? cents(lines[index]!.amount) : 0n), 0n), rate), 0n);
  const { supplier } = invoice;
  return { number: invoice.number, issued: invoice.issued, due: invoice.due, currency: supplier.currency, net: money(net), tax: money(tax), gross: invoice.wrongGross ?? money(net + tax), supplierName: supplier.name, supplierTaxId: supplier.taxId, iban: invoice.iban ?? supplier.iban, lines };
}

export async function draw(invoice: Invoice): Promise<Uint8Array> {
  const { supplier, items } = invoice, { language, look, color } = supplier, t = words[language], truth = truthOf(invoice);
  const pdf = await PDFDocument.create(); pdf.setTitle(`${supplier.name} ${invoice.number}`); pdf.setSubject("Made-up sample"); pdf.setCreationDate(new Date(`${invoice.issued}T08:00:00Z`)); pdf.setModificationDate(new Date(`${invoice.issued}T08:00:00Z`));
  const [normal, bold] = look === "letter" ? [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold] : look === "dense" ? [StandardFonts.Courier, StandardFonts.CourierBold] : [StandardFonts.Helvetica, StandardFonts.HelveticaBold];
  const font = await pdf.embedFont(normal), strong = await pdf.embedFont(bold), size = look === "dense" ? 8.5 : 9.5, black = rgb(0.1, 0.1, 0.12), gray = rgb(0.4, 0.42, 0.45);
  let page: PDFPage = pdf.addPage([595, 842]);
  const text = (value: string, x: number, y: number, options: { font?: PDFFont; size?: number; color?: RGB; right?: boolean } = {}) => { const face = options.font ?? font, height = options.size ?? size; page.drawText(value, { x: options.right ? x - face.widthOfTextAtSize(value, height) : x, y: 842 - y, size: height, font: face, color: options.color ?? black }); };
  const rule = (y: number, from = 50, to = 545, weight = 0.7, tone = gray) => page.drawLine({ start: { x: from, y: 842 - y }, end: { x: to, y: 842 - y }, thickness: weight, color: tone });
  const amount = (plain: string) => writeAmount(plain, language), date = (day: string) => writeDate(day, language, look), sign = { EUR: "€", GBP: "£" }[supplier.currency] ?? supplier.currency;
  const total = (plain: string) => (language === "en" ? (look === "band" ? `${sign}${amount(plain)}` : `${amount(plain)} ${supplier.currency}`) : `${amount(plain)} ${look === "dense" ? "EUR" : sign}`);
  const details: [string, string][] = [...(look === "odd" ? [["Kunden-Nr.", "K-4471"] as [string, string]] : []), [look === "odd" ? "Vorgang" : t.number, invoice.number], [t.issued, date(invoice.issued)], [t.due, date(invoice.due)], ...(invoice.reference ? [[t.ref, invoice.reference] as [string, string]] : [])];
  const iban = (invoice.iban ?? supplier.iban).replace(/(.{4})(?=.)/g, "$1 ");
  let y: number;

  if (look === "band") {
    page.drawRectangle({ x: 0, y: 842 - 92, width: 595, height: 92, color }); const white = rgb(1, 1, 1);
    text(supplier.name, 50, 45, { font: strong, size: 19, color: white }); text(supplier.street, 50, 62, { color: white }); text(supplier.city, 50, 75, { color: white }); text(t.invoice, 545, 50, { font: strong, size: 22, color: white, right: true });
    // Names above their values, in columns.
    details.forEach(([name, value], index) => { text(name, 50 + index * 125, 124, { size: 8, color: gray }); text(value, 50 + index * 125, 138, { font: strong }); });
    text(t.to, 50, 172, { size: 8, color: gray }); text("Sample Company Sh.p.k.", 50, 186); text("Rr. Testi 1, 10000 Prishtina", 50, 199); y = 240;
  } else if (look === "right") {
    text(supplier.name, 545, 60, { font: strong, size: 15, color, right: true }); text(supplier.street, 545, 76, { right: true }); text(supplier.city, 545, 89, { right: true }); text(`${supplier.taxLabel} ${supplier.taxId}`, 545, 102, { right: true, size: 8 });
    text(t.to, 50, 120, { size: 8, color: gray }); text("Sample Company Sh.p.k.", 50, 134); text("Rr. Testi 1", 50, 147); text("10000 Prishtina", 50, 160);
    text(t.invoice, 50, 205, { font: strong, size: 20, color }); details.forEach(([name, value], index) => { text(name, 350, 140 + index * 15, { color: gray }); text(value, 545, 140 + index * 15, { right: true }); }); y = 235;
  } else if (look === "letter") {
    text(`${supplier.name} · ${supplier.street} · ${supplier.city}`, 50, 60, { size: 8, color: gray }); rule(65, 50, 300);
    text("Sample Company Sh.p.k.", 50, 100, { size: 11 }); text("Rr. Testi 1", 50, 114, { size: 11 }); text("10000 Prishtina", 50, 128, { size: 11 });
    text(`${t.invoice} Nr. ${invoice.number}`, 50, 190, { font: strong, size: 15 }); text(`${t.issued}: ${date(invoice.issued)}`, 50, 212, { size: 11 }); text(`${t.due}: ${date(invoice.due)}`, 260, 212, { size: 11 }); if (invoice.reference) text(`${t.ref}: ${invoice.reference}`, 50, 228, { size: 11 }); y = 260;
  } else if (look === "plain") {
    text(t.invoice, 50, 60, { font: strong, size: 26 }); text(`# ${invoice.number}`, 545, 60, { size: 12, right: true, color: gray });
    text(supplier.name, 50, 95, { font: strong, size: 11 }); text(supplier.street, 50, 109); text(supplier.city, 50, 122); text(`${supplier.taxLabel} ${supplier.taxId}`, 50, 135);
    text(t.to, 230, 95, { font: strong }); text("Sample Company Sh.p.k.", 230, 109); text("Rr. Testi 1", 230, 122); text("10000 Prishtina", 230, 135);
    details.forEach(([name, value], index) => { text(`${name}:`, 400, 95 + index * 14, { font: strong }); text(value, 545, 95 + index * 14, { right: true }); }); y = 185;
  } else {
    text(supplier.name, 50, 55, { font: strong, size: look === "dense" ? 12 : 16, color }); text(supplier.street, 50, 71); text(supplier.city, 50, 84); text(`${supplier.taxLabel}: ${supplier.taxId}`, 50, 97);
    text(t.invoice, 545, 58, { font: strong, size: look === "dense" ? 13 : 20, right: true }); details.forEach(([name, value], index) => { text(`${name}:`, 345, 80 + index * 14); text(value, 545, 80 + index * 14, { right: true, font: index === 0 ? strong : font }); });
    text(t.to, 50, 135, { color: gray, size: 8 }); text("Sample Company Sh.p.k.", 50, 148); text("Rr. Testi 1, 10000 Prishtina", 50, 161); y = 200;
  }

  const wide = look !== "letter", x = { pos: 50, description: wide ? 80 : 50, quantity: 330, price: 405, tax: 462, amount: 545 };
  const head = () => {
    if (look === "band" || look === "classic") page.drawRectangle({ x: 45, y: 842 - y - 6, width: 505, height: 19, color: look === "band" ? rgb(0.94, 0.94, 0.95) : color });
    const tone = look === "classic" ? rgb(1, 1, 1) : black, options = { font: strong, size: size - 0.5, color: tone };
    if (wide) text(t.pos, x.pos, y, options);
    text(t.description, x.description, y, options); text(t.quantity, x.quantity, y, { ...options, right: true }); text(t.price, x.price, y, { ...options, right: true }); text(t.tax, x.tax, y, { ...options, right: true }); text(t.amount, x.amount, y, { ...options, right: true });
    if (look !== "band" && look !== "classic") rule(y + 5); y += 22;
  };
  head();
  items.forEach((item, index) => {
    if (y > 690) { page = pdf.addPage([595, 842]); y = 60; head(); }
    if (wide) text(String(index + 1), x.pos, y);
    text(item.description, x.description, y); text(writeAmount(item.quantity.includes(".") ? item.quantity : `${item.quantity}.0`, language).replace(/[.,]0$/, ""), x.quantity, y, { right: true }); text(amount(item.unitPrice), x.price, y, { right: true }); text(item.taxRate, x.tax, y, { right: true }); text(amount(truth.lines[index]!.amount), x.amount, y, { right: true });
    y += look === "dense" ? 14 : 18; if (look === "plain") rule(y - 12, 50, 545, 0.3);
  });
  y += 8; rule(y - 10, 330); y += 6;
  const rates = [...new Set(items.map(({ taxRate }) => taxRate))];
  text(t.net, 335, y); text(total(truth.net), 545, y, { right: true }); y += 16;
  for (const rate of rates) { const base = items.reduce((sum, item, index) => sum + (item.taxRate === rate ? cents(truth.lines[index]!.amount) : 0n), 0n); text(`${t.vat} ${rate}%`, 335, y); text(total(money(taxOn(base, rate))), 545, y, { right: true }); y += 16; }
  text(t.gross, 335, y + 3, { font: strong, size: size + 2 }); text(total(truth.gross), 545, y + 3, { right: true, font: strong, size: size + 2 });
  text(t.thanks, 50, y + 45, { color: gray }); rule(778);
  text(`IBAN: ${iban}`, 50, 792, { size: 8 }); if (look === "band" || look === "letter") text(`${supplier.taxLabel} ${supplier.taxId}`, 330, 792, { size: 8 }); text("Made-up sample, not a real invoice", 545, 812, { size: 7, color: gray, right: true });
  return pdf.save();
}

/** The same number always gives the same invoices, so a test can't be lucky. */
export function dice(seed: number) { let state = seed; return () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function invent(seed: number, supplier = common[seed % common.length]!): Invoice {
  const random = dice(seed * 7919 + 13), pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
  const issued = addDays("2026-01-05", Math.floor(random() * 330)), rates = { sq: ["18", "8"], de: supplier.taxId.startsWith("AT") ? ["20", "10"] : ["19", "7"], en: ["20"] }[supplier.language];
  const items = Array.from({ length: 1 + Math.floor(random() * (seed % 9 === 0 ? 34 : 7)) }, (): Item => { const [description, unitPrice] = pick(goods[supplier.language]); return { description, unitPrice, quantity: unitPrice.length > 5 && unitPrice.startsWith("0.") ? String(100 * (1 + Math.floor(random() * 20))) : random() < 0.12 ? `${1 + Math.floor(random() * 5)}.5` : String(1 + Math.floor(random() * 24)), taxRate: random() < 0.85 ? rates[0]! : rates.at(-1)! }; });
  const count = 100 + Math.floor(random() * 890), year = issued.slice(0, 4);
  const number = { classic: `${count}/${year}`, right: `RE-${year}-${count}`, band: `INV-${count}${seed % 10}`, dense: `${year}-0${count}`, plain: `${count * 7}`, letter: `${year}${count}`, odd: `V${count}-${year.slice(2)}` }[supplier.look];
  return { supplier, number, issued, due: addDays(issued, pick([14, 30, 45])), items, ...(random() < 0.35 && { reference: `PO-${4000 + Math.floor(random() * 999)}` }) };
}
