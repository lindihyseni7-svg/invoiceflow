"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import Link from "next/link";
import { useDeferredValue, useState } from "react";
import type { activity } from "@/server/lists";
import { get } from "./api";
import { date } from "./format";
import { Head } from "./shell";
import { Bones, Button, Empty, Panel, Trouble } from "./ui";

const kinds = { UPLOAD: "Uploads", READ: "Reading", EDIT: "Changes", TEACH: "Teaching", DECIDE: "Decisions", SUPPLIER: "Suppliers", ORDER: "Orders", PAY: "Payments", EXPORT: "Exports", SETTINGS: "Settings", PEOPLE: "People", DELETE: "Deleted", ACCOUNT: "Account" };
type Data = Awaited<ReturnType<typeof activity>>;
export function Activity() {
  const [kind, setKind] = useState(""), [text, setText] = useState(""), q = useDeferredValue(text);
  const query = useInfiniteQuery({ queryKey: ["activity", kind, q], queryFn: ({ pageParam }) => get<Data>(`activity?${new URLSearchParams({ kind, q, before: pageParam })}`), initialPageParam: "", getNextPageParam: (last) => (last.more ? last.rows.at(-1)!.id : undefined), placeholderData: (old) => old });
  const rows = query.data?.pages.flatMap((page) => page.rows) ?? [], days = Map.groupBy(rows, ({ at }) => new Date(at).toLocaleDateString("en-CA"));
  return <div className="wrap max-w-4xl! pb-12"><Head title="Activity" text="Who did what, and when. Nothing can be removed here."><div className="relative"><Search size={17} aria-hidden className="absolute top-3 left-3 text-soft" /><input type="search" aria-label="Search" placeholder="Person, supplier or number" value={text} onChange={(event) => setText(event.target.value)} className="field w-64 pl-9.5" /></div><select aria-label="Kind" value={kind} onChange={(event) => setKind(event.target.value)} className="field w-auto"><option value="">Everything</option>{Object.entries(kinds).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></Head>
    <Panel>{query.isPending ? <Bones rows={9} /> : query.isError ? <Trouble error={query.error} retry={() => void query.refetch()} /> : rows.length === 0 ? <Empty title="Nothing found" /> : <>{[...days].map(([day, list]) => <section key={day} aria-label={date(day)}><h2 className="border-b border-line bg-ground px-5 py-2 text-sm font-bold">{date(day)}</h2><ol className="divide-y divide-line">{list.map((event) => <li key={event.id} className="grid grid-cols-[52px_minmax(0,1fr)] gap-3 px-5 py-3"><time dateTime={String(event.at)} className="num text-sm leading-6 text-soft">{new Date(event.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</time><p><b className="font-semibold">{event.actor}</b> {event.message}{event.documentId && <Link href={`/app/documents/${event.documentId}`} className="block truncate text-sm text-green hover:underline">{event.document}</Link>}</p></li>)}</ol></section>)}{query.hasNextPage && <div className="border-t border-line p-4 text-center"><Button busy={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>Show older</Button></div>}</>}</Panel>
  </div>;
}
