import { expect, test } from "vitest";
import { match, orderKeys, plain, plainName, type Billed, type Order } from "./match";
import { parts } from "./money";

const order = (more: Partial<Order> = {}): Order => ({ number: "PO-1", supplier: "Example Ltd", isSameSupplier: true, isOpen: true, currency: "EUR", lines: [{ description: "Desk lamp, black", quantity: "10", unitPrice: "24.90", taxRate: "18", received: "10" }, { description: "Screws M6", quantity: "800", unitPrice: "0.1250", taxRate: "18", received: "800" }], ...more });
const lamp = (more: Partial<Billed> = {}): Billed => ({ description: "DESK LAMP black", quantity: "10", unitPrice: "24.90", taxRate: "18", amount: "249.00", ...more }), screws: Billed = { description: "Screws M6", quantity: "800", unitPrice: "0.125", taxRate: "18", amount: "100.00" };
const totals = { currency: "EUR", net: "349.00", tax: "62.82", gross: "411.82" };
const say = (one: Order, billed: Billed[], more: Parameters<typeof match>[2] = {}) => match(one, billed, { totals, ...more }).checks.map(({ level, code, message }) => `${level} ${code} ${message}`);

test("three papers that say the same", () => { const result = match(order(), [lamp(), screws], { totals }); expect(result.checks).toEqual([]); expect(result).toMatchObject({ agreed: "349.00", billed: "349.00", extra: [] }); expect(result.rows[0]).toMatchObject({ ordered: "10", received: "10", before: "0", now: "10", price: "24.90" }); });
test("a part of the order is fine", () => expect(say(order(), [lamp({ quantity: "4", amount: "99.60" })], { totals: {} })).toEqual([]));
test("more than arrived", () => expect(say(order({ lines: [{ ...order().lines[0]!, received: "8" }] }), [lamp()])).toEqual(["ERROR ORDER_RECEIVED 8 × “Desk lamp, black” arrived, but 10 are billed: 2 did not come yet."]));
test("what the missing goods are worth", () => { expect(match(order({ lines: [{ ...order().lines[0]!, received: "8" }] }), [lamp()]).undelivered).toBe("49.80"); expect(match(order({ lines: [{ ...order().lines[0]!, received: "0" }] }), [lamp({ quantity: "4" })], { earlier: [[lamp({ quantity: "3" })]] }).undelivered).toBe("99.60"); });
test("nothing arrived", () => expect(say(order({ lines: [{ ...order().lines[0]!, received: "0" }] }), [lamp()])).toEqual(["ERROR ORDER_RECEIVED “Desk lamp, black” is billed, but nothing of it has arrived."]));
test("more than ordered, also when more arrived", () => { expect(say(order({ lines: [{ ...order().lines[0]!, received: "12" }] }), [lamp({ quantity: "12" })])).toEqual(["ERROR ORDER_QUANTITY 10 × “Desk lamp, black” were ordered, but 12 are billed: 2 too many."]); });
test("more than ordered together with an earlier invoice", () => expect(say(order(), [lamp({ quantity: "6" })], { earlier: [[lamp({ quantity: "3" })], [lamp({ quantity: "2.5" })]] })).toEqual(["ERROR ORDER_QUANTITY 10 × “Desk lamp, black” were ordered, but 5.5 were billed before and 6 now: 1.5 too many."]));
test("the same thing on two lines counts together", () => expect(say(order(), [lamp({ quantity: "6" }), lamp({ quantity: "5" })])).toEqual(["ERROR ORDER_QUANTITY 10 × “Desk lamp, black” were ordered, but 11 are billed: 1 too many."]));
test("a higher price stops it, a lower one is said", () => {
  expect(say(order(), [lamp({ unitPrice: "27.40" })])).toEqual(["ERROR ORDER_PRICE “Desk lamp, black” was ordered for 24.90, but 27.40 is billed: 2.50 more each, 25.00 more for 10."]);
  expect(say(order(), [lamp({ unitPrice: "24.00" })])).toEqual(["WARNING ORDER_PRICE “Desk lamp, black” was ordered for 24.90, but 24.00 is billed: 0.90 less each, 9.00 less for 10."]);
  // One hundredth of a cent matters with 800 screws.
  expect(say(order(), [{ ...screws, unitPrice: "0.1375" }])).toEqual(["ERROR ORDER_PRICE “Screws M6” was ordered for 0.125, but 0.1375 is billed: 0.0125 more each, 10.00 more for 800."]);
});
test("other tax, another currency, another supplier, a closed order", () => {
  expect(say(order(), [lamp({ taxRate: "8" })])).toEqual(["ERROR ORDER_TAX “Desk lamp, black” was ordered with 18% tax, but 8% is billed."]);
  expect(say(order(), [lamp({ unitPrice: "99" })], { totals: { currency: "USD" } })).toEqual(["ERROR ORDER_PRICE The order is in EUR, but the invoice is in USD. The prices can’t be compared."]);
  expect(say(order({ isSameSupplier: false }), [lamp()], { totals: { supplier: "Somebody Else" } })).toEqual(["ERROR ORDER Order PO-1 was placed with Example Ltd, but this invoice is from Somebody Else."]);
  expect(say(order({ isOpen: false }), [lamp()], { totals: {} })[0]).toMatch(/is closed/);
});
test("names that are only similar are never taken as the same", () => {
  expect(say(order(), [{ ...screws, description: "Screws M8" }])).toEqual(["ERROR ORDER_LINE “Screws M8” is billed with 100.00, but it is not on order PO-1."]);
  expect(say(order(), [lamp({ description: "Tischlampe" })], { names: { tischlampe: "desk lamp black" }, totals: {} })).toEqual([]);
  expect(plainName("Ordner, BREIT – 50 Stück")).toBe("ordner breit 50 stuck"); expect(plainName("1.5 l")).not.toBe(plainName("15 l"));
});
test("a missing number is not taken as right", () => { expect(say(order(), [lamp({ quantity: null })])[0]).toMatch(/has no quantity/); expect(say(order(), [])[0]).toMatch(/No lines were read/); });
test("money that no line explains", () => {
  const both = [lamp(), screws];
  expect(say(order(), both, { totals: { ...totals, net: "364.00", gross: "426.82" } })).toEqual(["ERROR ORDER_TOTAL By the order the net amount is 349.00, but 364.00 is billed: 15.00 more."]);
  expect(say(order(), both, { totals: { ...totals, gross: "421.82" } })).toEqual(["ERROR ORDER_TOTAL By the order the total is 411.82, but 421.82 is billed: 10.00 more."]);
  // Programs round the tax in two ways.
  expect(say(order(), both, { totals: { ...totals, tax: "62.83", gross: "411.83" } })).toEqual([]);
});
test("ordered twice with two prices: the price decides", () => {
  const two = order({ lines: [{ ...order().lines[0]!, quantity: "5", received: "5" }, { ...order().lines[0]!, quantity: "5", received: "5", unitPrice: "20.00" }] });
  expect(match(two, [lamp({ quantity: "5", unitPrice: "20.00" }), lamp({ quantity: "5" })]).rows.map(({ lines }) => lines.map(({ line }) => line))).toEqual([[1], [0]]);
  const same = order({ lines: [{ ...order().lines[0]!, quantity: "5", received: "5" }, { ...order().lines[0]!, quantity: "5", received: "5" }] });
  expect(say(same, [lamp({ quantity: "5" }), lamp({ quantity: "5" })], { totals: {} })).toEqual([]);
});
test("numbers and references", () => { for (const one of ["0", "12", "0.125", "-3.5", "1000.0001"]) expect(plain(parts(one))).toBe(one); expect(orderKeys("Order PO-4411, Ms Example")).toEqual(["orderpo4411msexample", "po4411"]); expect(orderKeys("PO 4411")).toContain("po4411"); });
