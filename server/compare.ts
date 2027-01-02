import { type Check } from "../engine/checks";
import { match, orderKey, orderKeys, plain, type Billed, type Compared, type OrderLine } from "../engine/match";
import { parts } from "../engine/money";
import type { sql, Tx } from "./db";

type Paper = { id: string; workspace_id: string; status: string; reference: string | null; order_id: string | null; order_by_person: boolean; decided_at: Date | null; supplier_name: string | null; currency: string | null; net: string | null; tax: string | null; gross: string | null };
type Db = Tx | typeof sql;
const tidy = (value: string | null) => (value === null ? null : plain(parts(value)));

/** The lines of an order with what has arrived of them. */
export const orderLines = async (tx: Db, orderId: string): Promise<OrderLine[]> => (await tx<{ description: string; quantity: string; unit_price: string; tax_rate: string | null; received: string }[]>`
  select l.description, l.quantity, l.unit_price, l.tax_rate, coalesce((select sum(r.quantity) from receipt_lines r where r.order_id = l.order_id and r.position = l.position), 0)::text as received
  from order_lines l where l.order_id = ${orderId} order by l.position`).map((line) => ({ description: line.description, quantity: tidy(line.quantity)!, unitPrice: tidy(line.unit_price)!, taxRate: tidy(line.tax_rate), received: tidy(line.received)! }));
export const namesOf = async (tx: Db, supplierId: string) => Object.fromEntries((await tx<{ theirs: string; ours: string }[]>`select theirs, ours from product_names where supplier_id = ${supplierId}`).map(({ theirs, ours }) => [theirs, ours]));

/** The lines of approved invoices for an order, in the order of the approvals. */
export async function approvedLines(tx: Db, orderId: string, paper?: Pick<Paper, "id" | "decided_at">): Promise<Billed[][]> {
  const rows = await tx<{ id: string; lines: Billed[] }[]>`
    select d.id, coalesce((select jsonb_agg(jsonb_build_object('description', l.description, 'quantity', l.quantity::text, 'unitPrice', l.unit_price::text, 'taxRate', l.tax_rate::text, 'amount', l.amount::text) order by l.position) from lines l where l.document_id = d.id), '[]') as lines
    from documents d where d.order_id = ${orderId} and d.status = 'VALIDATED' and d.id is distinct from ${paper?.id ?? null} ${paper?.decided_at ? tx`and (d.decided_at, d.id) < (${paper.decided_at}, ${paper.id})` : tx``} order by d.decided_at, d.id`;
  return rows.map(({ lines }) => lines);
}

/** The order that the invoice names. Nothing is chosen when more than one could be meant. */
export async function findOrder(tx: Db, paper: Pick<Paper, "workspace_id" | "reference">, supplierId: string | null): Promise<string | null> {
  const keys = orderKeys(paper.reference ?? "");
  if (keys.length === 0) return null;
  const found = await tx<{ id: string; key: string; supplier_id: string }[]>`select id, key, supplier_id from orders where workspace_id = ${paper.workspace_id} and key in ${tx(keys)}`;
  const own = found.filter((one) => one.supplier_id === supplierId);
  // With the number of somebody else's order it is linked too, so that the check can say what is wrong.
  return own.length === 1 ? own[0]!.id : own.length === 0 ? (found.find(({ key }) => key === orderKey(paper.reference!))?.id ?? null) : null;
}

export type Comparison = { id: string; number: string; supplier: string; currency: string; isOpen: boolean } & Compared;
export async function compareWithOrder(tx: Db, paper: Paper, supplierId: string | null): Promise<Comparison | null> {
  if (!paper.order_id) return null;
  const [order] = await tx<{ id: string; number: string; supplier_id: string; supplier: string; currency: string; status: string }[]>`select o.id, o.number, o.supplier_id, s.name as supplier, o.currency, o.status from orders o join suppliers s on s.id = o.supplier_id where o.id = ${paper.order_id} and o.workspace_id = ${paper.workspace_id}`;
  if (!order) return null;
  const [lines, names, earlier, own] = await Promise.all([orderLines(tx, order.id), namesOf(tx, order.supplier_id), approvedLines(tx, order.id, { id: paper.id, decided_at: paper.status === "VALIDATED" ? paper.decided_at : null }),
    tx<{ description: string; quantity: string | null; unit_price: string | null; tax_rate: string | null; amount: string | null }[]>`select description, quantity, unit_price, tax_rate, amount from lines where document_id = ${paper.id} order by position`]);
  const billed = own.map((line): Billed => ({ description: line.description, quantity: tidy(line.quantity), unitPrice: tidy(line.unit_price), taxRate: tidy(line.tax_rate), amount: line.amount }));
  const result = match({ number: order.number, supplier: order.supplier, isSameSupplier: order.supplier_id === supplierId, isOpen: order.status === "OPEN", currency: order.currency, lines }, billed, { earlier, names, totals: { supplier: paper.supplier_name ?? undefined, currency: paper.currency ?? undefined, net: paper.net ?? undefined, tax: paper.tax ?? undefined, gross: paper.gross ?? undefined } });
  return { id: order.id, number: order.number, supplier: order.supplier, currency: order.currency, isOpen: order.status === "OPEN", ...result };
}

/** Finds the order, compares with it, and says so when an order is expected and there is none. */
export async function orderChecks(tx: Tx, paper: Paper, supplierId: string | null): Promise<Check[]> {
  const orderId = paper.order_by_person ? paper.order_id : await findOrder(tx, paper, supplierId);
  if (orderId !== paper.order_id) await tx`update documents set order_id = ${orderId} where id = ${paper.id}`;
  const comparison = await compareWithOrder(tx, { ...paper, order_id: orderId }, supplierId);
  if (comparison) return comparison.checks;
  if (paper.order_by_person || !supplierId) return [];
  const [open] = await tx<{ count: number }[]>`select count(*)::int as count from orders where supplier_id = ${supplierId} and status = 'OPEN'`;
  if (open!.count === 0) return [];
  return [{ code: "ORDER", level: "WARNING", field: "reference", line: null, message: `${paper.reference ? `“${paper.reference}” is not the number of an order` : "This invoice names no order"}, but ${open!.count === 1 ? "one order" : `${open!.count} orders`} of this supplier ${open!.count === 1 ? "is" : "are"} open. Choose the right one, or say that there was none.` }];
}
