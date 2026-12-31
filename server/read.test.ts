import { expect, test } from "vitest";
import { learn, useLessons as withLessons, wordsIn } from "../engine/learn";
import type { FieldName, Lesson } from "../engine/types";
import { draw, invent, truthOf } from "../samples/make";
import { cell, readSheet, writeSheet } from "./sheet";
import { kindOf, open, understand } from "./read";

test("a place that was shown once is found on the next invoice", async () => {
  const first = await open(await draw(invent(2)), "PDF"), next = invent(8), second = await open(await draw(next), "PDF");
  const lessons: Lesson[] = [];
  for (const field of ["number", "due", "gross"] as FieldName[]) { const { box } = understand(first.paper, null, [], "").fields[field]!; expect(wordsIn(first.paper, box!).length).toBeGreaterThan(0); lessons.push(learn(first.paper, field, box!)!); }
  const fields = withLessons(second.paper, {}, lessons), truth = truthOf(next);
  expect(fields.number).toMatchObject({ value: truth.number, method: "LEARNED" });
  expect(fields.due?.value).toBe(truth.due);
});

test("an Excel file and back", () => {
  const rows = [["Invoice no.", "INV-7", ""], ["Total due", "118.00", "EUR"], ["<b>&", "=1+1", "ë"]];
  const file = writeSheet([{ name: "One & two", rows: [...rows, ["Number", 12.5, null]] }]);
  expect(kindOf(file)).toBe("SHEET"); expect(readSheet(file)).toEqual([...rows.map((row) => row.at(-1) === "" ? row.slice(0, -1) : row), ["Number", "12.5"]]);
  expect(cell.w).toBeGreaterThan(0);
});
test("an invoice in Excel", async () => {
  const file = writeSheet([{ name: "Invoice", rows: [["Example Paper GmbH", null, null, null], ["Invoice no.", "INV-77", null, null], ["Invoice date", "2026-04-02", null, null], ["Description", "Qty", "Unit price", "Amount"], ["Folders", 10, 2.5, 25], ["Paper", 4, 20.125, 80.5], ["Subtotal", null, null, 105.5], ["VAT 18%", null, null, 18.99], ["Total due", null, null, 124.49]] }]);
  const { paper, data } = await open(file, "SHEET"), { fields, lines } = understand(paper, data, [], "");
  expect({ number: fields.number?.value, issued: fields.issued?.value, net: fields.net?.value, tax: fields.tax?.value, gross: fields.gross?.value, name: fields.supplierName?.value }).toEqual({ number: "INV-77", issued: "2026-04-02", net: "105.50", tax: "18.99", gross: "124.49", name: "Example Paper GmbH" });
  expect(lines.map(({ quantity, unitPrice, amount }) => [quantity, Number(unitPrice), amount])).toEqual([["10", 2.5, "25.00"], ["4", 20.125, "80.50"]]);
});

const ubl = `<?xml version="1.0"?><Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cbc="b" xmlns:cac="a"><cbc:ID>UBL-9</cbc:ID><cbc:IssueDate>2026-03-01</cbc:IssueDate><cbc:DueDate>2026-03-31</cbc:DueDate><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode><cac:AccountingSupplierParty><cac:Party><cac:PostalAddress><cbc:StreetName>Testweg 1</cbc:StreetName><cbc:CityName>Berlin</cbc:CityName><cbc:PostalZone>10115</cbc:PostalZone></cac:PostalAddress><cac:PartyTaxScheme><cbc:CompanyID>DE136695976</cbc:CompanyID></cac:PartyTaxScheme><cac:PartyLegalEntity><cbc:RegistrationName>Beispiel &amp; Co GmbH</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty><cac:PaymentMeans><cac:PayeeFinancialAccount><cbc:ID>DE89370400440532013000</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans><cac:TaxTotal><cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount></cac:TaxTotal><cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount currencyID="EUR">100.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="EUR">119.00</cbc:TaxInclusiveAmount></cac:LegalMonetaryTotal><cac:InvoiceLine><cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="H87">4</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount><cac:Item><cbc:Name>Schrauben</cbc:Name><cac:ClassifiedTaxCategory><cbc:Percent>19</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item><cac:Price><cbc:PriceAmount currencyID="EUR">25.00</cbc:PriceAmount></cac:Price></cac:InvoiceLine></Invoice>`;
test("an electronic invoice needs no guessing", async () => {
  const bytes = new TextEncoder().encode(ubl); expect(kindOf(bytes)).toBe("XML");
  const { paper, data, source } = await open(bytes, "XML"), { fields, lines } = understand(paper, data, [], "");
  expect(source).toBe("DATA");
  expect(Object.fromEntries(Object.entries(fields).map(([name, { value }]) => [name, value]))).toEqual({ number: "UBL-9", issued: "2026-03-01", due: "2026-03-31", currency: "EUR", net: "100.00", tax: "19.00", gross: "119.00", supplierName: "Beispiel & Co GmbH", supplierAddress: "Testweg 1, 10115 Berlin", supplierTaxId: "DE136695976", iban: "DE89370400440532013000" });
  expect(lines).toEqual([{ description: "Schrauben", quantity: "4", unitPrice: "25", taxRate: "19", amount: "100.00", box: null }]);
});
test("an electronic invoice of the CII form", async () => {
  const xml = `<rsm:CrossIndustryInvoice xmlns:rsm="r" xmlns:ram="a" xmlns:udt="u"><rsm:ExchangedDocument><ram:ID>CII-5</ram:ID><ram:IssueDateTime><udt:DateTimeString format="102">20260405</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument><rsm:SupplyChainTradeTransaction><ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>Muster KG</ram:Name><ram:SpecifiedTaxRegistration><ram:ID schemeID="FC">12/3</ram:ID></ram:SpecifiedTaxRegistration><ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE136695976</ram:ID></ram:SpecifiedTaxRegistration></ram:SellerTradeParty></ram:ApplicableHeaderTradeAgreement><ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:TaxBasisTotalAmount>10</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">1.90</ram:TaxTotalAmount><ram:GrandTotalAmount>11.90</ram:GrandTotalAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation></ram:ApplicableHeaderTradeSettlement></rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>`;
  const { data } = await open(new TextEncoder().encode(xml), "XML");
  expect(data!.fields).toMatchObject({ number: { value: "CII-5" }, issued: { value: "2026-04-05" }, gross: { value: "11.90" }, supplierTaxId: { value: "DE136695976" } });
});
test("files that are something else", async () => {
  expect(kindOf(new TextEncoder().encode("hello"))).toBeNull();
  await expect(open(new TextEncoder().encode("%PDF-1.7 broken"), "PDF")).rejects.toThrow("damaged");
  await expect(open(new TextEncoder().encode('<?xml version="1.0"?><!DOCTYPE a [<!ENTITY x "y">]><Invoice/>'), "XML")).rejects.toThrow("not an invoice");
  await expect(open(new TextEncoder().encode("PK\x03\x04junk"), "SHEET")).rejects.toThrow(".xlsx");
});
