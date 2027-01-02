import { daysBetween } from "../engine/dates";
import { supplierKey } from "../engine/learn";
import { assign, orderKey, orderKeys, plain, plainName } from "../engine/match";
import { cents, isNumber, money, parts, times } from "../engine/money";
import type { Me } from "./auth";
import { approvedLines, findOrder, namesOf, orderLines } from "./compare";
import { alone, sql, type Tx } from "./db";
import { mustBeOpen, recheckOthers, runChecks, take, type Row, type Status } from "./documents";
import { notFound, Problem } from "./errors";
import { wordsLike } from "./lists";
import { log } from "./log";

const today = () => new Date().toISOString().slice(0, 10);
const most = { orders: (isDemo: boolean) => (isDemo ? 100 : 2000), receipts: 300 };
type Order = { id: string; supplier_id: string; number: string; currency: string; status: "OPEN" | "CLOSED" };

/** The open invoices that are compared with this order get new answers. */
async function recheck(tx: Tx, orderId: string) { for (const row of await tx<Row[]>`select * from documents where order_id = ${orderId} and status = 'NEEDS_REVIEW' order by id for update`) await runChecks(tx, row); }
async function takeOrder(tx: Tx, me: Me, id: string) {
  await alone(tx, me.workspaceId);
  const [order] = await tx<Order[]>`select id, supplier_id, number, currency, status from orders where id = ${id} and workspace_id = ${me.workspaceId} for update`;
  if (!order) throw notFound();
  return order;
}

export type NewOrder = { supplier: string; number: string; orderedOn: string; currency: string; note: string | null; lines: { description: string; quantity: string; unitPrice: string; taxRate: string | null }[] };
export async function createOrder(me: Me, input: NewOrder) {
  const key = orderKey(input.number), name = input.supplier.trim(), problems: Record<string, string> = {};
  if (!key) problems.number = "A number needs letters or digits.";
  if (!supplierKey(name)) problems.supplier = "Please fill this in.";
  input.lines.forEach((line, index) => {
    if (!plainName(line.description)) problems[`lines.${index}.description`] = "What was ordered?";
    if (!isNumber(line.quantity) || parts(line.quantity) <= 0n) problems[`lines.${index}.quantity`] = "How many?";
    if (!isNumber(line.unitPrice) || parts(line.unitPrice) < 0n) problems[`lines.${index}.unitPrice`] = "This is not a price.";
    if (line.taxRate !== null && (!isNumber(line.taxRate) || parts(line.taxRate) < 0n || parts(line.taxRate) > 1_000_000n || !/^\d+(\.\d{1,2})?$/.test(line.taxRate))) problems[`lines.${index}.taxRate`] = "This is not a tax rate.";
  });
  if (Object.keys(problems).length > 0) throw new Problem(422, "Please check the marked fields.", problems);
  return sql.begin(async (tx) => {
    await alone(tx, me.workspaceId);
    const [room] = await tx<{ count: number }[]>`select count(*)::int as count from orders where workspace_id = ${me.workspaceId}`;
    if (room!.count >= most.orders(me.isDemo)) throw new Problem(409, `A ${me.isDemo ? "demo" : "workspace"} holds ${most.orders(me.isDemo)} orders.`);
    if ((await tx`select 1 from orders where workspace_id = ${me.workspaceId} and key = ${key}`).length > 0) throw new Problem(409, "Please check the marked fields.", { number: "There is an order with this number already." });
    let [supplier] = await tx<{ id: string; name: string }[]>`select id, name from suppliers where workspace_id = ${me.workspaceId} and key = ${supplierKey(name)}`;
    if (!supplier) {
      // Without an account: that one is still taken from the first invoice that a person approves.
      [supplier] = await tx<{ id: string; name: string }[]>`insert into suppliers (workspace_id, name, key) values (${me.workspaceId}, ${name}, ${supplierKey(name)}) returning id, name`;
      await log(tx, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "SUPPLIER", message: `added the supplier ${name}` });
    }
    const [order] = await tx<{ id: string }[]>`insert into orders (workspace_id, supplier_id, number, key, currency, ordered_on, note, created_by) values (${me.workspaceId}, ${supplier!.id}, ${input.number.trim()}, ${key}, ${input.currency}, ${input.orderedOn}, ${input.note}, ${me.id}) returning id`;
    await tx`insert into order_lines ${tx(input.lines.map((line, position) => ({ order_id: order!.id, position, description: line.description.trim(), quantity: line.quantity, unit_price: line.unitPrice, tax_rate: line.taxRate })))}`;
    // Invoices can be here before their order. The approved ones count too, or the same goods could be paid twice.
    const open = await tx<Pick<Row, "id" | "status" | "workspace_id" | "reference" | "supplier_id" | "supplier_key">[]>`select id, status, workspace_id, reference, supplier_id, supplier_key from documents where workspace_id = ${me.workspaceId} and (status = 'NEEDS_REVIEW' or status = 'VALIDATED' and order_id is null and not order_by_person and supplier_id = ${supplier!.id}) order by id`;
    const named = open.filter(({ reference }) => orderKeys(reference ?? "").includes(key)), affected = open.filter((row) => row.status === "NEEDS_REVIEW" && (row.supplier_id === supplier!.id || row.supplier_key === supplierKey(name) || named.includes(row))).map(({ id }) => id);
    let linked = 0;
    for (const row of named) if (row.status === "VALIDATED" && await findOrder(tx, row, supplier!.id) === order!.id) { await tx`update documents set order_id = ${order!.id} where id = ${row.id}`; linked++; }
    await log(tx, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "ORDER", message: `added order ${input.number.trim()} for ${supplier!.name}${linked > 0 ? `, which ${linked === 1 ? "one approved invoice names" : `${linked} approved invoices name`}` : ""}` });
    if (affected.length > 0) for (const row of await tx<Row[]>`select * from documents where id in ${tx(affected)} order by id for update`) await runChecks(tx, row);
    return { id: order!.id };
  });
}

export type Delivery = { key: string; receivedOn: string; note: string | null; lines: { position: number; quantity: string }[] };
export async function receive(me: Me, id: string, input: Delivery) {
  await sql.begin(async (tx) => {
    const order = await takeOrder(tx, me, id);
    if ((await tx`select 1 from receipts where order_id = ${id} and key = ${input.key}`).length > 0) return;
    if (order.status === "CLOSED") throw new Problem(409, "This order is closed. Open it again first.");
    if (daysBetween(today(), input.receivedOn) > 1) throw new Problem(422, "Please check the marked fields.", { receivedOn: "This day is in the future." });
    const lines = await orderLines(tx, id), problems: Record<string, string> = {};
    if (new Set(input.lines.map(({ position }) => position)).size !== input.lines.length) throw new Problem(422, "A line is in here twice.");
    for (const { position, quantity } of input.lines) {
      const line = lines[position]; if (!line) throw new Problem(422, "This line is not on the order.");
      if (!isNumber(quantity) || parts(quantity) === 0n) problems[`lines.${position}`] = "This is not a quantity.";
      else if (parts(line.received) + parts(quantity) < 0n) problems[`lines.${position}`] = `Only ${line.received} arrived, so not more than that can be taken back.`;
      else if (parts(quantity) < 0n && !input.note) problems.note = "Please say why something is taken back.";
    }
    if (Object.keys(problems).length > 0) throw new Problem(422, "Please check the marked fields.", problems);
    const [room] = await tx<{ count: number }[]>`select count(*)::int as count from receipts where order_id = ${id}`;
    if (room!.count >= most.receipts) throw new Problem(409, `An order holds ${most.receipts} deliveries.`);
    const [receipt] = await tx<{ id: string }[]>`insert into receipts (order_id, key, received_on, note, user_id, actor) values (${id}, ${input.key}, ${input.receivedOn}, ${input.note}, ${me.id}, ${me.name}) returning id`;
    await tx`insert into receipt_lines ${tx(input.lines.map(({ position, quantity }) => ({ receipt_id: receipt!.id, order_id: id, position, quantity })))}`;
    const some = input.lines.slice(0, 3).map(({ position, quantity }) => `${quantity} × ${lines[position]!.description}`).join(", "), isBack = input.lines.some(({ quantity }) => quantity.startsWith("-"));
    await log(tx, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "ORDER", message: `${isBack ? "corrected a delivery" : "wrote down a delivery"} for order ${order.number}: ${some}${input.lines.length > 3 ? ` and ${input.lines.length - 3} more` : ""}` });
    await recheck(tx, id);
  });
}

export async function setOrder(me: Me, id: string, status: "OPEN" | "CLOSED") {
  await sql.begin(async (tx) => {
    const order = await takeOrder(tx, me, id); if (order.status === status) return;
    await tx`update orders set status = ${status} where id = ${id}`;
    await log(tx, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "ORDER", message: `${status === "CLOSED" ? "closed" : "opened"} order ${order.number}${status === "CLOSED" ? "" : " again"}` });
    for (const row of await tx<Row[]>`select * from documents where (order_id = ${id} or supplier_id = ${order.supplier_id}) and status = 'NEEDS_REVIEW' order by id for update`) await runChecks(tx, row);
  });
}
/** Only an order that was a mistake. What was delivered or approved has to stay explainable. */
export async function removeOrder(me: Me, id: string) {
  await sql.begin(async (tx) => {
    const order = await takeOrder(tx, me, id);
    const [used] = await tx<{ used: boolean }[]>`select exists (select 1 from receipts where order_id = ${id}) or exists (select 1 from documents where order_id = ${id} and status = 'VALIDATED') as used`;
    if (used!.used) throw new Problem(409, "Something was delivered or approved for this order, so it stays. You can close it.");
    await tx`update documents set order_id = null, order_by_person = false where order_id = ${id}`;
    await tx`delete from orders where id = ${id}`;
    await log(tx, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "DELETE", message: `deleted order ${order.number}` });
    for (const row of await tx<Row[]>`select * from documents where supplier_id = ${order.supplier_id} and status = 'NEEDS_REVIEW' order by id for update`) await runChecks(tx, row);
  });
}

/** A person says which order an invoice belongs to, that there was none, or that the reference should decide again. */
export async function chooseOrder(me: Me, id: string, version: number, choice: string | null) {
  await sql.begin(async (tx) => {
    const row = await take(tx, me, id, version); mustBeOpen(row);
    const isAuto = choice === "AUTO", orderId = isAuto ? null : choice;
    const [order] = orderId ? await tx<{ number: string }[]>`select number from orders where id = ${orderId} and workspace_id = ${me.workspaceId}` : [];
    if (orderId && !order) throw notFound();
    await tx`update documents set order_id = ${orderId}, order_by_person = ${!isAuto}, version = version + 1 where id = ${id}`;
    await log(tx, { workspaceId: me.workspaceId, documentId: id, userId: me.id, actor: me.name, kind: "ORDER", message: order ? `compared it with order ${order.number}` : isAuto ? "let the reference decide about the order" : "said that there was no order for it" });
    const [now] = await tx<Row[]>`select * from documents where id = ${id}`; await runChecks(tx, now!);
  });
}
/** “Tischlampe” on the invoice is the “desk lamp” of the order. It is remembered for this supplier. */
export async function sameName(me: Me, id: string, version: number, line: number, position: number | null) {
  await sql.begin(async (tx) => {
    const row = await take(tx, me, id, version); mustBeOpen(row);
    if (!row.order_id) throw new Problem(409, "Choose the order first.");
    const [[order], [billed]] = [await tx<{ supplier_id: string }[]>`select supplier_id from orders where id = ${row.order_id}`, await tx<{ description: string }[]>`select description from lines where document_id = ${id} and position = ${line}`];
    const ordered = position === null ? null : (await tx<{ description: string }[]>`select description from order_lines where order_id = ${row.order_id} and position = ${position}`)[0];
    if (!billed || ordered === undefined) throw notFound();
    const theirs = plainName(billed.description); if (!theirs) throw new Problem(422, "This line has no name. Write one first.");
    if (ordered) await tx`insert into product_names (supplier_id, theirs, ours, taught_by) values (${order!.supplier_id}, ${theirs}, ${plainName(ordered.description)}, ${me.id}) on conflict (supplier_id, theirs) do update set ours = excluded.ours, taught_by = excluded.taught_by, taught_at = now()`;
    else await tx`delete from product_names where supplier_id = ${order!.supplier_id} and theirs = ${theirs}`;
    await tx`update documents set version = version + 1 where id = ${id}`;
    await log(tx, { workspaceId: me.workspaceId, documentId: id, userId: me.id, actor: me.name, kind: "TEACH", message: ordered ? `said that “${billed.description}” is “${ordered.description}” on the order` : `said that “${billed.description}” is something else` });
    const [now] = await tx<Row[]>`select * from documents where id = ${id}`; await runChecks(tx, now!); await recheckOthers(tx, now!);
  });
}

export type OrderFilter = { q?: string | undefined; status?: "OPEN" | "CLOSED" | undefined; page?: number | undefined };
export async function listOrders(me: Me, { q, status, page = 1 }: OrderFilter) {
  const size = 25;
  const rows = await sql<{ id: string; number: string; supplier: string; orderedOn: string; currency: string; status: "OPEN" | "CLOSED"; value: string; lines: number; complete: number; invoices: number; waiting: number; problems: number; count: number }[]>`
    select o.id, o.number, s.name as supplier, o.ordered_on as "orderedOn", o.currency, o.status, l.value, l.lines, l.complete, d.invoices, d.waiting, d.problems, count(*) over ()::int as count
    from orders o join suppliers s on s.id = o.supplier_id
    cross join lateral (select sum(round(quantity * unit_price, 2))::text as value, count(*)::int as lines, count(*) filter (where coalesce((select sum(r.quantity) from receipt_lines r where r.order_id = o.id and r.position = order_lines.position), 0) >= quantity)::int as complete from order_lines where order_id = o.id) l
    cross join lateral (select count(*) filter (where status <> 'REJECTED')::int as invoices, count(*) filter (where status = 'NEEDS_REVIEW')::int as waiting, count(*) filter (where status = 'NEEDS_REVIEW' and exists (select 1 from checks c where c.document_id = documents.id and c.code like 'ORDER%'))::int as problems from documents where order_id = o.id) d
    where o.workspace_id = ${me.workspaceId} ${status ? sql`and o.status = ${status}` : sql``} ${q ? sql`and (o.number ilike ${wordsLike(q)} or s.name ilike ${wordsLike(q)} or exists (select 1 from order_lines where order_id = o.id and description ilike ${wordsLike(q)}))` : sql``}
    order by o.status desc, o.ordered_on desc, o.created_at desc, o.id limit ${size} offset ${(page - 1) * size}`;
  return { rows: rows.map(({ count: _, ...row }) => row), count: rows[0]?.count ?? 0, page, size };
}

export async function getOrder(me: Me, id: string) {
  const [order] = await sql<{ id: string; number: string; supplierId: string; supplier: string; currency: string; orderedOn: string; note: string | null; status: "OPEN" | "CLOSED"; createdBy: string | null }[]>`select o.id, o.number, o.supplier_id as "supplierId", s.name as supplier, o.currency, o.ordered_on as "orderedOn", o.note, o.status, u.name as "createdBy" from orders o join suppliers s on s.id = o.supplier_id left join users u on u.id = o.created_by where o.id = ${id} and o.workspace_id = ${me.workspaceId}`;
  if (!order) throw notFound();
  const [lines, names, approved, receipts, documents] = await Promise.all([
    orderLines(sql, id), namesOf(sql, order.supplierId), approvedLines(sql, id),
    sql<{ id: string; receivedOn: string; note: string | null; actor: string; createdAt: Date; lines: { position: number; quantity: string }[] }[]>`select r.id, r.received_on as "receivedOn", r.note, r.actor, r.created_at as "createdAt", (select jsonb_agg(jsonb_build_object('position', l.position, 'quantity', trim_scale(l.quantity)::text) order by l.position) from receipt_lines l where l.receipt_id = r.id) as lines from receipts r where r.order_id = ${id} order by r.received_on desc, r.created_at desc`,
    sql<{ id: string; name: string; number: string | null; issued: string | null; gross: string | null; currency: string | null; status: Status; problems: number }[]>`select d.id, d.name, d.number, d.issued, d.gross, d.currency, d.status, (select count(*)::int from checks c where c.document_id = d.id and c.level = 'ERROR') as problems from documents d where d.order_id = ${id} order by d.created_at desc, d.id limit 100`,
  ]);
  const used = lines.map(() => 0n), billed = lines.map(() => 0n);
  for (const invoice of approved) assign(invoice, lines, names, used).forEach((at, index) => { if (at !== null) billed[at]! += parts(invoice[index]!.quantity ?? "0"); });
  const sum = (of: (line: (typeof lines)[number], index: number) => string) => money(lines.reduce((all, line, index) => all + times(of(line, index), line.unitPrice), 0n));
  return {
    ...order, lines: lines.map((line, index) => ({ ...line, billed: plain(billed[index]!), amount: money(times(line.quantity, line.unitPrice)) })), receipts: [...receipts], documents: [...documents],
    value: { ordered: sum(({ quantity }) => quantity), received: sum(({ received }) => received), billed: money(approved.flat().reduce((all, { amount }) => all + cents(amount ?? "0"), 0n)) },
  };
}
