import { makeIban } from "../engine/bank";
import { addDays } from "../engine/dates";
import { cents, money } from "../engine/money";
import { common, dice, goods, invent, suppliers, truthOf, type Invoice, type Item, type Supplier } from "./make";

export type Scene = { invoice: Invoice; file: string; /** How the demo starts with it. */ status: "VALIDATED" | "REJECTED" | "NEEDS_REVIEW"; daysAgo: number; isPaid?: boolean; reason?: string };
/** What was ordered, and what came on which day. The invoices above name it by its number. */
export type Ordered = { number: string; supplier: string; daysAgo: number; items: Item[]; receipts: { daysAgo: number; note: string; quantities: string[] }[] };
export const categories: Record<string, string> = { "Drita Office Sh.p.k.": "Office", "Beispiel Papier GmbH": "Office", "Northlake Hosting Ltd": "Software", "Transporti Lepenci Sh.p.k.": "Transport", "Muster Werkzeuge KG": "Tools", "Example Coffee Roasters Inc.": "Kitchen", "Probedruck Studio UG": "Printing" };
const by = (name: string) => suppliers.find((one) => one.name.startsWith(name))!;
const fileOf = ({ supplier, number }: Invoice) => `${supplier.name.split(" ")[0]!.toLowerCase()}-${number.replace(/[^\w]+/g, "-")}.pdf`;

/** A company in the middle of its work: three months of history, and a dozen invoices that came in the last days. */
export function story(today: string): Scene[] {
  const random = dice(2026), scenes: Scene[] = [], used = new Set<string>();
  const some = (supplier: Supplier, seed: number, daysAgo: number, lines: number): Invoice => {
    const items = Array.from({ length: lines }, (): Item => { const [description, unitPrice] = goods[supplier.language][Math.floor(random() * 6)]!; return { description, unitPrice, quantity: unitPrice.startsWith("0.") ? String(200 * (1 + Math.floor(random() * 4))) : String(1 + Math.floor(random() * 6)), taxRate: supplier.language === "sq" ? "18" : supplier.language === "en" || supplier.taxId.startsWith("AT") ? "20" : "19" }; });
    let invoice = invent(seed, supplier); while (used.has(invoice.number)) invoice = invent(seed += 100, supplier); used.add(invoice.number);
    const issued = addDays(today, -daysAgo), number = invoice.number.replace(/20\d\d/, issued.slice(0, 4)).replace(/-26$/, `-${issued.slice(2, 4)}`);
    return { ...invoice, number, issued, due: addDays(issued, 30), items };
  };
  const old = common;
  for (let index = 0; index < 42; index++) {
    const supplier = old[index % old.length]!, daysAgo = 92 - index * 2 + Math.floor(random() * 2), invoice = some(supplier, index + 1, daysAgo, 1 + Math.floor(random() * 4));
    scenes.push({ invoice, file: fileOf(invoice), status: index === 17 ? "REJECTED" : "VALIDATED", daysAgo: Math.max(1, daysAgo - 1), isPaid: daysAgo > 24, ...(index === 17 && { reason: "The goods never came." }) });
  }
  const wait = (invoice: Invoice, daysAgo: number, file = fileOf(invoice)) => scenes.push({ invoice, file, status: "NEEDS_REVIEW", daysAgo });
  // Three from a supplier whose number is read wrong until somebody shows it.
  for (const [index, seed] of [401, 402, 403].entries()) wait(some(by("Probedruck"), seed, 9 - index * 2, 2 + index), 4);
  const wrong = some(by("Drita"), 411, 5, 3); wrong.wrongGross = money(cents(truthOf(wrong).gross) + 90_00n); wait(wrong, 3);
  // The same invoice once more, under another file name.
  const twin = scenes.find(({ invoice }) => invoice.supplier.name.startsWith("Beispiel") && invoice.issued > addDays(today, -40))!; wait({ ...twin.invoice, reference: "Kopie 2" }, 2, "scan_0047.pdf");
  wait({ ...some(by("Northlake"), 412, 3, 2), iban: makeIban("LT", "3250012345678901") }, 1);
  // Ordered before: one invoice is right, the other one has a new price and bills more than came.
  const [fits, differs] = ordersOf(today);
  wait({ ...some(by("Muster"), 413, 4, 1), reference: differs.number, items: differs.items.map((item, index) => (index === 1 ? { ...item, unitPrice: "156.50" } : item)) }, 1);
  wait({ ...some(by("Example"), 414, 2, 1), reference: fits.number, items: fits.items }, 0);
  for (const seed of [415, 416]) wait(some(by("Transporti"), seed, 2, seed - 413), 0);
  return scenes;
}

export function ordersOf(today: string): [Ordered, Ordered, Ordered] {
  const year = addDays(today, -20).slice(0, 4), item = (description: string, quantity: string, unitPrice: string, taxRate: string): Item => ({ description, quantity, unitPrice, taxRate }), all = (items: Item[]) => items.map(({ quantity }) => quantity);
  const coffee = [item("Coffee beans, 1 kg", "12", "21.80", "20"), item("Paper cups, 1000 pieces", "2", "34.25", "20")];
  const tools = [item("Schrauben M6, verzinkt", "800", "0.1250", "20"), item("Akkuschrauber 18 V", "3", "149.00", "20"), item("Bohrer-Set, 25-teilig", "6", "39.50", "20")];
  const office = [item("Kopierpapier A4, 2500 Blatt", "20", "24.90", "19"), item("Ordner, breit", "40", "2.35", "19")];
  return [
    { number: `PO-${year}-031`, supplier: by("Example").name, daysAgo: 12, items: coffee, receipts: [{ daysAgo: 4, note: "LS 20418", quantities: all(coffee) }] },
    { number: `PO-${year}-029`, supplier: by("Muster").name, daysAgo: 16, items: tools, receipts: [{ daysAgo: 6, note: "Lieferschein 7731", quantities: ["800", "3", "4"] }] },
    { number: `PO-${year}-034`, supplier: by("Beispiel").name, daysAgo: 3, items: office, receipts: [] },
  ];
}
