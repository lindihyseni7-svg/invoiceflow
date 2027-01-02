import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { makeIban } from "../engine/bank";
import { draw, invent, suppliers, truthOf, type Invoice } from "../samples/make";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined), set: (name: string, value: string) => jar.set(name, value), delete: (name: string) => jar.delete(name) }) }));

const { sql } = await import("./db"), { migrate } = await import("./migrate"), auth = await import("./auth"), docs = await import("./documents"), lists = await import("./lists"), { startDemo, sweep } = await import("./demo"), { exportInvoices, paymentFile } = await import("./export"), { work } = await import("./worker"), { readSheet } = await import("./sheet"), { handle } = await import("./api");
let me: import("./auth").Me, count = 0;

beforeAll(async () => { const admin = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => undefined }); await admin.unsafe("drop schema public cascade; create schema public"); await admin.end(); await migrate(); await migrate(); });
afterAll(() => sql.end());
beforeEach(async () => { await auth.register({ name: "Ana", company: "Test Company", email: `ana${++count}@example.com`, password: "a good password" }); me = (await auth.whoIs())!; });

const add = async (invoice: Invoice, name = "invoice.pdf") => { const { id } = await docs.upload(me, name, await draw(invoice)); await work(); return lists.getDocument(me, id); };
const codes = (document: { checks: { code: string }[] }) => document.checks.map(({ code }) => code);
const fails = async (action: Promise<unknown>, status: number) => { await expect(action).rejects.toMatchObject({ status }); };
const recent = (seed: number, index: number, more: Partial<Invoice> = {}): Invoice => { const today = new Date().toISOString().slice(0, 10); return { ...invent(seed, suppliers[index]), issued: today, due: today, ...more }; };

test("from the upload to the approval", async () => {
  const invoice = recent(1, 0), truth = truthOf(invoice), document = await add(invoice);
  expect(document).toMatchObject({ status: "NEEDS_REVIEW", source: "TEXT", checks: [] });
  expect(document.fields).toMatchObject({ number: { value: truth.number }, gross: { value: truth.gross }, iban: { value: truth.iban } });
  expect(document.lines.length).toBe(truth.lines.length);
  await docs.decide(me, document.id, { version: document.version, decision: "APPROVE" });
  const after = await lists.getDocument(me, document.id), [supplier] = await lists.listSuppliers(me);
  expect(after).toMatchObject({ status: "VALIDATED", decider: "Ana", supplierId: supplier!.id });
  expect(supplier).toMatchObject({ name: "Drita Office Sh.p.k.", iban: truth.iban, documents: 1, gross: truth.gross });
  await fails(docs.change(me, document.id, { version: after.version, fields: { number: "x" } }), 409);
  expect(after.events.map(({ kind }) => kind)).toEqual(["DECIDE", "SUPPLIER", "READ", "UPLOAD"]);
});

test("a changed bank account needs an admin who confirms it", async () => {
  const first = await add(recent(1, 0)); await docs.decide(me, first.id, { version: first.version, decision: "APPROVE" });
  const iban = makeIban("LT", "3250012345678901"), second = await add(recent(7, 0, { iban }));
  expect(codes(second)).toEqual(["IBAN_CHANGED"]);
  await fails(docs.decide({ ...me, role: "REVIEWER" }, second.id, { version: second.version, decision: "APPROVE", reason: "ok", acceptIban: true }), 403);
  await fails(docs.decide(me, second.id, { version: second.version, decision: "APPROVE", reason: "ok" }), 422);
  await fails(docs.decide(me, second.id, { version: second.version, decision: "APPROVE", acceptIban: true }), 422);
  expect((await lists.listSuppliers(me))[0]!.iban).toBe(suppliers[0]!.iban);
  await docs.decide(me, second.id, { version: second.version, decision: "APPROVE", acceptIban: true, reason: "Called them" });
  expect((await lists.listSuppliers(me))[0]!.iban).toBe(iban);
});

test("a duplicate, until the first one is gone", async () => {
  const invoice = recent(2, 1), first = await add(invoice), second = await add({ ...invoice, reference: "Copy 2" }), third = await add(invoice);
  expect(codes(first)).toEqual([]); expect(codes(second)).toEqual(["DUPLICATE"]); expect(second.checks[0]!.otherId).toBe(first.id);
  expect(third.checks[0]!.message).toMatch(/same file/);
  await docs.remove(me, first.id);
  expect(codes(await lists.getDocument(me, second.id))).toEqual([]);
});

test("one place is shown, and the other invoices of the supplier are right too", async () => {
  const odd = suppliers.findIndex(({ look }) => look === "odd"), all = [];
  for (const seed of [401, 402, 403]) all.push(await add(recent(seed, odd)));
  const truths = [401, 402, 403].map((seed) => truthOf(recent(seed, odd)));
  expect(all.map(({ fields }) => fields.number?.value)).toEqual(["K-4471", "K-4471", "K-4471"]);
  expect(codes(all[1]!)).toContain("DUPLICATE");
  const word = all[0]!.paper!.words.find(({ text }) => text === truths[0]!.number)!;
  const result = await docs.teach(me, all[0]!.id, all[0]!.version, "number", word);
  expect(result).toEqual({ value: truths[0]!.number, isLearned: true, fixed: 2 });
  for (const [index, { id }] of all.entries()) { const now = await lists.getDocument(me, id); expect(now.fields.number?.value).toBe(truths[index]!.number); expect(codes(now)).toEqual([]); }
  const next = await add(recent(404, odd));
  expect(next.fields.number).toMatchObject({ value: truthOf(recent(404, odd)).number, method: "LEARNED" });
  await fails(docs.teach(me, next.id, next.version, "issued", next.paper!.words[0]!), 422);
});

test("a change is checked again and never overwrites another one", async () => {
  const document = await add(recent(3, 2, { wrongGross: "1.00" }));
  expect(codes(document)).toContain("TOTAL");
  const truth = truthOf(recent(3, 2));
  await docs.change(me, document.id, { version: document.version, fields: { gross: ` £${truth.gross} ` } });
  const after = await lists.getDocument(me, document.id);
  expect(codes(after)).toEqual([]); expect(after.fields.gross).toMatchObject({ value: truth.gross, method: "PERSON" });
  await fails(docs.change(me, document.id, { version: document.version, fields: { number: "A1" } }), 409);
  await fails(docs.change(me, document.id, { version: after.version, fields: { gross: "a lot" } }), 422);
  await fails(docs.change(me, document.id, { version: after.version, fields: { issued: "2026-02-31" } }), 422);
  const lines = after.lines.map(({ box: _, ...line }) => line); lines[0]!.quantity = "999";
  await docs.change(me, document.id, { version: after.version, lines });
  expect(codes(await lists.getDocument(me, document.id))).toContain("LINE");
});

test("another workspace sees nothing", async () => {
  const document = await add(recent(1, 0)), stranger = { ...me, workspaceId: "00000000-0000-4000-8000-000000000000" };
  await fails(lists.getDocument(stranger, document.id), 404); await fails(lists.fileOf(stranger, document.id), 404); await fails(docs.remove(stranger, document.id), 404);
  await fails(docs.change(stranger, document.id, { version: document.version, fields: {} }), 404);
  expect((await lists.listDocuments(stranger, {})).count).toBe(0);
});

test("the rule approves only what a person approved before", async () => {
  await sql`update workspaces set auto_approve = true where id = ${me.workspaceId}`;
  const first = await add(recent(1, 0)); expect(first.status).toBe("NEEDS_REVIEW");
  await docs.decide(me, first.id, { version: first.version, decision: "APPROVE" });
  expect(await add(recent(7, 0))).toMatchObject({ status: "VALIDATED", byRule: true });
  expect((await add(recent(8, 0, { wrongGross: "5.00" }))).status).toBe("NEEDS_REVIEW");
});

test("a broken file fails with a reason, and two workers don't take the same one", async () => {
  await fails(docs.upload(me, "a.txt", new TextEncoder().encode("hello")), 415);
  const { id } = await docs.upload(me, "broken.pdf", new TextEncoder().encode("%PDF-1.7 nothing")); await work();
  expect(await lists.getDocument(me, id)).toMatchObject({ status: "FAILED", problem: "This PDF is damaged and can’t be opened." });
  const ids = await Promise.all([1, 2, 3].map(async (seed) => (await docs.upload(me, `${seed}.pdf`, await draw(recent(seed, seed)))).id));
  await Promise.all([work(), work()]); await work();
  for (const one of ids) expect((await lists.getDocument(me, one)).events.filter(({ kind }) => kind === "READ").length).toBe(1);
});

test("exports", async () => {
  const document = await add(recent(5, 6)), truth = truthOf(recent(5, 6));
  const text = async (format: "csv" | "json") => new TextDecoder().decode((await exportInvoices(me, {}, format)).body);
  expect((await text("csv")).split("\r\n")[1]).toContain(`${truth.net},${truth.tax},${truth.gross}`);
  expect(JSON.parse(await text("json"))[0]).toMatchObject({ number: truth.number, gross: truth.gross, lines: expect.arrayContaining([expect.objectContaining({ amount: truth.lines[0]!.amount })]) });
  const rows = readSheet((await exportInvoices(me, {}, "xlsx")).body); expect(rows[1]![0]).toBe(truth.number); expect(Number(rows[1]![8])).toBe(Number(truth.gross));
  expect(new TextDecoder().decode((await exportInvoices(me, {}, "pdf")).body.slice(0, 5))).toBe("%PDF-");
  await docs.change(me, document.id, { version: document.version, fields: { number: "=1+1" } });
  expect((await text("csv")).split("\r\n")[1]).toMatch(/^'=1\+1,/);
  await fails(exportInvoices(me, { q: "nothing like this" }, "csv"), 422);
});

test("a payment file holds only what was approved, once", async () => {
  const document = await add(recent(1, 0)), date = new Date().toISOString().slice(0, 10), payer = { ...me, ownIban: suppliers[1]!.iban };
  await fails(paymentFile(me, [document.id], date), 422); await fails(paymentFile(payer, [document.id], date), 422);
  await docs.decide(me, document.id, { version: document.version, decision: "APPROVE" });
  const { body } = await paymentFile(payer, [document.id], date), gross = truthOf(recent(1, 0)).gross;
  expect(body).toContain(`<CtrlSum>${gross}</CtrlSum>`); expect(body).toContain(`<InstdAmt Ccy="EUR">${gross}</InstdAmt>`); expect(body).toContain(suppliers[0]!.iban);
  await fails(paymentFile(payer, [document.id], date), 422);
});

test("accounts", async () => {
  await fails(auth.register({ name: "B", company: "B", email: me.email.toUpperCase(), password: "a good password" }), 409);
  await fails(auth.login(me.email, "wrong"), 401); await fails(auth.login("nobody@example.com", "wrong"), 401);
  await auth.login(me.email.toUpperCase(), "a good password"); expect((await auth.whoIs())!.id).toBe(me.id);
  const { url } = await auth.invite(me, `new${count}@example.com`, "VIEWER"), token = new URL(url).searchParams.get("token")!;
  await auth.join(token, "Ben", "another password"); const ben = (await auth.whoIs())!;
  expect(ben).toMatchObject({ role: "VIEWER", workspaceId: me.workspaceId }); await fails(auth.join(token, "Eve", "another password"), 410);
  const again = new URL((await auth.resetFor(me, ben.id)).url).searchParams.get("token")!, old = jar.get("invoiceflow")!;
  await auth.reset(again, "a third password"); jar.set("invoiceflow", old); expect(await auth.whoIs()).toBeNull();
  await fails(auth.reset(again, "a fourth password"), 410);
});

test("the API asks for the right person and the right form", async () => {
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => handle(new Request(`http://localhost:5070/api/${path}`, { method, headers: { host: "localhost:5070", ...headers }, ...(body !== undefined && { body: JSON.stringify(body) }) }));
  expect((await call("PATCH", "workspace", { name: "" })).status).toBe(422);
  expect((await call("PATCH", "workspace", { name: "X", iban: "", bic: "", autoApprove: false }, { origin: "https://evil.example" })).status).toBe(403);
  const { key } = (await (await call("POST", "keys", { name: "Scanner" })).json()) as { key: string }, token = jar.get("invoiceflow")!;
  jar.clear(); expect((await call("GET", "documents")).status).toBe(401); expect((await call("GET", "nothing")).status).toBe(404); expect((await call("DELETE", "health")).status).toBe(405);
  const form = new FormData(); form.set("file", new File([await draw(recent(1, 0)) as BlobPart], "scan.pdf"));
  const sent = await handle(new Request("http://localhost:5070/api/documents", { method: "POST", body: form, headers: { authorization: `Bearer ${key}` } })); expect(sent.status).toBe(200);
  jar.set("invoiceflow", token); await sql`update users set role = 'VIEWER' where id = ${me.id}`;
  expect((await call("GET", "documents")).status).toBe(200); expect((await call("POST", "payments", { ids: [], date: "x" })).status).toBe(403);
  expect((await call("GET", "export?format=csv&status=VALIDATED")).status).toBe(422);
});

test("the demo has something of everything", async () => {
  await startDemo(); const demo = (await auth.whoIs())!; expect(demo.isDemo).toBe(true);
  const waiting = await lists.listDocuments(demo, { status: "NEEDS_REVIEW", size: 100 });
  const seen = await sql<{ code: string }[]>`select distinct c.code from checks c join documents d on d.id = c.document_id where d.workspace_id = ${demo.workspaceId} order by 1`;
  expect(seen.map(({ code }) => code)).toEqual(expect.arrayContaining(["DUPLICATE", "IBAN_CHANGED", "TOTAL"]));
  const clean = waiting.rows.filter(({ errors, warnings }) => errors + warnings === 0).length; expect(clean).toBeGreaterThan(2);
  const history = await lists.listDocuments(demo, { status: "VALIDATED" }); expect(history.count).toBe(41);
  const wrong = (await sql<{ name: string; message: string }[]>`select d.name, c.message from checks c join documents d on d.id = c.document_id where d.workspace_id = ${demo.workspaceId} order by d.created_at`).map(({ name, message }) => `${name}: ${message}`);
  expect(wrong.length, wrong.join("\n")).toBeLessThan(14);
  const stats = await lists.overview(demo); expect(stats.days.length).toBe(30); expect(stats.duplicates).toBeGreaterThan(0);
  expect((await lists.quality(demo)).all.documents).toBe(41);
  await sql`update workspaces set expires_at = now() - interval '1 minute' where id = ${demo.workspaceId}`; await sweep(); expect(await auth.whoIs()).toBeNull();
});
