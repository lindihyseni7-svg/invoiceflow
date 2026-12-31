import { zipSync } from "fflate";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { draw, invent, suppliers, truthOf, type Invoice } from "../samples/make";
import { writeSheet } from "./sheet";

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** The same made-up invoice as data, the way that authorities in Europe want it. */
export function ublOf(invoice: Invoice) {
  const { supplier } = invoice, truth = truthOf(invoice), money = (name: string, value: string) => `<cbc:${name} currencyID="${truth.currency}">${value}</cbc:${name}>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
<cbc:ID>${escape(truth.number)}</cbc:ID><cbc:IssueDate>${truth.issued}</cbc:IssueDate><cbc:DueDate>${truth.due}</cbc:DueDate><cbc:DocumentCurrencyCode>${truth.currency}</cbc:DocumentCurrencyCode>
<cac:AccountingSupplierParty><cac:Party><cac:PostalAddress><cbc:StreetName>${escape(supplier.street)}</cbc:StreetName><cbc:CityName>${escape(supplier.city.replace(/^\d+ /, ""))}</cbc:CityName><cbc:PostalZone>${supplier.city.match(/^\d+/)?.[0] ?? ""}</cbc:PostalZone></cac:PostalAddress><cac:PartyTaxScheme><cbc:CompanyID>${supplier.taxId}</cbc:CompanyID></cac:PartyTaxScheme><cac:PartyLegalEntity><cbc:RegistrationName>${escape(supplier.name)}</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>
<cac:PaymentMeans><cac:PayeeFinancialAccount><cbc:ID>${supplier.iban}</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans><cac:TaxTotal>${money("TaxAmount", truth.tax)}</cac:TaxTotal><cac:LegalMonetaryTotal>${money("TaxExclusiveAmount", truth.net)}${money("TaxInclusiveAmount", truth.gross)}</cac:LegalMonetaryTotal>
${invoice.items.map((item, index) => `<cac:InvoiceLine><cbc:ID>${index + 1}</cbc:ID><cbc:InvoicedQuantity unitCode="H87">${item.quantity}</cbc:InvoicedQuantity>${money("LineExtensionAmount", truth.lines[index]!.amount)}<cac:Item><cbc:Name>${escape(item.description)}</cbc:Name><cac:ClassifiedTaxCategory><cbc:Percent>${item.taxRate}</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item><cac:Price>${money("PriceAmount", item.unitPrice)}</cac:Price></cac:InvoiceLine>`).join("\n")}
</Invoice>
`;
}
export function sheetOf(invoice: Invoice) {
  const truth = truthOf(invoice), { supplier } = invoice;
  return writeSheet([{ name: "Invoice", rows: [[supplier.name, null, null, null, null], [`${supplier.street}`, null, null, null, null], [supplier.city, null, null, null, null], ["VAT ID", supplier.taxId, null, null, null], ["Invoice no.", truth.number, null, null, null], ["Invoice date", truth.issued, null, null, null], ["Due date", truth.due, null, null, null], ["Description", "Qty", "Unit price", "VAT %", "Amount"], ...invoice.items.map((item, index) => [item.description, Number(item.quantity), Number(item.unitPrice), Number(item.taxRate), Number(truth.lines[index]!.amount)]), ["Subtotal", null, null, null, Number(truth.net)], ["VAT", null, null, null, Number(truth.tax)], ["Total due", "EUR", null, null, Number(truth.gross)], ["IBAN", supplier.iban, null, null, null]] }]);
}

let made: Promise<Uint8Array> | null = null;
/** Files to try the upload with. All of them are made up. */
export const sampleFiles = () => (made ??= (async () => {
  const pdf = async (seed: number, index: number) => ({ [`${suppliers[index]!.name.split(" ")[0]!.toLowerCase()}-${seed}.pdf`]: await draw(invent(seed, suppliers[index])) });
  const wrong = { ...invent(77, suppliers[1]!), wrongGross: "9999.00" };
  return zipSync({ ...(await pdf(71, 0)), ...(await pdf(72, 2)), ...(await pdf(73, 4)), "wrong-total.pdf": await draw(wrong), "photo.jpg": new Uint8Array(readFileSync(join(process.cwd(), "samples/photo.jpg"))), "excel-invoice.xlsx": sheetOf(invent(75, suppliers.at(-1))), "electronic-invoice.xml": new TextEncoder().encode(ublOf(invent(76, suppliers[1]))) }, { level: 6 });
})());
