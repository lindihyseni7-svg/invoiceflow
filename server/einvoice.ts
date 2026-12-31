import { XMLParser } from "fast-xml-parser";
import { parseDate } from "../engine/dates";
import { cents, money, parseNumber } from "../engine/money";
import type { FieldName, Fields, Line, Reading } from "../engine/types";

type Node = string | number | { [name: string]: Node } | Node[] | undefined;
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", removeNSPrefix: true, parseTagValue: false, parseAttributeValue: false, processEntities: false });

/** Goes down by names. Where there are several, it takes the first one. */
function at(node: Node, path: string): Node { let now = node; for (const name of path.split("/")) { if (Array.isArray(now)) now = now[0]; now = typeof now === "object" && now !== null && !Array.isArray(now) ? now[name] : undefined; } return now; }
function text(node: Node, path: string): string | undefined { let now = at(node, path); if (Array.isArray(now)) now = now[0]; if (typeof now === "object" && now !== null) now = (now as Record<string, Node>)["#text"]; return typeof now === "string" && now.trim() ? now.trim().replace(/&(lt|gt|quot|apos|amp);/g, (_, sign: string) => ({ lt: "<", gt: ">", quot: "\"", apos: "'", amp: "&" })[sign]!) : undefined; }
const list = (node: Node): Node[] => (node === undefined ? [] : Array.isArray(node) ? node : [node]);
const amount = (value: string | undefined) => { const plain = value && /^-?\d+(\.\d+)?$/.test(value) ? value : undefined; return plain === undefined ? undefined : money(cents(plain)); };
const count = (value: string | undefined) => (value && /^-?\d+(\.\d+)?$/.test(value) ? parseNumber(value.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""), "COUNT") : null);
const day = (value: string | undefined) => (value && /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}` : value ? (parseDate(value) ?? undefined) : undefined);
const joined = (parts: (string | undefined)[]) => parts.filter(Boolean).join(", ") || undefined;

/**
 * Electronic invoices carry their values as data, so nothing has to be guessed. Two forms are in use in Europe:
 * UBL, and CII, which is also what a ZUGFeRD or Factur-X file has inside of its PDF.
 */
export function readXml(xml: string): Reading | null {
  if (/<!DOCTYPE/i.test(xml)) return null;
  let root: Node;
  try { root = parser.parse(xml) as Node; } catch { return null; }
  const ubl = at(root, "Invoice"), cii = at(root, "CrossIndustryInvoice");
  const values: Partial<Record<FieldName, string | undefined>> = {};
  let lines: Line[] = [];
  if (cii) {
    const deal = at(cii, "SupplyChainTradeTransaction"), seller = at(deal, "ApplicableHeaderTradeAgreement/SellerTradeParty"), pay = at(deal, "ApplicableHeaderTradeSettlement"), sum = at(pay, "SpecifiedTradeSettlementHeaderMonetarySummation"), address = at(seller, "PostalTradeAddress");
    Object.assign(values, { number: text(cii, "ExchangedDocument/ID"), issued: day(text(cii, "ExchangedDocument/IssueDateTime/DateTimeString")), due: day(text(pay, "SpecifiedTradePaymentTerms/DueDateDateTime/DateTimeString")), currency: text(pay, "InvoiceCurrencyCode"), net: amount(text(sum, "TaxBasisTotalAmount")), tax: amount(text(sum, "TaxTotalAmount")), gross: amount(text(sum, "GrandTotalAmount")), supplierName: text(seller, "Name"), supplierAddress: joined([text(address, "LineOne"), joined([text(address, "PostcodeCode"), text(address, "CityName")])?.replace(", ", " ")]), supplierTaxId: list(at(seller, "SpecifiedTaxRegistration")).map((one) => text(one, "ID")).at(-1), iban: text(pay, "SpecifiedTradeSettlementPaymentMeans/PayeePartyCreditorFinancialAccount/IBANID"), reference: text(pay, "PaymentReference") });
    lines = list(at(deal, "IncludedSupplyChainTradeLineItem")).map((line) => ({ description: text(line, "SpecifiedTradeProduct/Name") ?? "", quantity: count(text(line, "SpecifiedLineTradeDelivery/BilledQuantity")), unitPrice: count(text(line, "SpecifiedLineTradeAgreement/NetPriceProductTradePrice/ChargeAmount")), taxRate: count(text(line, "SpecifiedLineTradeSettlement/ApplicableTradeTax/RateApplicablePercent")), amount: amount(text(line, "SpecifiedLineTradeSettlement/SpecifiedTradeSettlementLineMonetarySummation/LineTotalAmount")) ?? null, box: null }));
  } else if (ubl) {
    const party = at(ubl, "AccountingSupplierParty/Party"), sum = at(ubl, "LegalMonetaryTotal"), address = at(party, "PostalAddress");
    Object.assign(values, { number: text(ubl, "ID"), issued: day(text(ubl, "IssueDate")), due: day(text(ubl, "DueDate")), currency: text(ubl, "DocumentCurrencyCode"), net: amount(text(sum, "TaxExclusiveAmount")), tax: amount(text(ubl, "TaxTotal/TaxAmount")), gross: amount(text(sum, "TaxInclusiveAmount") ?? text(sum, "PayableAmount")), supplierName: text(party, "PartyLegalEntity/RegistrationName") ?? text(party, "PartyName/Name"), supplierAddress: joined([text(address, "StreetName"), joined([text(address, "PostalZone"), text(address, "CityName")])?.replace(", ", " ")]), supplierTaxId: text(party, "PartyTaxScheme/CompanyID"), iban: text(ubl, "PaymentMeans/PayeeFinancialAccount/ID"), reference: text(ubl, "PaymentMeans/PaymentID") });
    lines = list(at(ubl, "InvoiceLine")).map((line) => ({ description: text(line, "Item/Name") ?? "", quantity: count(text(line, "InvoicedQuantity")), unitPrice: count(text(line, "Price/PriceAmount")), taxRate: count(text(line, "Item/ClassifiedTaxCategory/Percent")), amount: amount(text(line, "LineExtensionAmount")) ?? null, box: null }));
  } else return null;
  const fields: Fields = {};
  for (const [name, value] of Object.entries(values) as [FieldName, string | undefined][]) if (value) fields[name] = { value: name === "iban" || name === "supplierTaxId" ? value.replace(/\s/g, "").toUpperCase() : value.slice(0, 200), box: null, sure: 1, method: "XML" };
  return { fields, lines: lines.slice(0, 500), language: null };
}
