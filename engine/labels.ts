import type { FieldName, Language } from "./types";

/** Letters without marks, in small ones, and nothing between the words. "Nr. i Faturës:" becomes "nr i fatures". */
export const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").toLowerCase().replace(/[^a-z0-9%]+/g, " ").trim();

type Label = [phrase: string, language: Language | null, weight: number];
/** What stands next to a value. The weight says how clear the words are: "Total" can be many things, "Rechnungsnummer" only one. */
export const labels: Record<Exclude<FieldName, "supplierName" | "supplierAddress" | "currency">, Label[]> = {
  number: [["invoice number", "en", 1], ["invoice no", "en", 1], ["invoice nr", "en", 1], ["invoice id", "en", 0.95], ["invoice", "en", 0.55], ["tax invoice", "en", 0.55], ["rechnungsnummer", "de", 1], ["rechnungs nr", "de", 1], ["rechnung nr", "de", 1], ["rechnungsnr", "de", 1], ["beleg nr", "de", 0.8], ["belegnummer", "de", 0.8], ["rechnung", "de", 0.55], ["numri i fatures", "sq", 1], ["nr i fatures", "sq", 1], ["fatura nr", "sq", 1], ["fature nr", "sq", 1], ["nr fatures", "sq", 1], ["numri fatures", "sq", 1], ["fatura", "sq", 0.55], ["fature", "sq", 0.55], ["document no", "en", 0.7], ["bill no", "en", 0.8]],
  issued: [["invoice date", "en", 1], ["date of issue", "en", 1], ["issue date", "en", 1], ["issued on", "en", 0.95], ["issued", "en", 0.8], ["date", "en", 0.6], ["rechnungsdatum", "de", 1], ["ausstellungsdatum", "de", 1], ["datum", "de", 0.65], ["data e fatures", "sq", 1], ["data e leshimit", "sq", 1], ["data fatures", "sq", 1], ["data", "sq", 0.6]],
  due: [["due date", "en", 1], ["payment due", "en", 1], ["pay by", "en", 0.95], ["due on", "en", 0.95], ["due", "en", 0.7], ["falligkeitsdatum", "de", 1], ["fallig am", "de", 1], ["zahlbar bis", "de", 1], ["zahlungsziel", "de", 0.8], ["fallig", "de", 0.7], ["afati i pageses", "sq", 1], ["data e pageses", "sq", 0.9], ["pagesa deri me", "sq", 1], ["per pagese deri", "sq", 1], ["afati", "sq", 0.8]],
  net: [["subtotal", "en", 1], ["sub total", "en", 1], ["net amount", "en", 1], ["total net", "en", 1], ["net total", "en", 1], ["total excl vat", "en", 1], ["amount excl vat", "en", 1], ["nettobetrag", "de", 1], ["summe netto", "de", 1], ["gesamt netto", "de", 1], ["zwischensumme", "de", 0.95], ["netto", "de", 0.75], ["net", "en", 0.6], ["nentotali", "sq", 1], ["vlera pa tvsh", "sq", 1], ["totali pa tvsh", "sq", 1], ["shuma pa tvsh", "sq", 1], ["pa tvsh", "sq", 0.8]],
  tax: [["total vat", "en", 1], ["vat amount", "en", 1], ["vat", "en", 0.8], ["sales tax", "en", 0.9], ["tax", "en", 0.65], ["mehrwertsteuer", "de", 1], ["umsatzsteuer", "de", 1], ["mwst", "de", 0.9], ["ust", "de", 0.8], ["vlera e tvsh se", "sq", 1], ["vlera e tvsh", "sq", 1], ["tvsh", "sq", 0.85]],
  gross: [["grand total", "en", 1], ["total due", "en", 1], ["amount due", "en", 1], ["balance due", "en", 0.95], ["total incl vat", "en", 1], ["total amount", "en", 0.9], ["total", "en", 0.75], ["gesamtbetrag", "de", 1], ["rechnungsbetrag", "de", 1], ["zu zahlen", "de", 0.95], ["gesamt brutto", "de", 1], ["bruttobetrag", "de", 1], ["endbetrag", "de", 1], ["gesamt", "de", 0.7], ["summe", "de", 0.6], ["totali me tvsh", "sq", 1], ["per pagese", "sq", 0.95], ["shuma totale", "sq", 0.95], ["shuma per pagese", "sq", 1], ["totali", "sq", 0.75]],
  supplierTaxId: [["vat no", "en", 1], ["vat number", "en", 1], ["vat id", "en", 1], ["vat reg no", "en", 1], ["tax id", "en", 0.95], ["ust idnr", "de", 1], ["ust id nr", "de", 1], ["ust id", "de", 1], ["ustidnr", "de", 1], ["umsatzsteuer id", "de", 1], ["steuernummer", "de", 0.7], ["nui", "sq", 0.95], ["nipt", "sq", 1], ["numri fiskal", "sq", 0.95], ["nr fiskal", "sq", 0.95], ["nr tvsh", "sq", 0.9], ["numri i tvsh se", "sq", 0.9]],
  iban: [["iban", null, 1]],
  reference: [["payment reference", "en", 1], ["reference", "en", 0.85], ["your ref", "en", 0.7], ["po number", "en", 0.8], ["order no", "en", 0.75], ["verwendungszweck", "de", 1], ["bestellnummer", "de", 0.8], ["bestell nr", "de", 0.8], ["referenz", "de", 0.85], ["referenca", "sq", 0.9], ["nr i porosise", "sq", 0.8]],
};

/** Words that start the block of the customer. What is in it is not the supplier. */
export const customerLabels = ["bill to", "billed to", "invoice to", "sold to", "customer", "ship to", "rechnung an", "rechnungsempfanger", "kunde", "lieferadresse", "bleresi", "faturuar per", "fatura per", "klienti", "per"];

export const companyForms = /(?:^|[\s,])(gmbh(?:\s*&\s*co\.?\s*kg)?|ug|ag|kg|ohg|e\.\s?k\.?|sh\.?\s?p\.?\s?k\.?|sh\.?\s?a\.?|n\.?\s?t\.?\s?p\.?|b\.?\s?i\.?|llc|l\.l\.c\.?|ltd\.?|limited|inc\.?|plc|d\.?\s?o\.?\s?o\.?|s\.?r\.?l\.?|gbr)(?=$|[\s,.])/i;

export type ColumnName = "position" | "description" | "quantity" | "unit" | "unitPrice" | "taxRate" | "amount";
export const columnLabels: Record<ColumnName, string[]> = {
  position: ["pos", "no", "nr", "#", "item no", "artikel nr", "code", "kodi", "sku", "art nr"],
  description: ["description", "item", "product", "service", "details", "beschreibung", "bezeichnung", "leistung", "artikel", "pershkrimi", "produkti", "artikulli", "sherbimi", "emertimi"],
  quantity: ["qty", "quantity", "hours", "menge", "anzahl", "stuck", "sasia", "ore"],
  unit: ["unit", "einheit", "njesia", "njm"],
  unitPrice: ["unit price", "price", "rate", "einzelpreis", "preis", "e preis", "cmimi", "cmimi per njesi"],
  taxRate: ["vat", "vat %", "tax", "tax %", "mwst", "mwst %", "ust", "ust %", "tvsh", "tvsh %"],
  amount: ["amount", "total", "line total", "net", "betrag", "gesamt", "gesamtpreis", "summe", "vlera", "totali", "shuma"],
};
