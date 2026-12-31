/** Everything here is measured in PDF points from the top left corner of its page. */
export type Box = { page: number; x: number; y: number; w: number; h: number };
export type Word = Box & { text: string; /** How sure the text recognition was, from 0 to 1. Text from a PDF is always 1. */ sure: number };
export type Page = { width: number; height: number };
/** What the engine works with. Where the words came from makes no difference to it. */
export type Paper = { pages: Page[]; words: Word[]; /** How much a crooked photo goes down for every point to the right. */ slope?: number };

export const fieldNames = ["number", "issued", "due", "currency", "net", "tax", "gross", "supplierName", "supplierAddress", "supplierTaxId", "iban", "reference"] as const;
export type FieldName = (typeof fieldNames)[number];

/** How a value was found. It is shown to the person who reviews it. */
export type Method = "LABEL" | "PATTERN" | "SUM" | "PLACE" | "LEARNED" | "XML" | "PERSON";
/** Values are text in one plain form: dates 2026-01-31, amounts 1234.50, everything else as it is written. */
export type Found = { value: string; box: Box | null; sure: number; method: Method; /** The text next to it that gave it away. */ label?: string };
export type Fields = Partial<Record<FieldName, Found>>;

export type Line = { description: string; quantity: string | null; unitPrice: string | null; taxRate: string | null; amount: string | null; box: Box | null };
export type Reading = { fields: Fields; lines: Line[]; language: Language | null };
export type Language = "sq" | "en" | "de";

/** What a person corrected once for a supplier: where the value is, seen from words that are printed next to it. */
export type Lesson = { field: FieldName; page: "FIRST" | "LAST"; anchor: string; dx: number; dy: number; w: number; h: number };
