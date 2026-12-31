import type { FieldName, Method } from "@/engine/types";
import type { Status } from "@/server/documents";

export const fieldTitle: Record<FieldName, string> = { number: "Invoice number", issued: "Invoice date", due: "Due date", currency: "Currency", net: "Net amount", tax: "Tax", gross: "Total", supplierName: "Supplier", supplierAddress: "Address", supplierTaxId: "Tax number", iban: "IBAN", reference: "Reference" };
export const statusTitle: Record<Status, string> = { UPLOADED: "Waiting", PROCESSING: "Reading", NEEDS_REVIEW: "To review", VALIDATED: "Approved", REJECTED: "Rejected", FAILED: "Failed" };
export const methodTitle: Record<Method, string> = { LABEL: "Found next to its label", PATTERN: "Found by its form", SUM: "Calculated from the other amounts", PLACE: "Found by its place on the page", LEARNED: "Found where you showed it before", XML: "Taken from the electronic invoice", PERSON: "Entered by a person" };
export const kindTitle: Record<string, string> = { PDF: "PDF", IMAGE: "Photo", SHEET: "Excel", XML: "E-invoice" };

export const amount = (value: string | null | undefined, currency?: string | null) => (value === null || value === undefined ? "–" : `${value.replace(/\B(?=(\d{3})+(?=\.))/g, ",")}${currency ? ` ${currency}` : ""}`);
const parts = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const date = (value: string | null | undefined) => (value ? parts.format(new Date(`${value.slice(0, 10)}T00:00:00Z`)) : "–");
export const time = (value: string | Date) => new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const month = (value: string) => new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${value}-01T00:00:00Z`));
export const size = (bytes: number) => (bytes < 100_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);
export const count = (value: number, one: string, many = `${one}s`) => `${value.toLocaleString("en-GB")} ${value === 1 ? one : many}`;
export const share = (part: number, all: number) => (all === 0 ? "–" : part === all ? "100%" : `${Math.min(99.9, (part / all) * 100).toFixed(1)}%`);
export const today = () => new Date().toISOString().slice(0, 10);
