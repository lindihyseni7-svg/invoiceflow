import { z } from "zod";
import { isIban } from "../engine/bank";
import { isDate } from "../engine/dates";
import { codes } from "../engine/checks";
import { fieldNames } from "../engine/types";
import { changePassword, endSession, forgot, hashOf, invitation, invite, join, login, newToken, register, reset, resetFor, sendLink, verify, whoIs, type Me, type Role } from "./auth";
import { sql } from "./db";
import { startDemo } from "./demo";
import { change, decide, readAgain, remove, teach, upload } from "./documents";
import { notFound, Problem } from "./errors";
import { exportInvoices, paymentFile } from "./export";
import { addressOf, limit } from "./limit";
import { activity, fileOf, getDocument, getSupplier, listDocuments, listSuppliers, overview, quality } from "./lists";
import { log } from "./log";
import { chooseOrder, createOrder, getOrder, listOrders, receive, removeOrder, sameName, setOrder } from "./orders";
import { canMail, siteUrl } from "./mail";
import { showPhoto } from "./photo";
import { sampleFiles } from "./samples";
import { supplierKey } from "../engine/learn";

type Input<S> = S extends z.ZodType ? z.infer<S> : undefined;
type Context<S> = { request: Request; id: string; me: Me; query: URLSearchParams; input: Input<S> };
type Route = { method: string; path: RegExp; role: Role | null; body?: z.ZodType; run: (context: Context<z.ZodType>) => Promise<unknown> };
const routes: Route[] = [];
/** The least role that may do it. An admin may do what a reviewer may, and everybody may look. */
const rank: Record<Role, number> = { VIEWER: 0, REVIEWER: 1, ADMIN: 2 };
function on<S extends z.ZodType | undefined>(method: string, path: string, role: Role | null, body: S, run: (context: Context<S>) => Promise<unknown>) {
  routes.push({ method, path: new RegExp(`^${path.replace(":id", "([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})")}$`), role, ...(body && { body }), run: run as Route["run"] });
}
const form = z.object;
const text = (most: number, message = "Please fill this in.") => z.string().trim().min(1, message).max(most, `At most ${most} letters.`);
const email = z.string().trim().toLowerCase().max(200).pipe(z.email("This is not an e-mail address."));
const password = z.string().min(10, "Please use at least 10 letters.").max(200);
const token = z.string().min(20).max(100);
const none = undefined, optional = (most: number) => z.string().trim().max(most, `At most ${most} letters.`).nullish().transform((value) => value || null);
const iban = optional(50).transform((value) => value?.replace(/\s/g, "").toUpperCase() ?? null).refine((value) => value === null || isIban(value), "The check digits of this IBAN are wrong.");
const id = z.uuid(), day = z.string().refine(isDate, "This is not a date.");

on("GET", "health", null, none, async () => { await sql`select 1`; return { ok: true }; });
on("GET", "me", null, none, async ({ me }) => ({ me: me ?? null, canMail }));
on("POST", "register", null, form({ name: text(80), company: text(80), email, password }), async ({ request, input }) => { limit(`register:${addressOf(request)}`, 10, 3_600_000); await register(input); });
on("POST", "login", null, form({ email: text(200), password: z.string().min(1, "Please fill this in.").max(200) }), async ({ request, input }) => { limit(`login-from:${addressOf(request)}`, 40, 15 * 60_000); await login(input.email, input.password); });
on("POST", "logout", null, none, endSession);
on("POST", "demo", null, none, async ({ request }) => { limit(`demo:${addressOf(request)}`, 12, 3_600_000); await startDemo(); });
on("POST", "forgot", null, form({ email }), async ({ request, input }) => { limit(`forgot:${addressOf(request)}`, 6, 3_600_000); await forgot(input.email); });
on("POST", "reset", null, form({ token, password }), ({ input }) => reset(input.token, input.password));
on("POST", "verify", null, form({ token }), ({ input }) => verify(input.token));
on("GET", "invitation", null, none, ({ query }) => invitation(query.get("token") ?? ""));
on("POST", "join", null, form({ token, name: text(80), password }), ({ input }) => join(input.token, input.name, input.password));

const real = (me: Me) => { if (me.isDemo) throw new Problem(403, "This is only possible in your own workspace, not in a demo."); };
on("POST", "me/password", "VIEWER", form({ now: z.string().max(200), password }), async ({ me, input }) => { real(me); await changePassword(me, input.now, input.password); });
on("PATCH", "me", "VIEWER", form({ name: text(80) }), async ({ me, input }) => { await sql`update users set name = ${input.name} where id = ${me.id}`; });
on("POST", "me/verify", "VIEWER", none, async ({ me }) => { real(me); if (!canMail) throw new Problem(503, "This server can’t send e-mails."); limit(`verify:${me.id}`, 3, 3_600_000); await sendLink("VERIFY", me.id, me.email); });

on("GET", "overview", "VIEWER", none, ({ me }) => overview(me));
on("GET", "quality", "VIEWER", none, ({ me }) => quality(me));

const choice = <T extends string>(...values: [T, ...T[]]) => z.enum(values).optional().catch(undefined);
const filter = form({ q: z.string().trim().max(100).optional(), status: choice("UPLOADED", "PROCESSING", "NEEDS_REVIEW", "VALIDATED", "REJECTED", "FAILED"), supplier: id.optional().catch(undefined), problem: z.string().refine((value) => value === "ANY" || value in codes).optional().catch(undefined), from: day.optional().catch(undefined), to: day.optional().catch(undefined), paid: choice("yes", "no"), sort: choice("new", "old", "gross", "due", "supplier"), page: z.coerce.number().int().min(1).max(10_000).optional().catch(1), size: z.coerce.number().int().min(1).max(100).optional().catch(25) });
const filterOf = (query: URLSearchParams) => filter.parse(Object.fromEntries([...query].filter(([, value]) => value !== "")));
on("GET", "documents", "VIEWER", none, ({ me, query }) => listDocuments(me, filterOf(query)));
on("POST", "documents", "REVIEWER", none, async ({ me, request }) => {
  limit(`upload:${me.workspaceId}`, 200, 3_600_000);
  if (Number(request.headers.get("content-length") ?? 0) > 10.5 * 1024 * 1024) throw new Problem(413, "This file is larger than 10 MB.");
  const file = (await request.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) throw new Problem(422, "Please send one file with the name “file”.");
  return upload(me, file.name, new Uint8Array(await file.arrayBuffer()), request.headers.has("authorization") ? "API" : "UPLOAD");
});
on("GET", "documents/:id", "VIEWER", none, ({ me, id }) => getDocument(me, id));
const number = z.string().max(20).nullable();
on("PATCH", "documents/:id", "REVIEWER", form({ version: z.int(), fields: z.partialRecord(z.enum(fieldNames), z.string().max(200).nullable()).optional(), lines: z.array(form({ description: z.string().trim().max(300), quantity: number, unitPrice: number, taxRate: number, amount: number })).max(500).optional(), category: optional(40).optional(), note: optional(1000).optional() }), async ({ me, id, input }) => { await change(me, id, input as Parameters<typeof change>[2]); return getDocument(me, id); });
const distance = z.number().min(-10).max(20_000);
on("POST", "documents/:id/teach", "REVIEWER", form({ version: z.int(), field: z.enum(fieldNames), box: form({ page: z.int().min(0).max(30), x: distance, y: z.number().min(-10).max(50_000), w: distance, h: distance }) }), async ({ me, id, input }) => ({ ...(await teach(me, id, input.version, input.field, input.box)), document: await getDocument(me, id) }));
on("POST", "documents/:id/decide", "REVIEWER", form({ version: z.int(), decision: z.enum(["APPROVE", "REJECT", "REOPEN"]), reason: z.string().max(300).optional(), acceptIban: z.boolean().optional() }), async ({ me, id, input }) => { await decide(me, id, input as Parameters<typeof decide>[2]); return getDocument(me, id); });
on("POST", "documents/:id/read", "REVIEWER", none, ({ me, id }) => readAgain(me, id));
on("DELETE", "documents/:id", "REVIEWER", none, ({ me, id }) => remove(me, id));
const types: Record<string, string> = { PDF: "application/pdf", IMAGE: "image/*", SHEET: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", XML: "application/xml" };
const send = (body: Uint8Array, type: string, name: string | null, more: Record<string, string> = {}) => new Response(body as BodyInit, { headers: { "content-type": type, "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", ...(name && { "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}` }), ...more } });
on("GET", "documents/:id/file", "VIEWER", none, async ({ me, id }) => { const file = await fileOf(me, id); return send(file.bytes, file.kind === "IMAGE" ? (file.bytes[0] === 0x89 ? "image/png" : "image/jpeg") : types[file.kind]!, file.name, { "cache-control": "private, max-age=3600" }); });
on("GET", "documents/:id/picture", "VIEWER", none, async ({ me, id }) => {
  const file = await fileOf(me, id);
  if (file.kind !== "IMAGE") throw notFound();
  const picture = file.preview ?? await showPhoto(new Uint8Array(file.bytes));
  if (!file.preview) await sql`update files set preview = ${Buffer.from(picture)} where hash = ${file.hash}`;
  return send(picture, "image/webp", null, { "cache-control": "private, max-age=86400" });
});

on("POST", "documents/:id/order", "REVIEWER", form({ version: z.int(), order: z.union([id, z.literal("AUTO")]).nullable() }), async ({ me, id, input }) => { await chooseOrder(me, id, input.version, input.order); return getDocument(me, id); });
on("POST", "documents/:id/same", "REVIEWER", form({ version: z.int(), line: z.int().min(0).max(500), position: z.int().min(0).max(500).nullable() }), async ({ me, id, input }) => { await sameName(me, id, input.version, input.line, input.position); return getDocument(me, id); });

const orderFilter = form({ q: z.string().trim().max(100).optional(), status: choice("OPEN", "CLOSED"), page: z.coerce.number().int().min(1).max(10_000).optional().catch(1) }), written = z.string().trim().max(20);
on("GET", "orders", "VIEWER", none, ({ me, query }) => listOrders(me, orderFilter.parse(Object.fromEntries([...query].filter(([, value]) => value !== "")))));
on("POST", "orders", "REVIEWER", form({ supplier: text(120), number: text(60), orderedOn: day, currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "Three letters, such as EUR."), note: optional(300), lines: z.array(form({ description: z.string().trim().max(300), quantity: written, unitPrice: written, taxRate: written.nullish().transform((value) => value || null) })).min(1, "An order needs at least one line.").max(200, "At most 200 lines.") }), ({ me, input }) => { limit(`order:${me.workspaceId}`, 300, 3_600_000); return createOrder(me, input); });
on("GET", "orders/:id", "VIEWER", none, ({ me, id }) => getOrder(me, id));
on("PATCH", "orders/:id", "REVIEWER", form({ status: z.enum(["OPEN", "CLOSED"]) }), async ({ me, id, input }) => { await setOrder(me, id, input.status); return getOrder(me, id); });
on("DELETE", "orders/:id", "REVIEWER", none, ({ me, id }) => removeOrder(me, id));
on("POST", "orders/:id/receipts", "REVIEWER", form({ key: id, receivedOn: day, note: optional(300), lines: z.array(form({ position: z.int().min(0).max(500), quantity: written })).min(1, "What arrived?").max(200) }), async ({ me, id, input }) => { await receive(me, id, input); return getOrder(me, id); });

on("GET", "suppliers", "VIEWER", none, ({ me, query }) => listSuppliers(me, query.get("q")?.slice(0, 100)));
on("GET", "suppliers/:id", "VIEWER", none, ({ me, id }) => getSupplier(me, id));
on("PATCH", "suppliers/:id", "ADMIN", form({ name: text(120), address: optional(200), taxId: optional(30), category: optional(40), iban }), async ({ me, id, input }) => {
  const before = await getSupplier(me, id);
  await sql.begin(async (tx) => {
    const key = supplierKey(input.name);
    if (!key || (await tx`select 1 from suppliers where workspace_id = ${me.workspaceId} and key = ${key} and id <> ${id}`).length > 0) throw new Problem(409, "Please check the form.", { name: "There is a supplier with this name already." });
    const isNew = input.iban !== before.iban;
    await tx`update suppliers set name = ${input.name}, key = ${key}, address = ${input.address}, tax_id = ${input.taxId}, category = ${input.category}, iban = ${input.iban}, iban_approved_by = ${isNew ? (input.iban ? me.id : null) : sql`iban_approved_by`}, iban_approved_at = ${isNew ? (input.iban ? new Date() : null) : sql`iban_approved_at`} where id = ${id}`;
    await log(tx, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "SUPPLIER", message: `changed the supplier ${input.name}${isNew ? " and its bank account" : ""}` });
  });
});
on("DELETE", "suppliers/:id/lessons", "REVIEWER", none, async ({ me, id, query }) => {
  const supplier = await getSupplier(me, id);
  await sql`delete from lessons where supplier_id = ${id} and field = ${query.get("field") ?? ""}`;
  await log(sql, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "TEACH", message: `made InvoiceFlow forget a place for ${supplier.name}` });
});

on("GET", "export", "VIEWER", none, async ({ me, query }) => { limit(`export:${me.workspaceId}`, 60, 3_600_000); const format = z.enum(["csv", "xlsx", "json", "pdf"]).catch("csv").parse(query.get("format")); const { body, type, name } = await exportInvoices(me, filterOf(query), format); return send(body, type, name); });
on("POST", "payments", "ADMIN", form({ ids: z.array(id).min(1, "Choose at least one invoice.").max(200).transform((list) => [...new Set(list)]), date: day }), async ({ me, input }) => { const { name, body } = await paymentFile(me, input.ids, input.date); return send(new TextEncoder().encode(body), "application/xml; charset=utf-8", name); });

on("GET", "activity", "VIEWER", none, ({ me, query }) => activity(me, { ...(/^\d{1,18}$/.test(query.get("before") ?? "") && { before: query.get("before")! }), ...(query.get("kind") && { kind: query.get("kind")!.slice(0, 20) }), ...(query.get("q") && { q: query.get("q")!.slice(0, 100) }) }));
on("PATCH", "workspace", "ADMIN", form({ name: text(80), iban, bic: optional(11).transform((value) => value?.toUpperCase() ?? null).refine((value) => value === null || /^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test(value), "A BIC has 8 or 11 letters and digits."), autoApprove: z.boolean() }), async ({ me, input }) => {
  await sql.begin(async (tx) => { await tx`update workspaces set name = ${input.name}, iban = ${input.iban}, bic = ${input.bic}, auto_approve = ${input.autoApprove} where id = ${me.workspaceId}`; await log(tx, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "SETTINGS", message: input.autoApprove === me.autoApprove ? "changed the settings" : `turned the approval by rule ${input.autoApprove ? "on" : "off"}` }); });
});
on("GET", "people", "VIEWER", none, async ({ me }) => ({ people: [...await sql`select id, name, email, role, created_at as "createdAt" from users where workspace_id = ${me.workspaceId} order by created_at, name`], invited: [...await sql`select email, role, expires_at as "expiresAt" from links where workspace_id = ${me.workspaceId} and kind = 'INVITE' and used_at is null and expires_at > now() order by created_at`] }));
on("POST", "people", "ADMIN", form({ email, role: z.enum(["ADMIN", "REVIEWER", "VIEWER"]) }), ({ me, input }) => { limit(`invite:${me.workspaceId}`, 20, 3_600_000); return invite(me, input.email, input.role as Role); });
const lastAdmin = "A workspace needs at least one admin.";
on("PATCH", "people/:id", "ADMIN", form({ role: z.enum(["ADMIN", "REVIEWER", "VIEWER"]) }), ({ me, id, input }) => sql.begin(async (tx) => {
  await tx`select 1 from workspaces where id = ${me.workspaceId} for update`;
  const [user] = await tx<{ name: string }[]>`update users set role = ${input.role} where id = ${id} and workspace_id = ${me.workspaceId} returning name`;
  if (!user) throw notFound();
  if ((await tx`select 1 from users where workspace_id = ${me.workspaceId} and role = 'ADMIN'`).length === 0) throw new Problem(409, lastAdmin);
  await log(tx, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "PEOPLE", message: `made ${user.name} ${input.role === "ADMIN" ? "an admin" : `a ${String(input.role).toLowerCase()}`}` });
}));
on("DELETE", "people/:id", "ADMIN", none, ({ me, id }) => sql.begin(async (tx) => {
  if (id === me.id) throw new Problem(409, "You can’t remove yourself.");
  const [user] = await tx<{ name: string }[]>`delete from users where id = ${id} and workspace_id = ${me.workspaceId} returning name`;
  if (!user) throw notFound();
  await log(tx, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "PEOPLE", message: `removed ${user.name}` });
}));
on("POST", "people/:id/reset", "ADMIN", none, ({ me, id }) => { real(me); return resetFor(me, id); });
on("GET", "keys", "ADMIN", none, async ({ me }) => [...await sql`select id, name, start, last_used_at as "lastUsedAt", created_at as "createdAt" from api_keys where workspace_id = ${me.workspaceId} order by created_at`]);
on("POST", "keys", "ADMIN", form({ name: text(60) }), async ({ me, input }) => {
  if ((await sql`select 1 from api_keys where workspace_id = ${me.workspaceId}`).length >= 10) throw new Problem(409, "Ten keys are enough. Delete one that nobody uses.");
  const key = `if_${newToken()}`;
  await sql`insert into api_keys (workspace_id, user_id, name, key_hash, start) values (${me.workspaceId}, ${me.id}, ${input.name}, ${hashOf(key)}, ${key.slice(0, 8)})`;
  await log(sql, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "SETTINGS", message: `made the API key ${input.name}` });
  return { key };
});
on("DELETE", "keys/:id", "ADMIN", none, async ({ me, id }) => { const [key] = await sql<{ name: string }[]>`delete from api_keys where id = ${id} and workspace_id = ${me.workspaceId} returning name`; if (!key) throw notFound(); await log(sql, { workspaceId: me.workspaceId, userId: me.id, actor: me.name, kind: "SETTINGS", message: `deleted the API key ${key.name}` }); });
on("GET", "samples", null, none, async ({ request }) => { limit(`samples:${addressOf(request)}`, 30, 3_600_000); return send(await sampleFiles(), "application/zip", "invoiceflow-samples.zip"); });

const answer = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
export async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url), path = url.pathname.replace(/^\/api\//, "");
  try {
    const fitting = routes.filter((route) => route.path.test(path)), route = fitting.find(({ method }) => method === request.method);
    if (!route) throw fitting.length > 0 ? new Problem(405, "This can’t be done here.") : notFound();
    // Another website can't send changes with the cookie of a visitor.
    const origin = request.headers.get("origin");
    if (request.method !== "GET" && origin && new URL(origin).host !== (request.headers.get("x-forwarded-host") ?? request.headers.get("host")) && origin !== siteUrl) throw new Problem(403, "This request came from another website.");
    const me = await whoIs(request);
    if (route.role !== null) { if (!me) throw new Problem(401, "Please log in."); if (rank[me.role] < rank[route.role]) throw new Problem(403, route.role === "ADMIN" ? "Only an admin can do this." : "You can look at everything here, but not change it."); }
    let input: unknown;
    if (route.body) {
      if (Number(request.headers.get("content-length") ?? 0) > 300_000) throw new Problem(413, "This is too much.");
      const parsed = route.body.safeParse(await request.json().catch(() => null));
      if (!parsed.success) throw new Problem(422, "Please check the form.", Object.fromEntries(parsed.error.issues.map(({ path: at, message }) => [at.map(String).join("."), message]).reverse()));
      input = parsed.data;
    }
    const result = await route.run({ request, id: route.path.exec(path)![1] ?? "", me: me!, query: url.searchParams, input: input as never });
    return result instanceof Response ? result : result === undefined || result === null ? new Response(null, { status: 204 }) : answer(200, result);
  } catch (error) {
    if (error instanceof Problem) return answer(error.status, { message: error.message, ...(error.fields && { fields: error.fields }) });
    console.error(`${request.method} ${path}`, error);
    return answer(500, { message: "Something went wrong on our side. Please try again." });
  }
}
