import { json, sql, type Tx } from "./db";

type Event = { workspaceId: string; documentId?: string | null; userId?: string | null; actor: string; kind: "ACCOUNT" | "PEOPLE" | "UPLOAD" | "READ" | "EDIT" | "TEACH" | "DECIDE" | "SUPPLIER" | "ORDER" | "PAY" | "EXPORT" | "SETTINGS" | "DELETE"; message: string; detail?: unknown };
/** Writes into the history in the same transaction as the change, so neither can exist without the other. */
export const log = (tx: Tx | typeof sql, event: Event) => tx`insert into events (workspace_id, document_id, user_id, actor, kind, message, detail) values (${event.workspaceId}, ${event.documentId ?? null}, ${event.userId ?? null}, ${event.actor}, ${event.kind}, ${event.message}, ${event.detail === undefined ? null : json(event.detail)})`;
