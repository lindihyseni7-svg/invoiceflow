import { expect, test } from "vitest";
import { check, type Known, type Values } from "./checks";
import type { Line } from "./types";

const iban = "DE89370400440532013000", other = "XK051212012345678906";
const line = (more: Partial<Line> = {}): Line => ({ description: "Paper", quantity: "2", unitPrice: "50", taxRate: "18", amount: "100.00", box: null, ...more });
const good: Values = { supplierName: "Example GmbH", number: "RE-1", issued: "2026-05-01", due: "2026-05-15", currency: "EUR", net: "100.00", tax: "18.00", gross: "118.00", iban };
const known: Known = { today: "2026-05-10", sure: {}, supplier: null, others: [] };
const run = (values: Partial<Values> = {}, lines = [line()], more: Partial<Known> = {}) => check({ ...good, ...values }, lines, { ...known, ...more }).map(({ code, level }) => `${level} ${code}`);

test("a right invoice has nothing to say", () => expect(run()).toEqual([]));
test("a wrong total", () => expect(run({ gross: "128.00" })).toEqual(["ERROR TOTAL"]));
test("a wrong line", () => expect(run({}, [line({ quantity: "3" })])).toEqual(["ERROR LINE"]));
test("lines that don't make the net amount", () => expect(run({}, [line(), line()])).toEqual(["ERROR LINES"]));
test("lines with tax inside are fine", () => expect(run({}, [line({ unitPrice: "59", amount: "118.00" })])).toEqual([]));
test("wrong tax that adds up", () => expect(run({ tax: "20.00", gross: "120.00" })).toEqual(["ERROR TAX"]));
test("two rates", () => expect(run({ net: "200.00", tax: "26.00", gross: "226.00" }, [line(), line({ taxRate: "8" })])).toEqual([]));
test("dates", () => { expect(run({ due: "2026-04-01" })).toEqual(["ERROR DATE"]); expect(run({ issued: "2026-05-13" })).toEqual(["WARNING DATE"]); expect(run({ issued: "2023-05-13" })).toEqual(["WARNING DATE"]); });
test("a wrong bank account", () => expect(run({ iban: "DE89370400440532013001" })).toEqual(["ERROR IBAN"]));
test("a changed bank account", () => expect(run({}, [line()], { supplier: { iban: other, taxId: null, currency: "EUR", grossAmounts: [] } })).toEqual(["ERROR IBAN_CHANGED"]));
test("an unusual amount needs a history", () => { const supplier = { iban, taxId: null, currency: "EUR", grossAmounts: ["20.00", "25.00", "22.00"] }; expect(run({}, [line()], { supplier })).toEqual([]); expect(run({}, [line()], { supplier: { ...supplier, grossAmounts: [...supplier.grossAmounts, "24.00"] } })).toEqual(["WARNING UNUSUAL"]); });
test("duplicates", () => {
  const twin = { id: "a", name: "old.pdf", number: "RE 1", issued: "2026-05-01", gross: "118.00", isSameFile: false };
  expect(run({}, [line()], { others: [twin] })).toEqual(["ERROR DUPLICATE"]);
  expect(run({}, [line()], { others: [{ ...twin, number: "RE-2" }] })).toEqual(["WARNING DUPLICATE"]);
  expect(run({}, [line()], { others: [{ ...twin, number: "RE-2", gross: "1.00" }] })).toEqual([]);
});
test("missing and unsure values", () => { const { number: _, ...rest } = good; expect(check(rest, [line()], known).map(({ code }) => code)).toEqual(["MISSING"]); expect(run({}, [line()], { sure: { due: 0.5 } })).toEqual(["WARNING UNSURE"]); });
