import { fieldNames, type FieldName } from "../engine/types";
import type { Me } from "./auth";
import { compareWithOrder } from "./compare";
import { sql } from "./db";
import { columns, linesOf, valuesOf, type Row, type Status } from "./documents";
import { notFound } from "./errors";

export type Filter = { q?: string; status?: Status; supplier?: string; problem?: string; from?: string; to?: string; paid?: "yes" | "no"; sort?: "new" | "old" | "gross" | "due" | "supplier"; page?: number; size?: number };
export const wordsLike = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;
export const where = (me: Me, filter: Filter) => sql`d.workspace_id = ${me.workspaceId}
  ${filter.status ? sql`and d.status = ${filter.status}` : sql``}
  ${filter.supplier ? sql`and d.supplier_id = ${filter.supplier}` : sql``}
  ${filter.from ? sql`and d.issued >= ${filter.from}` : sql``} ${filter.to ? sql`and d.issued <= ${filter.to}` : sql``}
  ${filter.paid === "yes" ? sql`and d.paid_at is not null` : filter.paid === "no" ? sql`and d.paid_at is null` : sql``}
  ${filter.problem ? sql`and exists (select 1 from checks c where c.document_id = d.id and (c.code = ${filter.problem} or ${filter.problem === "ANY"}))` : sql``}
  ${filter.q ? sql`and (d.name ilike ${wordsLike(filter.q)} or d.number ilike ${wordsLike(filter.q)} or d.supplier_name ilike ${wordsLike(filter.q)} or d.reference ilike ${wordsLike(filter.q)} or d.gross::text = ${filter.q.replace(",", ".")})` : sql``}`;
const orders = { new: sql`d.created_at desc, d.id`, old: sql`d.created_at, d.id`, gross: sql`d.gross desc nulls last, d.id`, due: sql`d.due nulls last, d.id`, supplier: sql`lower(d.supplier_name) nulls last, d.issued desc, d.id` };

export async function listDocuments(me: Me, filter: Filter) {
  const size = filter.size ?? 25, page = filter.page ?? 1;
  const rows = await sql<{ id: string; name: string; kind: string; status: Status; pages: number | null; createdAt: Date; number: string | null; issued: string | null; due: string | null; currency: string | null; gross: string | null; supplier: string | null; source: string | null; paidAt: Date | null; problem: string | null; errors: number; warnings: number; count: number }[]>`
    select d.id, d.name, d.kind, d.status, d.pages, d.created_at as "createdAt", d.number, d.issued, d.due, d.currency, d.gross, d.supplier_name as supplier, d.source, d.paid_at as "paidAt", d.problem,
      (select count(*)::int from checks where document_id = d.id and level = 'ERROR') as errors, (select count(*)::int from checks where document_id = d.id and level = 'WARNING') as warnings, count(*) over ()::int as count
    from documents d where ${where(me, filter)} order by ${orders[filter.sort ?? "new"]} limit ${size} offset ${(page - 1) * size}`;
  const counts = await sql<{ status: Status; count: number }[]>`select status, count(*)::int as count from documents where workspace_id = ${me.workspaceId} group by status`;
  return { rows: rows.map(({ count: _, ...row }) => row), count: rows[0]?.count ?? 0, page, size, counts: Object.fromEntries(counts.map(({ status, count }) => [status, count])) as Partial<Record<Status, number>> };
}

export async function getDocument(me: Me, id: string) {
  const [row] = await sql<(Row & { uploader: string | null; decider: string | null; supplier_iban: string | null })[]>`select d.*, u.name as uploader, p.name as decider, s.iban as supplier_iban from documents d left join users u on u.id = d.uploaded_by left join users p on p.id = d.decided_by left join suppliers s on s.id = d.supplier_id where d.id = ${id} and d.workspace_id = ${me.workspaceId}`;
  if (!row) throw notFound();
  const [lines, checks, events, next, lessons, order, orders] = await Promise.all([
    linesOf(sql, id),
    sql<{ code: string; level: "ERROR" | "WARNING"; field: FieldName | null; line: number | null; message: string; otherId: string | null }[]>`select code, level, field, line, message, other_id as "otherId" from checks where document_id = ${id} order by position`,
    sql<{ id: string; actor: string; kind: string; message: string; detail: Record<string, { from: string | null; to: string | null }> | null; at: Date }[]>`select id::text, actor, kind, message, detail, at from events where document_id = ${id} order by events.id desc limit 60`,
    // After a decision the next open one comes, the oldest first.
    sql<{ id: string }[]>`select id from documents where workspace_id = ${me.workspaceId} and status = 'NEEDS_REVIEW' and id <> ${id} order by (created_at, id) > (${row.created_at}, ${id}) desc, created_at, id limit 1`,
    row.supplier_id ? sql<{ field: FieldName }[]>`select field from lessons where supplier_id = ${row.supplier_id}` : [],
    compareWithOrder(sql, row, row.supplier_id),
    row.supplier_id ? sql<{ id: string; number: string; orderedOn: string; isOpen: boolean }[]>`select id, number, ordered_on as "orderedOn", status = 'OPEN' as "isOpen" from orders where supplier_id = ${row.supplier_id} order by status desc, ordered_on desc, id limit 50` : [],
  ]);
  const values = valuesOf(row);
  return {
    id, name: row.name, kind: row.kind, size: row.size, status: row.status, origin: row.origin, uploader: row.uploader, createdAt: row.created_at, problem: row.problem, readMs: row.read_ms, source: row.source, language: row.language, paper: row.paper, version: row.version,
    fields: Object.fromEntries(fieldNames.flatMap((name) => (values[name] ? [[name, { value: values[name], ...row.found[name] }]] : []))) as Partial<Record<FieldName, { value: string } & Row["found"][FieldName]>>,
    supplierId: row.supplier_id, supplierIban: row.supplier_iban, category: row.category, note: row.note, decider: row.decider, decidedAt: row.decided_at, reason: row.decision_reason, byRule: row.by_rule, paidAt: row.paid_at,
    lines, checks: [...checks], events: [...events], nextId: next[0]?.id ?? null, taught: lessons.map(({ field }) => field),
    /** The order, line by line beside this invoice, and the others that could be meant. */
    order: order && { ...order, checks: undefined }, orderByPerson: row.order_by_person, orders: [...orders],
  };
}

export async function overview(me: Me) {
  const id = me.workspaceId;
  const [counts, days, months, problems, categories, due, slow] = await Promise.all([
    sql<{ status: Status; count: number }[]>`select status, count(*)::int as count from documents where workspace_id = ${id} group by status`,
    sql<{ day: string; count: number }[]>`select day::date::text as day, count(d.id)::int as count from generate_series(current_date - 29, current_date, '1 day') day left join documents d on d.workspace_id = ${id} and d.created_at::date = day::date group by day order by day`,
    // Different currencies can't be added, so every one has its own numbers.
    sql<{ month: string; currency: string; gross: string }[]>`select to_char(issued, 'YYYY-MM') as month, currency, sum(gross)::text as gross from documents where workspace_id = ${id} and status = 'VALIDATED' and issued > current_date - interval '6 months' and currency is not null group by 1, 2 order by 1, 2`,
    sql<{ code: string; count: number }[]>`select c.code, count(distinct c.document_id)::int as count from checks c join documents d on d.id = c.document_id where d.workspace_id = ${id} and d.status = 'NEEDS_REVIEW' group by 1 order by 2 desc`,
    sql<{ category: string; currency: string; gross: string }[]>`select coalesce(category, 'Without a category') as category, currency, sum(gross)::text as gross from documents where workspace_id = ${id} and status = 'VALIDATED' and currency is not null group by 1, 2 order by sum(gross) desc`,
    sql<{ id: string; supplier: string; number: string; due: string; gross: string; currency: string }[]>`select id, supplier_name as supplier, number, due, gross, currency from documents where workspace_id = ${id} and status = 'VALIDATED' and paid_at is null and due is not null order by due, id limit 6`,
    sql<{ records: number; duplicates: number }[]>`select (select count(*)::int from lines l join documents d on d.id = l.document_id where d.workspace_id = ${id}) as records, (select count(distinct c.document_id)::int from checks c join documents d on d.id = c.document_id where d.workspace_id = ${id} and c.code = 'DUPLICATE') as duplicates`,
  ]);
  return { counts: Object.fromEntries(counts.map(({ status, count }) => [status, count])) as Partial<Record<Status, number>>, days: [...days], months: [...months], problems: [...problems], categories: [...categories], due: [...due], ...slow[0]! };
}

/** How good the reading was, measured by what people had to change before they approved. */
export async function quality(me: Me) {
  const rows = await sql<Pick<Row, "found" | "supplier_name" | "source" | "id" | "read_ms">[]>`select id, found, supplier_name, source, read_ms from documents where workspace_id = ${me.workspaceId} and status = 'VALIDATED' and kind <> 'XML' order by decided_at desc limit 500`;
  const measure = (list: typeof rows[number][]) => { const all = list.flatMap(({ found }) => Object.values(found)); return { documents: list.length, values: all.length, right: all.filter(({ method }) => method !== "PERSON").length }; };
  const fields = fieldNames.map((field) => { const all = rows.filter(({ found }) => found[field]).map(({ found }) => found[field]!); return { field, values: all.length, right: all.filter(({ method }) => method !== "PERSON").length, learned: all.filter(({ method }) => method === "LEARNED").length }; }).filter(({ values }) => values > 0);
  const bySupplier = [...Map.groupBy(rows, ({ supplier_name }) => supplier_name ?? "")].map(([supplier, list]) => ({ supplier, ...measure(list) })).sort((a, b) => a.right / a.values - b.right / b.values || b.documents - a.documents).slice(0, 20);
  const bySource = [...Map.groupBy(rows, ({ source }) => source ?? "TEXT")].map(([source, list]) => ({ source, ...measure(list) }));
  return { all: measure([...rows]), untouched: rows.filter(({ found }) => Object.values(found).every(({ method }) => method !== "PERSON")).length, fields, bySupplier, bySource };
}

export async function listSuppliers(me: Me, q = "") {
  return [...await sql<{ id: string; name: string; taxId: string | null; category: string | null; iban: string | null; currency: string | null; documents: number; waiting: number; gross: string | null; last: string | null; lessons: number }[]>`
    select s.id, s.name, s.tax_id as "taxId", s.category, s.iban, s.currency, count(d.id)::int as documents, count(d.id) filter (where d.status = 'NEEDS_REVIEW')::int as waiting, sum(d.gross) filter (where d.status = 'VALIDATED' and d.currency = s.currency)::text as gross, max(d.issued)::text as last, (select count(*)::int from lessons where supplier_id = s.id) as lessons
    from suppliers s left join documents d on d.supplier_id = s.id where s.workspace_id = ${me.workspaceId} ${q ? sql`and (s.name ilike ${wordsLike(q)} or s.tax_id ilike ${wordsLike(q)})` : sql``} group by s.id order by lower(s.name) limit 300`];
}
export async function getSupplier(me: Me, id: string) {
  const [supplier] = await sql<{ id: string; name: string; address: string | null; taxId: string | null; currency: string | null; iban: string | null; category: string | null; approvedBy: string | null; approvedAt: Date | null; createdAt: Date }[]>`select s.id, s.name, s.address, s.tax_id as "taxId", s.currency, s.iban, s.category, u.name as "approvedBy", s.iban_approved_at as "approvedAt", s.created_at as "createdAt" from suppliers s left join users u on u.id = s.iban_approved_by where s.id = ${id} and s.workspace_id = ${me.workspaceId}`;
  if (!supplier) throw notFound();
  const [months, documents, lessons, products] = await Promise.all([
    sql<{ month: string; gross: string; count: number }[]>`select to_char(issued, 'YYYY-MM') as month, sum(gross)::text as gross, count(*)::int as count from documents where supplier_id = ${id} and status = 'VALIDATED' and currency is not distinct from ${supplier.currency} and issued > current_date - interval '12 months' group by 1 order by 1`,
    sql<{ id: string; number: string | null; issued: string | null; gross: string | null; currency: string | null; status: Status; paidAt: Date | null }[]>`select id, number, issued, gross, currency, status, paid_at as "paidAt" from documents where supplier_id = ${id} order by issued desc nulls last, id limit 50`,
    sql<{ field: FieldName; anchor: string; uses: number; taughtBy: string | null; taughtAt: Date }[]>`select l.field, l.place->>'anchor' as anchor, l.uses, u.name as "taughtBy", l.taught_at as "taughtAt" from lessons l left join users u on u.id = l.taught_by where l.supplier_id = ${id} order by l.taught_at desc`,
    // The same thing with another price than last time is worth a call.
    sql<{ description: string; times: number; first: string; last: string; lastAt: string }[]>`select l.description, count(*)::int as times, (array_agg(l.unit_price order by d.issued))[1]::text as first, (array_agg(l.unit_price order by d.issued desc))[1]::text as last, max(d.issued)::text as "lastAt" from lines l join documents d on d.id = l.document_id where d.supplier_id = ${id} and d.status = 'VALIDATED' and l.unit_price is not null group by l.description order by count(*) desc, l.description limit 30`,
  ]);
  return { ...supplier, months: [...months], documents: [...documents], lessons: [...lessons], products: [...products] };
}

export async function activity(me: Me, filter: { before?: string; kind?: string; q?: string }) {
  const rows = await sql<{ id: string; actor: string; kind: string; message: string; at: Date; documentId: string | null; document: string | null }[]>`select e.id::text, e.actor, e.kind, e.message, e.at, e.document_id as "documentId", coalesce(d.supplier_name || coalesce(' ' || d.number, ''), d.name) as document from events e left join documents d on d.id = e.document_id where e.workspace_id = ${me.workspaceId} ${filter.before ? sql`and e.id < ${filter.before}` : sql``} ${filter.kind ? sql`and e.kind = ${filter.kind}` : sql``} ${filter.q ? sql`and (e.actor ilike ${wordsLike(filter.q)} or e.message ilike ${wordsLike(filter.q)} or d.supplier_name ilike ${wordsLike(filter.q)} or d.name ilike ${wordsLike(filter.q)} or d.number ilike ${wordsLike(filter.q)})` : sql``} order by e.id desc limit 41`;
  return { rows: rows.slice(0, 40), more: rows.length > 40 };
}
export const fileOf = async (me: Me, id: string) => { const [row] = await sql<{ name: string; kind: string; bytes: Buffer; hash: string; preview: Buffer | null }[]>`select d.name, d.kind, f.bytes, f.hash, f.preview from documents d join files f on f.hash = d.file_hash where d.id = ${id} and d.workspace_id = ${me.workspaceId}`; if (!row) throw notFound(); return row; };
export const columnNames = columns;
