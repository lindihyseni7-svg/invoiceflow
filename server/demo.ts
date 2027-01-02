import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { extract } from "../engine/extract";
import { addDays } from "../engine/dates";
import { supplierKey } from "../engine/learn";
import { orderKey } from "../engine/match";
import { fieldNames, type Paper, type Reading } from "../engine/types";
import { common, draw } from "../samples/make";
import { categories, ordersOf, story, type Scene } from "../samples/story";
import { startSession } from "./auth";
import { json, sql } from "./db";
import { columns, runChecks, type Row } from "./documents";
import { log } from "./log";
import { understand } from "./read";
import { readPdf } from "./pdf";

const company = "Sample Company", hours = 24, ahead = 2;
type Ready = { scene: Scene | null; file: string; kind: "PDF" | "IMAGE"; source: "TEXT" | "PHOTO"; bytes: Buffer; hash: string; paper: Paper; reading: Reading; status: Scene["status"]; daysAgo: number };
let made: { day: string; list: Promise<Ready[]> } | null = null;

/** The invoices of the demo go through the same engine as every upload. That is done once a day and not for every visitor. */
async function make(day: string): Promise<Ready[]> {
  const list: Ready[] = [];
  for (const scene of story(day)) {
    const bytes = Buffer.from(await draw(scene.invoice)), { attachments: _, ...paper } = await readPdf(new Uint8Array(bytes));
    list.push({ scene, file: scene.file, kind: "PDF", source: "TEXT", bytes, hash: createHash("sha256").update(bytes).digest("hex"), paper, reading: extract(paper, company), status: scene.status, daysAgo: scene.daysAgo });
  }
  // A picture takes seconds to read, so its words lie beside it. The recognition of this program wrote them, see samples/photo.ts.
  const bytes = readFileSync(join(process.cwd(), "samples/photo.jpg")), paper = JSON.parse(readFileSync(join(process.cwd(), "samples/photo.json"), "utf8")) as Paper;
  list.push({ scene: null, file: "IMG_2231.jpg", kind: "IMAGE", source: "PHOTO", bytes, hash: createHash("sha256").update(bytes).digest("hex"), paper, reading: understand(paper, null, [], company), status: "NEEDS_REVIEW", daysAgo: 0 });
  return list;
}
const today = () => new Date().toISOString().slice(0, 10);
const ready = () => { const day = today(); if (made?.day !== day) { const list = make(day); made = { day, list }; list.catch(() => { made = null; }); } return made.list; };

async function fill(): Promise<string> {
  const list = await ready(), now = Date.now();
  return sql.begin(async (tx) => {
    const [workspace] = await tx<{ id: string }[]>`insert into workspaces (name, iban, bic, is_demo, is_waiting, expires_at) values (${company}, 'XK051212012345678906', 'NCBVXKPR', true, true, now() + interval '7 days') returning id`;
    const id = workspace!.id, mark = randomUUID().slice(0, 8);
    const people = await tx<{ id: string; name: string }[]>`insert into users ${tx([{ name: "You", role: "ADMIN" as const }, { name: "Blerta (example)", role: "REVIEWER" as const }, { name: "Jonas (example)", role: "VIEWER" as const }].map(({ name, role }, index) => ({ workspace_id: id, email: `${index}-${mark}@demo.invalid`, name, role, verified_at: new Date() })))} returning id, name`;
    const helper = people.find(({ name }) => name.startsWith("Blerta"))!;
    await tx`insert into files ${tx([...new Map(list.map(({ hash, bytes }) => [hash, { hash, bytes }])).values()])} on conflict do nothing`;
    const known = common;
    const rows = await tx<{ id: string; key: string }[]>`insert into suppliers ${tx(known.map((one) => ({ workspace_id: id, name: one.name, key: supplierKey(one.name), address: `${one.street}, ${one.city}`, tax_id: one.taxId, currency: one.currency, iban: one.iban, iban_approved_by: helper.id, iban_approved_at: new Date(now - 92 * 86_400_000), category: categories[one.name]!, created_at: new Date(now - 92 * 86_400_000) })))} returning id, key`;
    const ordered = ordersOf(today()).map((one) => ({ ...one, id: randomUUID(), receipts: one.receipts.map((receipt) => ({ ...receipt, id: randomUUID() })) })), ago = (days: number) => new Date(now - days * 86_400_000);
    await tx`insert into orders ${tx(ordered.map((one) => ({ id: one.id, workspace_id: id, supplier_id: rows.find(({ key }) => key === supplierKey(one.supplier))!.id, number: one.number, key: orderKey(one.number), currency: "EUR", ordered_on: addDays(today(), -one.daysAgo), created_by: helper.id, created_at: ago(one.daysAgo) })))}`;
    await tx`insert into order_lines ${tx(ordered.flatMap((one) => one.items.map((item, position) => ({ order_id: one.id, position, description: item.description, quantity: item.quantity, unit_price: item.unitPrice, tax_rate: item.taxRate }))))}`;
    const receipts = ordered.flatMap((one) => one.receipts.map((receipt) => ({ ...receipt, order: one })));
    await tx`insert into receipts ${tx(receipts.map((one) => ({ id: one.id, order_id: one.order.id, key: randomUUID(), received_on: addDays(today(), -one.daysAgo), note: one.note, user_id: helper.id, actor: helper.name, created_at: ago(one.daysAgo) })))}`;
    await tx`insert into receipt_lines ${tx(receipts.flatMap((one) => one.quantities.map((quantity, position) => ({ receipt_id: one.id, order_id: one.order.id, position, quantity }))))}`;
    const documents = list.map((one, index) => {
      const { fields } = one.reading, key = fields.supplierName ? supplierKey(fields.supplierName.value) : null, at = new Date(now - one.daysAgo * 86_400_000 - (list.length - index) * 60_000), isDone = one.status !== "NEEDS_REVIEW";
      return { id: randomUUID(), workspace_id: id, file_hash: one.hash, name: one.file, kind: one.kind, size: one.bytes.length, status: one.status, origin: "SAMPLE", uploaded_by: helper.id, created_at: at, source: one.source, pages: one.paper.pages.length, language: one.reading.language, paper: json(one.paper), supplier_id: rows.find((row) => row.key === key)?.id ?? null, supplier_key: key,
        ...Object.fromEntries(fieldNames.map((name) => [columns[name], fields[name]?.value ?? null])), found: json(Object.fromEntries(Object.entries(fields).map(([name, { value: _, ...rest }]) => [name, rest]))),
        category: categories[fields.supplierName?.value ?? ""] ?? null, decided_by: isDone ? helper.id : null, decided_at: isDone ? new Date(at.getTime() + 3_600_000) : null, decision_reason: one.scene?.reason ?? null, paid_at: one.scene?.isPaid && one.status === "VALIDATED" ? new Date(at.getTime() + 20 * 86_400_000) : null };
    });
    await tx`insert into documents ${tx(documents as never)}`;
    const lines = documents.flatMap((document, index) => list[index]!.reading.lines.map((line, position) => ({ document_id: document.id, position, description: line.description, quantity: line.quantity, unit_price: line.unitPrice, tax_rate: line.taxRate, amount: line.amount, box: line.box ? json(line.box) : null })));
    await tx`insert into lines ${tx(lines as never)}`;
    const events = documents.flatMap((document, index) => [{ user_id: helper.id, actor: helper.name, kind: "UPLOAD", message: "uploaded the document", at: document.created_at }, { user_id: null, actor: "InvoiceFlow", kind: "READ", message: `read ${Object.keys(list[index]!.reading.fields).length} values and ${list[index]!.reading.lines.length} lines`, at: new Date(document.created_at.getTime() + 2_000) }, ...(document.decided_at ? [{ user_id: helper.id, actor: helper.name, kind: "DECIDE", message: document.status === "REJECTED" ? `rejected it: ${document.decision_reason}` : "approved it", at: document.decided_at }] : [])].map((event) => ({ ...event, workspace_id: id, document_id: document.id as string | null }))).concat(ordered.flatMap((one) => [{ message: `added order ${one.number} for ${one.supplier}`, at: ago(one.daysAgo) }, ...one.receipts.map(({ note, daysAgo }) => ({ message: `wrote down a delivery for order ${one.number}: ${note}`, at: ago(daysAgo) }))].map((event) => ({ ...event, user_id: helper.id, actor: helper.name, kind: "ORDER", workspace_id: id, document_id: null })))).sort((a, b) => a.at.getTime() - b.at.getTime());
    await tx`insert into events ${tx(events)}`;
    for (const row of await tx<Row[]>`select * from documents where workspace_id = ${id} and status = 'NEEDS_REVIEW' order by created_at`) await runChecks(tx, row);
    return id;
  });
}

/** The free server is slow, so a visitor gets a demo that was filled before. Only a second visitor right after waits for a new one. */
export async function startDemo() {
  const take = async () => (await sql<{ id: string }[]>`update workspaces set is_waiting = false, expires_at = now() + ${`${hours} hours`}::interval, created_at = now() where id = (select id from workspaces where is_waiting and created_at > now() - interval '1 day' order by created_at limit 1 for update skip locked) returning id`)[0]?.id;
  let id = await take();
  if (!id) { await fill(); id = await take(); }
  const [user] = await sql<{ id: string }[]>`select id from users where workspace_id = ${id!} and role = 'ADMIN'`;
  await log(sql, { workspaceId: id!, userId: user!.id, actor: "You", kind: "ACCOUNT", message: "opened the demo" });
  await startSession(user!.id, hours);
  void keepDemosReady().catch((error: unknown) => console.error("No demo was filled:", error));
}
let filling: Promise<void> | null = null;
export const keepDemosReady = () => (filling ??= (async () => {
  const [row] = await sql<{ count: number }[]>`select count(*)::int as count from workspaces where is_waiting and created_at > now() - interval '20 hours'`;
  for (let left = ahead - row!.count; left > 0; left--) await fill();
})().finally(() => { filling = null; }));

export async function sweep() {
  await sql`delete from workspaces where expires_at < now() or (is_waiting and created_at < now() - interval '1 day')`;
  await sql`delete from sessions where expires_at < now()`;
  await sql`delete from links where expires_at < now() - interval '30 days'`;
  await sql`delete from files f where created_at < now() - interval '1 hour' and not exists (select 1 from documents where file_hash = f.hash)`;
}
