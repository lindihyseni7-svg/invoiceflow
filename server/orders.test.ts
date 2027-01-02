import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { draw, suppliers, type Invoice, type Item } from "../samples/make";

// Its own database, because the other tests empty theirs at the same time.
const url = new URL(process.env.DATABASE_URL!); url.pathname += "_orders"; const main = process.env.DATABASE_URL!; process.env.DATABASE_URL = url.href;
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined), set: (name: string, value: string) => jar.set(name, value), delete: (name: string) => jar.delete(name) }) }));
const { sql } = await import("./db"), { migrate } = await import("./migrate"), auth = await import("./auth"), docs = await import("./documents"), lists = await import("./lists"), orders = await import("./orders"), { work } = await import("./worker"), { handle } = await import("./api"), { keepDemosReady, startDemo } = await import("./demo");
let me: import("./auth").Me, count = 0;

beforeAll(async () => { const admin = postgres(main, { max: 1, onnotice: () => undefined }), name = url.pathname.slice(1); await admin.unsafe(`drop database if exists "${name}" with (force)`); await admin.unsafe(`create database "${name}"`); await admin.end(); await migrate(); });
afterAll(async () => { await keepDemosReady().catch(() => undefined); await sql.end(); });
beforeEach(async () => { await auth.register({ name: "Ana", company: "Test Company", email: `ana${++count}@example.com`, password: "a good password" }); me = (await auth.whoIs())!; });

const today = new Date().toISOString().slice(0, 10), supplier = suppliers[6]!, beans = (quantity = "10", unitPrice = "21.80"): Item => ({ description: "Coffee beans, 1 kg", quantity, unitPrice, taxRate: "20" }), cups = (quantity = "2"): Item => ({ description: "Paper cups, 1000 pieces", quantity, unitPrice: "34.25", taxRate: "20" });
const bill = async (number: string, items: Item[], more: Partial<Invoice> = {}) => { const { id } = await docs.upload(me, `${number}.pdf`, await draw({ supplier, number, issued: today, due: today, items, reference: "PO-77", ...more })); await work(); return lists.getDocument(me, id); };
const order = async (more: Partial<import("./orders").NewOrder> = {}) => (await orders.createOrder(me, { supplier: supplier.name, number: "PO-77", orderedOn: today, currency: "EUR", note: null, lines: [beans(), cups()], ...more })).id;
const arrive = (id: string, ...quantities: string[]) => orders.receive(me, id, { key: randomUUID(), receivedOn: today, note: "LS 1", lines: quantities.flatMap((quantity, position) => (quantity === "0" ? [] : [{ position, quantity }])) });
const codes = (document: { checks: { code: string }[] }) => document.checks.map(({ code }) => code), again = (id: string) => lists.getDocument(me, id);
const approve = async (id: string, reason?: string) => docs.decide(me, id, { version: (await again(id)).version, decision: "APPROVE", ...(reason && { reason }) });
const fails = async (action: Promise<unknown>, status: number) => { await expect(action).rejects.toMatchObject({ status }); };

test("ordered, arrived, billed", async () => {
  const id = await order(), document = await bill("1001", [beans(), cups()]);
  expect(codes(document)).toEqual(["ORDER_RECEIVED", "ORDER_RECEIVED"]); expect(document.order).toMatchObject({ id, number: "PO-77", agreed: "286.50", billed: "286.50" });
  await fails(docs.decide(me, document.id, { version: document.version, decision: "APPROVE" }), 422);
  await arrive(id, "8", "2"); expect((await again(document.id)).checks.map(({ message }) => message)).toEqual(["8 × “Coffee beans, 1 kg” arrived, but 10 are billed: 2 did not come yet."]);
  await arrive(id, "2"); expect(codes(await again(document.id))).toEqual([]);
  await approve(document.id); const after = await orders.getOrder(me, id);
  expect(after.lines.map(({ quantity, received, billed }) => [quantity, received, billed])).toEqual([["10", "10", "10"], ["2", "2", "2"]]); expect(after.value).toEqual({ ordered: "286.50", received: "286.50", billed: "286.50" }); expect(after.receipts.length).toBe(2);
  expect((await orders.listOrders(me, { q: "coffee" })).rows[0]).toMatchObject({ number: "PO-77", value: "286.50", lines: 2, complete: 2, invoices: 1, problems: 0 });
});

test("the same goods can't be billed twice, also not by two approvals at once", async () => {
  const id = await order(); await arrive(id, "10", "2");
  const first = await bill("1001", [beans("6")]), second = await bill("1002", [beans("6"), cups("1")]); expect(codes(first)).toEqual([]); expect(codes(second)).toEqual([]);
  const results = await Promise.allSettled([approve(first.id), approve(second.id)]); expect(results.filter(({ status }) => status === "fulfilled").length).toBe(1);
  const open = (await lists.listDocuments(me, { status: "NEEDS_REVIEW" })).rows[0]!, left = await again(open.id), done = left.id === first.id ? second.id : first.id;
  expect(left.checks.map(({ message }) => message)).toEqual(["10 × “Coffee beans, 1 kg” were ordered, but 6 were billed before and 6 now: 2 too many."]);
  // When the approved one is opened again, its goods are free again.
  await docs.decide(me, done, { version: (await again(done)).version, decision: "REOPEN" }); expect(codes(await again(left.id))).toEqual([]);
});

test("the rule never approves a mismatch", async () => {
  await sql`update workspaces set auto_approve = true where id = ${me.workspaceId}`;
  await approve((await bill("1000", [cups()], { reference: "x" })).id); const id = await order();
  const dear = await bill("1001", [beans("1", "23.00")]); expect(dear.status).toBe("NEEDS_REVIEW"); await arrive(id, "10", "2");
  const cheap = await bill("1002", [beans("1", "20.00")]); expect(cheap).toMatchObject({ status: "NEEDS_REVIEW", checks: [{ code: "ORDER_PRICE", level: "WARNING" }] });
  const silent = await bill("1003", [beans("1")], { reference: "nothing 1" }); expect(silent).toMatchObject({ status: "NEEDS_REVIEW", checks: [{ code: "ORDER", level: "WARNING" }] });
  expect(await bill("1004", [beans("3")])).toMatchObject({ status: "VALIDATED", byRule: true });
});

test("a person chooses the order and says which names are the same", async () => {
  const id = await order({ number: "B 12/2026", lines: [{ ...beans(), description: "House blend" }] }); await arrive(id, "10");
  let document = await bill("1001", [beans()], { reference: "PO-1" }); expect(codes(document)).toEqual(["ORDER"]); expect(document.orders.map(({ number }) => number)).toEqual(["B 12/2026"]);
  await orders.chooseOrder(me, document.id, document.version, id); document = await again(document.id); expect(codes(document)).toEqual(["ORDER_LINE"]); expect(document.order!.extra.length).toBe(1);
  await orders.sameName(me, document.id, document.version, 0, 0); document = await again(document.id); expect(codes(document)).toEqual([]);
  // The next invoice knows it already.
  expect(codes(await bill("1002", [beans("9")], { reference: "B12/2026" }))).toEqual([]);
  await orders.sameName(me, document.id, document.version, 0, null); document = await again(document.id); expect(codes(document)).toEqual(["ORDER_LINE"]);
  await orders.chooseOrder(me, document.id, document.version, null); document = await again(document.id); expect(codes(document)).toEqual([]); expect(document).toMatchObject({ order: null, orderByPerson: true });
  await orders.chooseOrder(me, document.id, document.version, "AUTO"); expect(codes(await again(document.id))).toEqual(["ORDER"]);
  await fails(orders.chooseOrder(me, document.id, document.version, id), 409);
});

test("a delivery is counted once, and a mistake is corrected with a minus", async () => {
  const id = await order(), key = randomUUID(), form = { key, receivedOn: today, note: "LS 7", lines: [{ position: 0, quantity: "10" }] };
  await Promise.all([orders.receive(me, id, form), orders.receive(me, id, form), orders.receive(me, id, form)]); expect((await orders.getOrder(me, id)).lines[0]!.received).toBe("10");
  await fails(orders.receive(me, id, { ...form, key: randomUUID(), note: null, lines: [{ position: 0, quantity: "-2" }] }), 422); await fails(orders.receive(me, id, { ...form, key: randomUUID(), lines: [{ position: 0, quantity: "-11" }] }), 422); await fails(orders.receive(me, id, { ...form, key: randomUUID(), lines: [{ position: 9, quantity: "1" }] }), 422);
  const document = await bill("1001", [beans()]); expect(codes(document)).toEqual([]);
  await arrive(id, "-2.5"); expect((await again(document.id)).checks[0]!.message).toContain("7.5 × "); expect((await orders.getOrder(me, id)).receipts.length).toBe(2);
});

test("an order that comes after its invoices counts what was approved before", async () => {
  const early = await bill("1001", [beans("7")]); expect(codes(early)).toEqual([]); await approve(early.id);
  const waiting = await bill("1002", [beans("7"), cups("1")]), id = await order(); await arrive(id, "10", "2");
  expect((await orders.getOrder(me, id)).lines[0]!.billed).toBe("7"); expect(codes(await again(waiting.id))).toEqual(["ORDER_QUANTITY"]);
});

test("closing, deleting and wrong forms", async () => {
  const id = await order(), document = await bill("1001", [beans()]);
  await fails(order({ number: "po 77" }), 409); await fails(order({ number: "--" }), 422); await fails(order({ number: "PO-78", lines: [beans("0")] }), 422); await fails(order({ number: "PO-78", lines: [beans("1", "cheap")] }), 422);
  await orders.setOrder(me, id, "CLOSED"); expect(codes(await again(document.id))).toContain("ORDER"); await fails(arrive(id, "1"), 409); await orders.setOrder(me, id, "OPEN");
  await orders.removeOrder(me, id); expect(await again(document.id)).toMatchObject({ order: null, checks: [] });
  const next = await order(); await arrive(next, "1"); await fails(orders.removeOrder(me, next), 409);
});

test("nobody else sees an order, and a viewer only looks", async () => {
  const id = await order(), mine = await bill("1001", [beans()]), owner = me;
  await auth.register({ name: "Eve", company: "Other", email: `eve${count}@example.com`, password: "a good password" }); const eve = (await auth.whoIs())!;
  await fails(orders.getOrder(eve, id), 404); await fails(orders.setOrder(eve, id, "CLOSED"), 404); await fails(orders.removeOrder(eve, id), 404); await fails(orders.receive(eve, id, { key: randomUUID(), receivedOn: today, note: null, lines: [{ position: 0, quantity: "1" }] }), 404); await fails(orders.chooseOrder(eve, mine.id, mine.version, null), 404);
  expect((await orders.listOrders(eve, {})).count).toBe(0);
  me = eve; const other = await bill("1001", [beans()]); await fails(orders.chooseOrder(eve, other.id, other.version, id), 404); expect(other.order).toBeNull(); me = owner;
  const call = (method: string, path: string, body?: unknown) => handle(new Request(`http://localhost:5070/api/${path}`, { method, headers: { host: "localhost:5070" }, ...(body !== undefined && { body: JSON.stringify(body) }) }));
  expect((await call("GET", `orders/${id}`)).status).toBe(404); expect((await call("POST", "orders", { supplier: "X", number: "1", orderedOn: "2026-02-31", currency: "EUR", lines: [] })).status).toBe(422);
  await sql`update users set role = 'VIEWER' where id = ${eve.id}`;
  expect((await call("GET", "orders")).status).toBe(200); for (const [method, path] of [["POST", "orders"], ["PATCH", `orders/${id}`], ["DELETE", `orders/${id}`], ["POST", `orders/${id}/receipts`], ["POST", `documents/${other.id}/order`], ["POST", `documents/${other.id}/same`]] as const) expect((await call(method, path, {})).status).toBe(403);
});

test("the demo has an invoice that fits its order, and one that doesn't", async () => {
  await startDemo(); me = (await auth.whoIs())!; const list = await orders.listOrders(me, {}); expect(list.count).toBe(3);
  const messages = async (name: string) => { const row = (await lists.listDocuments(me, { status: "NEEDS_REVIEW", q: name })).rows[0]!, document = await again(row.id); return [document.order?.number ?? null, ...document.checks.map(({ message }) => message)]; }, year = list.rows.find(({ supplier }) => supplier.startsWith("Example"))!.number;
  expect(await messages("Example")).toEqual([year]);
  expect((await messages("Muster")).slice(1)).toEqual(["“Akkuschrauber 18 V” was ordered for 149.00, but 156.50 is billed: 7.50 more each, 22.50 more for 3.", "4 × “Bohrer-Set, 25-teilig” arrived, but 6 are billed: 2 did not come yet."]);
});
