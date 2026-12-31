"use client";

import { useQuery, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { call, get, Refused } from "./api";
import { Button, Field, Logo } from "./ui";

function Frame({ title, children, foot }: { title: string; children: ReactNode; foot?: ReactNode }) {
  return <main className="grid min-h-dvh grid-rows-[auto_1fr] md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:grid-rows-1">
    <div aria-hidden className="relative hidden overflow-hidden bg-ink md:block"><div className="absolute top-1/2 left-1/2 w-[420px] -translate-x-1/2 -translate-y-1/2 -rotate-3 bg-white p-9 text-[15px] shadow-sheet"><div className="mb-9 flex justify-between"><span className="grid gap-1.5"><i className="block h-3 w-32 bg-ink" /><i className="block h-2 w-24 bg-line" /><i className="block h-2 w-20 bg-line" /></span><b className="text-xl">INVOICE</b></div>{[["Subtotal", "1,240.00"], ["VAT 18%", "223.20"]].map(([name, value]) => <p key={name} className="num flex justify-between border-t border-line py-2.5"><span>{name}</span><span>{value}</span></p>)}<p className="num flex justify-between border-t-2 border-ink py-3 text-xl font-bold"><span>Total</span><span className="marker px-1">1,463.20</span></p></div></div>
    <div className="flex flex-col px-6 py-6"><Link href="/" aria-label="InvoiceFlow, start"><Logo /></Link><div className="m-auto w-full max-w-sm py-10"><h1 className="mb-6 text-3xl font-bold">{title}</h1>{children}{foot && <div className="mt-7 text-soft">{foot}</div>}</div></div>
  </main>;
}
type Item = { name: string; label: string; type?: string; complete: string; hint?: string };
function Form({ items, path, button, extra = {}, onDone }: { items: Item[]; path: string; button: string; extra?: object; onDone?: () => void }) {
  const [error, setError] = useState<Refused>(), [isBusy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); const form = event.currentTarget; setBusy(true); try { await call("POST", path, { ...Object.fromEntries(new FormData(form)), ...extra }); if (onDone) onDone(); else location.assign("/app"); } catch (problem) { const refused = problem as Refused; setError(refused); setBusy(false); const first = items.find(({ name }) => refused.fields[name]); if (first) (form.elements.namedItem(first.name) as HTMLElement).focus(); } };
  return <form className="grid gap-4" noValidate onSubmit={(event) => void submit(event)}>{items.map(({ name, label, type = "text", complete, hint }) => <Field key={name} label={label} error={error?.fields[name]} hint={hint}>{(props) => <input {...props} name={name} type={type} autoComplete={complete} className="field" />}</Field>)}{error && Object.keys(error.fields).length === 0 && <p role="alert" className="rounded-md bg-red-pale px-3 py-2 text-red">{error.message}</p>}<Button type="submit" look="main" busy={isBusy} className="mt-1 min-h-11">{button}</Button></form>;
}
export function DemoButton({ children = "Try the demo", ...rest }: { children?: ReactNode; look?: "main" | "plain" | "dark"; className?: string }) {
  const [isBusy, setBusy] = useState(false), [error, setError] = useState<string>();
  return <span className="inline-grid gap-1"><Button {...rest} busy={isBusy} onClick={() => { setBusy(true); call("POST", "demo").then(() => location.assign("/app")).catch((problem: Error) => { setError(problem.message); setBusy(false); }); }}>{children}</Button>{error && <span role="alert" className="text-sm text-red">{error}</span>}</span>;
}
const Try = () => <p className="flex flex-wrap items-center gap-3 border-t border-line pt-6">Only looking around? <DemoButton>Open the demo</DemoButton></p>, link = "font-semibold text-green underline";
const password: Item = { name: "password", label: "Password", type: "password", complete: "new-password", hint: "At least 10 letters." }, email: Item = { name: "email", label: "E-mail", type: "email", complete: "email" };

const LoginForm = () => { const params = useSearchParams(); return <>{params.has("again") && <p className="mb-4 rounded-md bg-amber-pale px-3 py-2">You were logged out. Please log in again.</p>}<Form path="login" button="Log in" items={[email, { name: "password", label: "Password", type: "password", complete: "current-password" }]} /></>; };
export const Login = () => <Frame title="Log in" foot={<div className="grid gap-5"><p><Link href="/forgot" className={link}>Forgot the password?</Link></p><p>No account? <Link href="/register" className={link}>Create a workspace</Link></p><Try /></div>}><Suspense><LoginForm /></Suspense></Frame>;
export const Register = () => <Frame title="Create a workspace" foot={<div className="grid gap-5"><p>Have an account? <Link href="/login" className={link}>Log in</Link></p><Try /></div>}><Form path="register" button="Create it" items={[{ name: "name", label: "Your name", complete: "name" }, { name: "company", label: "Company", complete: "organization", hint: "As it stands on the invoices that you get." }, email, password]} /></Frame>;
export function Forgot({ canMail }: { canMail: boolean }) {
  const [isSent, setSent] = useState(false);
  return <Frame title="A new password" foot={<Link href="/login" className={link}>Back to the login</Link>}>{!canMail ? <p>This server can’t send e-mails. An admin of your workspace can make a link to a new password for you: Settings, People, the key beside your name.</p> : isSent ? <p role="status">If there is an account with this address, the link is on its way. It works for one hour.</p> : <Form path="forgot" button="Send me a link" items={[email]} onDone={() => setSent(true)} />}</Frame>;
}
const useToken = () => useSearchParams().get("token") ?? "";
const ResetForm = () => <Form path="reset" button="Save and log in" extra={{ token: useToken() }} items={[{ ...password, label: "New password" }]} />;
export const Reset = () => <Frame title="Choose a new password"><Suspense><ResetForm /></Suspense></Frame>;
function VerifyText() { const token = useToken(), [text, setText] = useState("One moment…"), started = useRef(false); useEffect(() => { if (started.current) return; started.current = true; call("POST", "verify", { token }).then(() => setText("Thank you, your address is confirmed."), (error: Error) => setText(error.message)); }, [token]); return <p role="status">{text}</p>; }
export const Verify = () => <Frame title="Your address" foot={<Link href="/app" className={link}>To InvoiceFlow</Link>}><Suspense><VerifyText /></Suspense></Frame>;
function JoinForm() { const token = useToken(), query = useQuery({ queryKey: ["invitation", token], queryFn: () => get<{ email: string; workspace: string }>(`invitation?token=${encodeURIComponent(token)}`), retry: false }); return query.isPending ? <p role="status">One moment…</p> : query.isError ? <p role="alert">{query.error.message}</p> : <><p className="mb-5">You are invited to <b>{query.data.workspace}</b> as {query.data.email}.</p><Form path="join" button="Join" extra={{ token }} items={[{ name: "name", label: "Your name", complete: "name" }, password]} /></>; }
export function Join() { const [client] = useState(() => new QueryClient()); return <QueryClientProvider client={client}><Frame title="Welcome"><Suspense><JoinForm /></Suspense></Frame></QueryClientProvider>; }
