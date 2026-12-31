/** Lengths from the IBAN registry, for the countries that a company in Europe meets. */
const lengths: Record<string, number> = { AD: 24, AL: 28, AT: 20, BA: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GR: 27, HR: 21, HU: 28, IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, ME: 22, MK: 19, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, RS: 22, SE: 24, SI: 19, SK: 24, SM: 27, TR: 26, XK: 20 };

/** The check digits find every single wrong digit and almost every pair in the wrong order. */
export function isIban(text: string) {
  const iban = text.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban) || lengths[iban.slice(0, 2)] !== iban.length) return false;
  let rest = 0;
  for (const letter of iban.slice(4) + iban.slice(0, 4)) for (const digit of parseInt(letter, 36).toString()) rest = (rest * 10 + Number(digit)) % 97;
  return rest === 1;
}
export const writeIban = (iban: string) => iban.replace(/\s/g, "").toUpperCase().replace(/(.{4})(?=.)/g, "$1 ");
/** Fills in the check digits. Only the samples need it. */
export function makeIban(country: string, account: string) {
  for (let check = 2; check < 99; check++) { const iban = `${country}${String(check).padStart(2, "0")}${account}`; if (isIban(iban)) return iban; }
  throw new Error(`No check digits fit to ${country} ${account}`);
}

/** The form of a tax number, and its check digit where the rule is public and simple. */
export function taxIdProblem(text: string): string | null {
  const id = text.replace(/[\s.-]/g, "").toUpperCase();
  if (id.startsWith("DE")) {
    if (!/^DE\d{9}$/.test(id)) return "A German tax number has 9 digits after DE.";
    let product = 10;
    for (const digit of id.slice(2, 10)) { let sum = (Number(digit) + product) % 10; if (sum === 0) sum = 10; product = (2 * sum) % 11; }
    return (11 - product) % 10 === Number(id[10]) ? null : "The last digit doesn’t fit to the others, so one of them is wrong.";
  }
  if (id.startsWith("ATU")) {
    if (!/^ATU\d{8}$/.test(id)) return "An Austrian tax number has 8 digits after ATU.";
    const sum = [...id.slice(3, 10)].reduce((total, digit, index) => { const value = Number(digit) * (index % 2 ? 2 : 1); return total + Math.floor(value / 10) + (value % 10); }, 0);
    return (10 - ((sum + 4) % 10)) % 10 === Number(id[10]) ? null : "The last digit doesn’t fit to the others, so one of them is wrong.";
  }
  if (id.startsWith("GB")) return /^GB(\d{9}|\d{12})$/.test(id) ? null : "A British tax number has 9 digits after GB.";
  if (/^[A-Z]\d{8}[A-Z]$/.test(id) || /^\d{9}$/.test(id)) return null;
  return /^[A-Z]{2}[A-Z0-9]{6,13}$/.test(id) ? null : "This doesn’t look like a tax number.";
}
