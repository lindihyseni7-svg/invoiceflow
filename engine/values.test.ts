import { describe, expect, test } from "vitest";
import { isIban, makeIban, taxIdProblem } from "./bank";
import { parseDate } from "./dates";
import { cents, money, parseMoney, parseNumber, taxOn, times } from "./money";

describe("numbers", () => {
  test.each([["1.234,50", "1234.50"], ["1,234.50", "1234.50"], ["1 234,50 €", "1234.50"], ["1'234.50", "1234.50"], ["€12", "12.00"], ["1.234", "1234.00"], ["1.234.567", "1234567.00"], ["0,99", "0.99"], ["0.125", "0.13"], ["(45.10)", "-45.10"], ["12,5", "12.50"], ["45,00-", "-45.00"]])("%s is %s", (text, right) => expect(parseMoney(text)).toBe(right));
  test.each(["abc", "", "12.03.2026", "1,2,3", "RE-100"])("%s is no amount", (text) => expect(parseMoney(text)).toBeNull());
  test("a quantity can have three decimals", () => expect(parseNumber("1.250", "COUNT")).toBe("1.250"));
  test("cents don't get lost", () => { expect(money(cents("0.10") + cents("0.20"))).toBe("0.30"); expect(times("3", "0.3350")).toBe(101n); expect(times("-1", "0.005")).toBe(-1n); expect(taxOn(10_05n, "18")).toBe(1_81n); });
});
describe("dates", () => {
  test.each([["31.01.2026", "2026-01-31"], ["1/2/26", "2026-02-01"], ["2026-01-31", "2026-01-31"], ["31. Januar 2026", "2026-01-31"], ["5 qershor 2026", "2026-06-05"], ["March 3, 2026", "2026-03-03"], ["3rd March 2026", "2026-03-03"], ["01/31/2026", "2026-01-31"]])("%s", (text, right) => expect(parseDate(text)).toBe(right));
  test.each(["30.02.2026", "2026", "Januar", "1.2"])("%s is no date", (text) => expect(parseDate(text)).toBeNull());
});
describe("bank and tax numbers", () => {
  test("check digits", () => { expect(isIban("DE89 3704 0044 0532 0130 00")).toBe(true); expect(isIban("DE89 3704 0044 0532 0130 01")).toBe(false); expect(isIban("XK051212012345678906")).toBe(true); expect(isIban("XX00")).toBe(false); });
  test("every single wrong digit is found", () => { const iban = makeIban("DE", "500105175407324931"); for (let at = 4; at < iban.length; at++) expect(isIban(iban.slice(0, at) + ((Number(iban[at]) + 1) % 10) + iban.slice(at + 1))).toBe(false); });
  test("tax numbers", () => { expect(taxIdProblem("DE136695976")).toBeNull(); expect(taxIdProblem("DE136695975")).toMatch(/last digit/); expect(taxIdProblem("ATU13585627")).toBeNull(); expect(taxIdProblem("K12345678A")).toBeNull(); });
});
