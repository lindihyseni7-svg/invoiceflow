import { createHash } from "node:crypto";
import { check, inOrder, type Check, type Values } from "../engine/checks";
import { learn, supplierKey, tidy, useLessons as withLessons, wordsIn } from "../engine/learn";
import { textOf } from "../engine/layout";
import { isMoney, isNumber } from "../engine/money";
import { isDate } from "../engine/dates";
import { fieldNames, type Box, type FieldName, type Fields, type Found, type Lesson, type Line, type Paper, type Reading } from "../engine/types";
import type { Me } from "./auth";
import { orderChecks } from "./compare";
import { alone, json, sql, type Tx } from "./db";
import { notFound, Problem } from "./errors";
import { log } from "./log";
import { kindOf, open, understand, Unreadable, type Kind } from "./read";
import { wake } from "./worker";

export type Status = "UPLOADED" | "PROCESSING" | "NEEDS_REVIEW" | "VALIDATED" | "REJECTED" | "FAILED";
export type Row = {
  id: string; workspace_id: string; file_hash: string; name: string; kind: Kind; size: number; status: Status; origin: string; uploaded_by: string | null; created_at: Date; attempts: number; problem: string | null; read_ms: number | null; source: string | null; pages: number | null; language: string | null; paper: Paper | null; data: Reading | null;
  supplier_id: string | null; supplier_key: string | null; number: string | null; issued: string | null; due: string | null; currency: string | null; net: string | null; tax: string | null; gross: string | null; supplier_name: string | null; supplier_address: string | null; supplier_tax_id: string | null; iban: string | null; reference: string | null;
  found: Partial<Record<FieldName, Omit<Found, "value">>>; category: string | null; note: string | null; decided_by: string | null; decided_at: Date | null; decision_reason: string | null; by_rule: boolean; paid_at: Date | null; version: number; order_id: string | null; order_by_person: boolean;
};
/** The name of every value in the database. */
export const columns = { number: "number", issued: "issued", due: "due", currency: "currency", net: "net", tax: "tax", gross: "gross", supplierName: "supplier_name", supplierAddress: "supplier_address", supplierTaxId: "supplier_tax_id", iban: "iban", reference: "reference" } as const satisfies Record<FieldName, keyof Row>;
export const valuesOf = (row: Row): Values => Object.fromEntries(fieldNames.flatMap((name) => (row[columns[name]] ? [[name, row[columns[name]]]] : [])));
const plainPart = (value: string | null) => (value === null ? null : value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value);
export const linesOf = async (tx: Tx | typeof sql, id: string): Promise<Line[]> => (await tx<{ description: string; quantity: string | null; unit_price: string | null; tax_rate: string | null; amount: string | null; box: Box | null }[]>`select description, quantity, unit_price, tax_rate, amount, box from lines where document_id = ${id} order by position`).map((line) => ({ description: line.description, quantity: plainPart(line.quantity), unitPrice: plainPart(line.unit_price), taxRate: plainPart(line.tax_rate), amount: line.amount, box: line.box }));

const mostBytes = 10 * 1024 * 1024;
const mostDocuments = (isDemo: boolean) => (isDemo ? 100 : 1000);
export async function upload(me: Pick<Me, "id" | "name" | "workspaceId" | "isDemo">, name: string, bytes: Uint8Array, origin: "UPLOAD" | "API" = "UPLOAD") {
  if (bytes.length === 0) throw new Problem(422, "This file is empty.");
  if (bytes.length > mostBytes) throw new Problem(413, "This file is larger than 10 MB.");
  const kind = kindOf(bytes);
  if (!kind) throw new Problem(415, "Only PDF, PNG, JPG, Excel (.xlsx) and electronic invoices (.xml) can be read.");
  const hash = createHash("sha256").update(bytes).digest("hex"), title = name.replace(/[\u0000-\u001f/\\]/g, "").trim().slice(0, 160) || "Invoice";
  const id = await sql.begin(async (tx) => {
    // Two uploads at the same time can't both take the last free place.
    await tx`select 1 from workspaces where id = ${me.workspaceId} for update`;
    const [room] = await tx<{ count: number }[]>`select count(*)::int as count from documents where workspace_id = ${me.workspaceId}`;
    if (room!.count >= mostDocuments(me.isDemo)) throw new Problem(409, `A ${me.isDemo ? "demo" : "workspace"} holds ${mostDocuments(me.isDemo)} documents. Delete some that you don’t need.`);
    await tx`insert into files (hash, bytes) values (${hash}, ${Buffer.from(bytes)}) on conflict do nothing`;
    const [row] = await tx<{ id: string }[]>`insert into documents (workspace_id, file_hash, name, kind, size, uploaded_by, origin) values (${me.workspaceId}, ${hash}, ${title}, ${kind}, ${bytes.length}, ${me.id}, ${origin}) returning id`;
    await log(tx, { workspaceId: me.workspaceId, documentId: row!.id, userId: me.id, actor: me.name, kind: "UPLOAD", message: "uploaded the document" });
    return row!.id;
  });
  wake();
  return { id };
}

type Supplier = { id: string; key: string; name: string; iban: string | null; tax_id: string | null; currency: string | null };
/** The tax number says it best, then the name. */
export async function supplierOf(tx: Tx, workspaceId: string, taxId: string | null, key: string | null): Promise<Supplier | null> {
  const [row] = await tx<Supplier[]>`select id, key, name, iban, tax_id, currency from suppliers where workspace_id = ${workspaceId} and (tax_id = ${taxId} or key = ${key}) order by (tax_id is not distinct from ${taxId}) desc limit 1`;
  return row ?? null;
}
const lessonsOf = async (tx: Tx, supplierId: string) => (await tx<{ place: Lesson }[]>`select place from lessons where supplier_id = ${supplierId}`).map(({ place }) => place);

export async function runChecks(tx: Tx, row: Row, today = new Date().toISOString().slice(0, 10)): Promise<Check[]> {
  const supplier = await supplierOf(tx, row.workspace_id, row.supplier_tax_id, row.supplier_key);
  const history = supplier ? await tx<{ gross: string }[]>`select gross from documents where supplier_id = ${supplier.id} and status = 'VALIDATED' and gross is not null and id <> ${row.id} order by issued desc limit 40` : [];
  // Of two that are the same, the later one is the duplicate.
  const others = await tx<{ id: string; name: string; number: string | null; issued: string | null; gross: string | null; same: boolean }[]>`
    select id, name, number, issued, gross, file_hash = ${row.file_hash} as same from documents
    where workspace_id = ${row.workspace_id} and id <> ${row.id} and status in ('NEEDS_REVIEW', 'VALIDATED') and (created_at, id) < (${row.created_at}, ${row.id})
      and (file_hash = ${row.file_hash} or supplier_id = ${supplier?.id ?? null} or supplier_key = ${row.supplier_key})
      and (file_hash = ${row.file_hash} or number is not null and regexp_replace(lower(number), '[^a-z0-9]', '', 'g') = regexp_replace(lower(${row.number}::text), '[^a-z0-9]', '', 'g') or (gross = ${row.gross} and issued = ${row.issued}))
    order by created_at limit 3`;
  const checks = check(valuesOf(row), await linesOf(tx, row.id), {
    today, sure: Object.fromEntries(Object.entries(row.found).map(([name, { sure }]) => [name, sure])),
    supplier: supplier && { iban: supplier.iban, taxId: supplier.tax_id, currency: supplier.currency, grossAmounts: history.map(({ gross }) => gross) },
    others: others.map(({ same, ...other }) => ({ ...other, isSameFile: same })),
  });
  checks.push(...await orderChecks(tx, row, supplier?.id ?? null)); inOrder(checks);
  await tx`delete from checks where document_id = ${row.id}`;
  if (checks.length > 0) await tx`insert into checks ${tx(checks.map((one, position) => ({ document_id: row.id, position, code: one.code, level: one.level, field: one.field, line: one.line, message: one.message, other_id: one.otherId ?? null })))}`;
  if ((supplier?.id ?? null) !== row.supplier_id) await tx`update documents set supplier_id = ${supplier?.id ?? null} where id = ${row.id}`;
  return checks;
}
/** Other invoices were compared with this one. When it changes, their answers can change too. */
export async function recheckOthers(tx: Tx, row: Row) {
  const others = await tx<Row[]>`select d.* from documents d where d.workspace_id = ${row.workspace_id} and d.id <> ${row.id} and d.status = 'NEEDS_REVIEW'
    and (d.id in (select document_id from checks where other_id = ${row.id}) or d.supplier_key = ${row.supplier_key} or d.supplier_id = ${row.supplier_id} or d.file_hash = ${row.file_hash} or d.order_id = ${row.order_id}) order by d.id limit 100 for update of d`;
  for (const other of others) await runChecks(tx, other);
}

async function saveReading(tx: Tx, id: string, { fields, lines, language }: Pick<Reading, "fields" | "language"> & { lines: Line[] | null }) {
  const values = Object.fromEntries(fieldNames.map((name) => [columns[name], fields[name]?.value ?? null]));
  const found = Object.fromEntries(Object.entries(fields).map(([name, { value: _, ...rest }]) => [name, rest]));
  await tx`update documents set ${tx({ ...values, supplier_key: fields.supplierName ? supplierKey(fields.supplierName.value) || null : null, language, found: json(found) } as never)} where id = ${id}`;
  if (lines === null) return;
  await tx`delete from lines where document_id = ${id}`;
  // What doesn't fit into a column was no number of an invoice.
  const fits = (value: string | null, most: number) => (value !== null && Math.abs(Number(value)) < most ? value : null);
  if (lines.length > 0) await tx`insert into lines ${tx(lines.slice(0, 500).map((line, position) => ({ document_id: id, position, description: line.description.slice(0, 300), quantity: fits(line.quantity, 1e9), unit_price: fits(line.unitPrice, 1e9), tax_rate: fits(line.taxRate, 1000), amount: fits(line.amount, 1e11), box: line.box ? json(line.box) : null })) as never)}`;
}
const fieldsOf = (row: Row): Fields => { const values = valuesOf(row); return Object.fromEntries(Object.entries(row.found).flatMap(([name, rest]) => { const value = values[name as FieldName]; return value ? [[name, { value, ...rest }]] : []; })); };

/** What a worker does with one document, from the bytes to the checks. */
export async function read(id: string) {
  const started = Date.now();
  const [job] = await sql<(Row & { bytes: Buffer; workspace: string; auto_approve: boolean })[]>`select d.*, f.bytes, w.name as workspace, w.auto_approve from documents d join files f on f.hash = d.file_hash join workspaces w on w.id = d.workspace_id where d.id = ${id}`;
  if (!job) return;
  let result: Awaited<ReturnType<typeof open>>;
  try { result = await open(new Uint8Array(job.bytes), job.kind); } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    await sql.begin(async (tx) => { await tx`update documents set status = 'FAILED', problem = ${error.message}, taken_at = null, version = version + 1 where id = ${id}`; await log(tx, { workspaceId: job.workspace_id, documentId: id, actor: "InvoiceFlow", kind: "READ", message: `could not read it: ${error.message}` }); });
    return;
  }
  const { paper, data, source } = result;
  await sql.begin(async (tx) => {
    await alone(tx, job.workspace_id);
    const [still] = await tx`select 1 from documents where id = ${id} and status = 'PROCESSING' for update`;
    if (!still) return;
    let reading = understand(paper, data, [], job.workspace);
    const supplier = await supplierOf(tx, job.workspace_id, reading.fields.supplierTaxId?.value ?? null, reading.fields.supplierName ? supplierKey(reading.fields.supplierName.value) : null);
    const lessons = supplier ? await lessonsOf(tx, supplier.id) : [];
    if (supplier && lessons.length > 0) {
      reading = understand(paper, data, lessons, job.workspace);
      const used = fieldNames.filter((name) => reading.fields[name]?.method === "LEARNED");
      if (used.length > 0) await tx`update lessons set uses = uses + 1 where supplier_id = ${supplier.id} and field in ${tx(used)}`;
    }
    await saveReading(tx, id, reading);
    await tx`update documents set status = 'NEEDS_REVIEW', paper = ${json(paper)}, data = ${data ? json(data) : null}, source = ${source}, pages = ${Math.max(1, paper.pages.length)}, read_ms = ${Date.now() - started}, problem = null, taken_at = null, version = version + 1, supplier_id = ${supplier?.id ?? null} where id = ${id}`;
    const [row] = await tx<Row[]>`select * from documents where id = ${id}`, checks = await runChecks(tx, row!);
    const errors = checks.filter(({ level }) => level === "ERROR").length, count = Object.keys(reading.fields).length;
    await log(tx, { workspaceId: job.workspace_id, documentId: id, actor: "InvoiceFlow", kind: "READ", message: `read ${count} values and ${reading.lines.length} lines${checks.length > 0 ? `, and found ${errors > 0 ? `${errors} ${errors === 1 ? "problem" : "problems"}` : "something to look at"}` : ", everything adds up"}` });
    // The rule only works for a supplier and an account that a person approved before.
    if (job.auto_approve && checks.length === 0 && supplier?.iban && supplier.iban === row!.iban) {
      await tx`update documents set status = 'VALIDATED', decided_at = now(), by_rule = true where id = ${id}`;
      await log(tx, { workspaceId: job.workspace_id, documentId: id, actor: "InvoiceFlow", kind: "DECIDE", message: "approved it by the rule: known supplier, known account and nothing wrong" });
    }
  });
}

/** Takes the row for this change, and only when it is still the version that the person saw. */
export async function take(tx: Tx, me: Me, id: string, version?: number): Promise<Row> {
  await alone(tx, me.workspaceId);
  const [row] = await tx<Row[]>`select * from documents where id = ${id} and workspace_id = ${me.workspaceId} for update`;
  if (!row) throw notFound();
  if (version !== undefined && row.version !== version) throw new Problem(409, "Somebody changed this invoice while you had it open. It was loaded again.");
  return row;
}
export const mustBeOpen = (row: Row) => { if (row.status !== "NEEDS_REVIEW") throw new Problem(409, row.status === "VALIDATED" || row.status === "REJECTED" ? "This invoice is decided already. Open it again to change it." : "This invoice can’t be changed now."); };

const formOf: Partial<Record<FieldName, [(text: string) => boolean, string]>> = { issued: [isDate, "This is not a date."], due: [isDate, "This is not a date."], net: [isMoney, "This is not an amount."], tax: [isMoney, "This is not an amount."], gross: [isMoney, "This is not an amount."], currency: [(text) => /^[A-Z]{3}$/.test(text), "A currency has three letters, such as EUR."] };
export type Change = { version: number; fields?: Partial<Record<FieldName, string | null>>; lines?: Omit<Line, "box">[]; category?: string | null; note?: string | null };
export async function change(me: Me, id: string, input: Change) {
  await sql.begin(async (tx) => {
    const row = await take(tx, me, id, input.version); mustBeOpen(row);
    const fields = fieldsOf(row), problems: Record<string, string> = {}, changed: Record<string, { from: string | null; to: string | null }> = {};
    for (const [key, value] of Object.entries(input.fields ?? {})) {
      const name = key as FieldName, before = fields[name]?.value ?? null, after = value?.trim() ? tidy(name, value) : null;
      if (value?.trim() && (after === null || (formOf[name] && !formOf[name][0](after)))) { problems[name] = formOf[name]?.[1] ?? "This can’t be used."; continue; }
      if (after === before) continue;
      changed[name] = { from: before, to: after };
      if (after === null) delete fields[name]; else fields[name] = { value: after, box: null, sure: 1, method: "PERSON" };
    }
    if (Object.keys(problems).length > 0) throw new Problem(422, "Please check the marked fields.", problems);
    const old = input.lines ? await linesOf(tx, id) : [];
    // A line that stays the same stays connected to its place on the paper.
    const lines = input.lines?.map((line, index) => ({ ...line, box: old.find((one) => one.description === line.description && one.amount === line.amount)?.box ?? (old.length === input.lines!.length ? (old[index]?.box ?? null) : null) })) ?? null;
    if (lines?.some((line) => (line.amount !== null && !isMoney(line.amount)) || [line.quantity, line.unitPrice, line.taxRate].some((one) => one !== null && !isNumber(one)))) throw new Problem(422, "A line has something in it that is not a number.");
    await saveReading(tx, id, { fields, lines, language: row.language as Reading["language"] });
    await tx`update documents set version = version + 1, category = ${input.category === undefined ? row.category : input.category}, note = ${input.note === undefined ? row.note : input.note} where id = ${id}`;
    const names = Object.keys(changed);
    if (names.length > 0 || lines) await log(tx, { workspaceId: me.workspaceId, documentId: id, userId: me.id, actor: me.name, kind: "EDIT", message: names.length > 0 ? `changed ${names.length === 1 ? "one value" : `${names.length} values`}${lines ? " and the lines" : ""}` : "changed the lines", detail: changed });
    const [now] = await tx<Row[]>`select * from documents where id = ${id}`; await runChecks(tx, now!); await recheckOthers(tx, now!);
  });
}

async function keepSupplier(tx: Tx, me: Me, row: Row): Promise<string> {
  const known = await supplierOf(tx, row.workspace_id, row.supplier_tax_id, row.supplier_key);
  if (known) return known.id;
  if (!row.supplier_name || !row.supplier_key) throw new Problem(422, "Please enter the supplier first.", { supplierName: "Who wrote this invoice?" });
  const [supplier] = await tx<{ id: string }[]>`insert into suppliers (workspace_id, name, key, address, tax_id, currency, category) values (${row.workspace_id}, ${row.supplier_name}, ${row.supplier_key}, ${row.supplier_address}, ${row.supplier_tax_id}, ${row.currency}, ${row.category}) returning id`;
  await log(tx, { workspaceId: row.workspace_id, documentId: row.id, userId: me.id, actor: me.name, kind: "SUPPLIER", message: `added the supplier ${row.supplier_name}` });
  return supplier!.id;
}

/** Somebody pointed at the right place. The value is taken from there, and the place is remembered for the next invoices of this supplier. */
export async function teach(me: Me, id: string, version: number, field: FieldName, box: Box) {
  return sql.begin(async (tx) => {
    const row = await take(tx, me, id, version); mustBeOpen(row);
    if (!row.paper || row.paper.words.length === 0) throw new Problem(422, "This document has no words to point at.");
    const words = wordsIn(row.paper, box), text = textOf(words);
    if (words.length === 0) throw new Problem(422, "There are no words in this place.");
    const value = tidy(field, text);
    if (value === null || (formOf[field] && !formOf[field][0](value))) throw new Problem(422, `“${text.slice(0, 60)}” can’t be used here. ${formOf[field]?.[1] ?? ""}`.trim());
    const exact = { page: box.page, x: Math.min(...words.map((word) => word.x)), y: Math.min(...words.map((word) => word.y)), w: 0, h: 0 };
    exact.w = Math.max(...words.map((word) => word.x + word.w)) - exact.x; exact.h = Math.max(...words.map((word) => word.y + word.h)) - exact.y;
    const fields = fieldsOf(row), before = fields[field]?.value ?? null; fields[field] = { value, box: exact, sure: 1, method: "PERSON" };
    await saveReading(tx, id, { fields, lines: null, language: row.language as Reading["language"] });
    await tx`update documents set version = version + 1 where id = ${id}`;
    const [now] = await tx<Row[]>`select * from documents where id = ${id}`;
    const place = learn(row.paper, field, exact);
    let isLearned = false, fixed = 0;
    if (place && now!.supplier_key && field !== "supplierName") {
      const supplierId = await keepSupplier(tx, me, now!); isLearned = true;
      await tx`insert into lessons (supplier_id, field, place, taught_by) values (${supplierId}, ${field}, ${json(place)}, ${me.id}) on conflict (supplier_id, field) do update set place = excluded.place, taught_by = excluded.taught_by, taught_at = now(), uses = 0`;
      // The invoices of this supplier that still wait are read again with it. What a person wrote there stays.
      const lessons = await lessonsOf(tx, supplierId);
      const waiting = await tx<Row[]>`select * from documents where workspace_id = ${me.workspaceId} and id <> ${id} and status = 'NEEDS_REVIEW' and paper is not null and (supplier_id = ${supplierId} or supplier_key = ${now!.supplier_key}) order by id limit 100 for update`;
      for (const other of waiting) {
        const old = fieldsOf(other);
        if (old[field]?.method === "PERSON") continue;
        const next = withLessons(other.paper!, old, lessons.filter((lesson) => lesson.field === field));
        if (next[field]?.value === old[field]?.value) continue;
        await saveReading(tx, other.id, { fields: next, lines: null, language: other.language as Reading["language"] });
        await tx`update documents set version = version + 1 where id = ${other.id}`; fixed++;
        await log(tx, { workspaceId: me.workspaceId, documentId: other.id, actor: "InvoiceFlow", kind: "READ", message: `read a value again, because ${me.name} showed its place on another invoice`, detail: { [field]: { from: old[field]?.value ?? null, to: next[field]?.value ?? null } } });
      }
      if (fixed > 0) await tx`update lessons set uses = uses + ${fixed} where supplier_id = ${supplierId} and field = ${field}`;
    }
    await log(tx, { workspaceId: me.workspaceId, documentId: id, userId: me.id, actor: me.name, kind: "TEACH", message: isLearned ? "showed the right place of a value" : "took a value from the paper", detail: { [field]: { from: before, to: value } } });
    const [after] = await tx<Row[]>`select * from documents where id = ${id}`; await runChecks(tx, after!); await recheckOthers(tx, after!);
    return { value, isLearned, fixed };
  });
}

export async function decide(me: Me, id: string, input: { version: number; decision: "APPROVE" | "REJECT" | "REOPEN"; reason?: string; acceptIban?: boolean }) {
  await sql.begin(async (tx) => {
    const row = await take(tx, me, id, input.version), reason = input.reason?.trim() || null;
    if (input.decision === "REOPEN") {
      if (row.status !== "VALIDATED" && row.status !== "REJECTED") throw new Problem(409, "This invoice is still open.");
      if (row.paid_at) throw new Problem(409, "This invoice is paid already.");
      await tx`update documents set status = 'NEEDS_REVIEW', decided_by = null, decided_at = null, decision_reason = null, by_rule = false, version = version + 1 where id = ${id}`;
    } else {
      mustBeOpen(row);
      if (input.decision === "REJECT") { if (!reason) throw new Problem(422, "Please say why.", { reason: "The others want to know why." }); }
      else {
        const errors = (await runChecks(tx, row)).filter(({ level }) => level === "ERROR"), missing = errors.find(({ code }) => code === "MISSING");
        if (missing) throw new Problem(422, "Something is missing.", { [missing.field!]: missing.message });
        const isChanged = errors.some(({ code }) => code === "IBAN_CHANGED");
        if (isChanged && me.role !== "ADMIN") throw new Problem(403, "The bank account changed. Only an admin can accept that.");
        if (isChanged && !input.acceptIban) throw new Problem(422, "Please confirm the new bank account.", { acceptIban: "Did you ask the supplier?" });
        if (errors.length > 0 && !reason) throw new Problem(422, "There are problems. Please say why it is right anyway.", { reason: "The others want to know why." });
        const supplierId = await keepSupplier(tx, me, row), isGood = !errors.some(({ code }) => code === "IBAN");
        await tx`update documents set supplier_id = ${supplierId} where id = ${id}`;
        // The first approved invoice says where this supplier is paid.
        if (row.iban && isGood) await tx`update suppliers set iban = ${row.iban}, iban_approved_by = ${me.id}, iban_approved_at = now() where id = ${supplierId} and (iban is null or ${isChanged}) and iban is distinct from ${row.iban}`;
        await tx`update suppliers set address = coalesce(address, ${row.supplier_address}), tax_id = coalesce(tax_id, ${row.supplier_tax_id}), currency = coalesce(currency, ${row.currency}), category = coalesce(category, ${row.category}) where id = ${supplierId}`;
        if (isChanged) await log(tx, { workspaceId: me.workspaceId, documentId: id, userId: me.id, actor: me.name, kind: "SUPPLIER", message: `accepted a new bank account for ${row.supplier_name}` });
      }
      await tx`update documents set status = ${input.decision === "APPROVE" ? "VALIDATED" : "REJECTED"}, decided_by = ${me.id}, decided_at = now(), decision_reason = ${reason}, by_rule = false, version = version + 1 where id = ${id}`;
    }
    const word = { APPROVE: "approved it", REJECT: "rejected it", REOPEN: "opened it again" }[input.decision];
    await log(tx, { workspaceId: me.workspaceId, documentId: id, userId: me.id, actor: me.name, kind: "DECIDE", message: reason ? `${word}: ${reason}` : word });
    const [now] = await tx<Row[]>`select * from documents where id = ${id}`; await recheckOthers(tx, now!);
  });
}

export async function readAgain(me: Me, id: string) {
  await sql.begin(async (tx) => {
    const row = await take(tx, me, id);
    if (row.status !== "FAILED" && row.status !== "NEEDS_REVIEW") throw new Problem(409, "Only an open invoice can be read again.");
    await tx`update documents set status = 'UPLOADED', attempts = 0, run_after = now(), version = version + 1 where id = ${id}`;
    await log(tx, { workspaceId: me.workspaceId, documentId: id, userId: me.id, actor: me.name, kind: "READ", message: "asked to read it again" });
  });
  wake();
}
export async function remove(me: Me, id: string) {
  await sql.begin(async (tx) => {
    const row = await take(tx, me, id);
    const others = (await tx<{ document_id: string }[]>`select document_id from checks where other_id = ${id} union select id from documents where order_id = ${row.order_id} and id <> ${id}`).map(({ document_id }) => document_id);
    await tx`delete from documents where id = ${id}`;
    await log(tx, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "DELETE", message: `deleted ${row.name}${row.number ? `, invoice ${row.number} of ${row.supplier_name}` : ""}` });
    for (const other of others.length > 0 ? await tx<Row[]>`select * from documents where id in ${tx(others)} and status = 'NEEDS_REVIEW' for update` : []) await runChecks(tx, other);
    await tx`delete from files where hash = ${row.file_hash} and not exists (select 1 from documents where file_hash = ${row.file_hash})`;
  });
}
