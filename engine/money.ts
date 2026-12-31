/**
 * Amounts are whole numbers of cents, so 0.1 + 0.2 is 0.3. Prices and quantities can have four decimals.
 * A number is written in many ways: 1.234,50 or 1,234.50 or 1 234,50 or 1'234.50.
 */
const shape = /^[-–−(]?\s*(?:\d{1,3}(?:[.,'’\s\u00a0\u202f]\d{3})+|\d+)(?:[.,]\d{1,4})?\s*[-–−)]?$/;

/** The number in its plain form, or null. "1.234" alone can be both; money says it is one thousand. */
export function parseNumber(text: string, kind: "MONEY" | "COUNT" = "MONEY"): string | null {
  const bare = text.replace(/€|\$|£|\b(?:EUR|USD|GBP|CHF|ALL|Lek[eë]?|Euro)\b|%|\*/gi, "").trim();
  if (!bare || !shape.test(bare)) return null;
  const isMinus = /^[-–−(]/.test(bare) || /[-–−)]$/.test(bare);
  let digits = bare.replace(/[^\d.,]/g, "");
  const dot = digits.lastIndexOf("."), comma = digits.lastIndexOf(","), last = Math.max(dot, comma);
  if (last >= 0) {
    const behind = digits.length - last - 1, sign = digits[last]!, isOnly = digits.split(sign).length === 2 && (dot < 0 || comma < 0);
    // The last sign separates the decimals, unless it stands for thousands.
    const isThousands = behind === 3 && (kind === "MONEY" || !isOnly || digits.split(sign).length > 2) && !(isOnly && digits.startsWith("0"));
    digits = isThousands ? digits.replace(/[.,]/g, "") : `${digits.slice(0, last).replace(/[.,]/g, "")}.${digits.slice(last + 1)}`;
  }
  const [whole, part = ""] = digits.split(".");
  const plain = `${whole!.replace(/^0+(?=\d)/, "")}${part ? `.${part}` : ""}`;
  return isMinus && Number(plain) !== 0 ? `-${plain}` : plain;
}

export function parseMoney(text: string): string | null {
  // "3.19340" in a photo is 3.193,40 with a comma that was too small to see. No amount has five decimals.
  const plain = parseNumber(text.replace(/^(\D*\d{1,3})[.,](\d{3})(\d{2}\D*)$/, "$1$2.$3"));
  return plain === null ? null : money(cents(plain));
}

/** Ten thousandths, for prices and quantities. */
export function parts(plain: string): bigint {
  const [whole = "0", part = ""] = plain.replace("-", "").split(".");
  const value = BigInt(whole || "0") * 10_000n + BigInt(part.padEnd(4, "0").slice(0, 4));
  return plain.startsWith("-") ? -value : value;
}
export const cents = (plain: string) => rounded(parts(plain), 100n);
export function money(value: bigint) {
  const size = value < 0n ? -value : value;
  return `${value < 0n ? "-" : ""}${size / 100n}.${String(size % 100n).padStart(2, "0")}`;
}
/** Half a cent goes up, away from zero, as on invoices. */
export function rounded(value: bigint, by: bigint) {
  const size = value < 0n ? -value : value, result = (size + by / 2n) / by;
  return value < 0n ? -result : result;
}
export const times = (quantity: string, price: string) => rounded(parts(quantity) * parts(price), 1_000_000n);
/** The tax on an amount of cents, for a rate such as "18". */
export const taxOn = (net: bigint, rate: string) => rounded(net * parts(rate), 1_000_000n);
export const isMoney = (text: string) => /^-?\d{1,12}\.\d{2}$/.test(text);
export const isNumber = (text: string) => /^-?\d{1,9}(\.\d{1,4})?$/.test(text);
