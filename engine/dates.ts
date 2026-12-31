const months: Record<string, number> = {};
[["jan", "january", "januar", "janar", "jänner"], ["feb", "february", "februar", "shkurt", "shk"], ["mar", "march", "märz", "maerz", "mars", "mär"], ["apr", "april", "prill", "pri"], ["may", "mai", "maj"], ["jun", "june", "juni", "qershor", "qer"], ["jul", "july", "juli", "korrik", "kor"], ["aug", "august", "gusht", "gus"], ["sep", "sept", "september", "shtator", "sht"], ["oct", "october", "okt", "oktober", "tetor", "tet"], ["nov", "november", "nentor", "nëntor", "nen", "nën"], ["dec", "december", "dez", "dezember", "dhjetor", "dhj"]]
  .forEach((names, index) => names.forEach((name) => { months[name] = index + 1; }));

function real(year: number, month: number, day: number): string | null {
  if (year < 100) year += 2000;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1990 || year > 2100 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** 31.01.2026, 31/1/26, 2026-01-31, 31 January 2026, January 31, 2026, 31. Januar 2026. The day comes first when both are possible. */
export function parseDate(text: string): string | null {
  const plain = text.trim().toLowerCase().replace(/[,;]+$/, "");
  let match = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/.exec(plain);
  if (match) return real(Number(match[1]), Number(match[2]), Number(match[3]));
  match = /^(\d{1,2})\s?[-./]\s?(\d{1,2})\s?[-./]\s?(\d{4}|\d{2})$/.exec(plain);
  if (match) return real(Number(match[3]), Number(match[2]), Number(match[1])) ?? real(Number(match[3]), Number(match[1]), Number(match[2]));
  match = /^(\d{1,2})(?:st|nd|rd|th|\.)?[\s-]+([a-zäëç]+)\.?,?[\s-]+(\d{4}|\d{2})$/.exec(plain);
  if (match && months[match[2]!]) return real(Number(match[3]), months[match[2]!]!, Number(match[1]));
  match = /^([a-zäëç]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(plain);
  if (match && months[match[1]!]) return real(Number(match[3]), months[match[1]!]!, Number(match[2]));
  return null;
}
export const isDate = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && parseDate(text) === text;
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
export const addDays = (date: string, days: number) => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
