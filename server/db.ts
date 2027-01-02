import postgres from "postgres";

const url = process.env.DATABASE_URL ?? "postgres://invoiceflow:invoiceflow@localhost:5432/invoiceflow";
/** Dates stay text (2026-01-31), so no time zone can move them to another day. Amounts are text too and never a float. */
const connect = () => postgres(url, { max: 8, idle_timeout: 240, connect_timeout: 15, onnotice: () => undefined, types: { date: { to: 1082, from: [1082], serialize: (value: string) => value, parse: (value: string) => value } } });
declare global { var invoiceflowSql: ReturnType<typeof connect> | undefined }
/** The development server loads this file again and again, but needs only one pool. */
export const sql = (globalThis.invoiceflowSql ??= connect());
export type Sql = typeof sql;
export type Tx = postgres.TransactionSql<{ date: string }>;
export const json = (value: unknown) => sql.json(value as postgres.JSONValue);
/**
 * One change after the other in a workspace. An approval looks at the other invoices of the order, and a delivery changes what they may say,
 * so two of them at the same time could both take the last ten pieces. It has to come before every other lock.
 */
export const alone = (tx: Tx, workspaceId: string) => tx`select 1 from workspaces where id = ${workspaceId} for no key update`;
