import { ArrowDown, CircleX, FileCode2, FileSpreadsheet, FileText, ImageIcon } from "lucide-react";
import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { DemoButton } from "@/components/account";
import { Clip } from "@/components/clip";
import { LiveInvoice } from "@/components/live-invoice";
import { LiveMatch } from "@/components/live-match";
import { Papers } from "@/components/papers";
import { Sections, ToTop } from "@/components/sections";
import { ButtonLink, Logo } from "@/components/ui";
import { makeIban } from "@/engine/bank";
import { check, type Known, type Values } from "@/engine/checks";
import { match } from "@/engine/match";
import type { Line } from "@/engine/types";
import { whoIs } from "@/server/auth";
import overview from "@/public/shots/overview.webp";
import review from "@/public/shots/review.webp";
import teach from "@/public/shots/teach.webp";
import phone from "@/public/shots/phone.webp";
import cabinets from "@/public/photos/cabinets.webp";
import desk from "@/public/photos/evening.webp";
import pallet from "@/public/photos/pallet.webp";
import pencil from "@/public/photos/pencil.webp";
import shop from "@/public/photos/shop.webp";
import shelves from "@/public/photos/shelves.webp";

export const dynamic = "force-dynamic";

const line = (quantity: string, unitPrice: string, amount: string): Line => ({ description: "", quantity, unitPrice, taxRate: "18", amount, box: null });
/** The sentences on this page are not written by hand. The checks of the app write them. */
function answers() {
  const old = makeIban("DE", "370400440532013000"), next = makeIban("LT", "3250012345678901"), known: Known = { today: "2026-06-10", sure: {}, others: [], supplier: null };
  const good: Values = { supplierName: "Example GmbH", number: "RE-118", issued: "2026-06-01", due: "2026-07-01", currency: "EUR", net: "1240.00", tax: "223.20", gross: "1463.20", iban: old }, lines = [line("8", "155.00", "1240.00")];
  const say = (values: Values, more: Partial<Known> = {}, some = lines) => check({ ...good, ...values }, some, { ...known, ...more })[0]!.message;
  return [
    ["A total that is wrong", "One typing mistake, and you pay 90 euro too much.", say({ gross: "1553.20" })],
    ["The same invoice twice", "It came by e-mail, then once more on paper.", say({}, { others: [{ id: "", name: "scan_0047.pdf", number: "RE 118", issued: "2026-06-01", gross: "1463.20", isSameFile: false }] })],
    ["Another bank account", "Somebody read your mail and sends you the right invoice with their own account.", say({ iban: next }, { supplier: { iban: old, taxId: null, currency: "EUR", grossAmounts: [] } })],
    ["Tax that doesn’t fit", "The sum looks right, but the tax office will not agree.", say({ tax: "235.60", gross: "1475.60" })],
    ["A line that was multiplied wrong", "Nobody checks 14 lines by hand on a Friday.", say({}, {}, [line("8", "145.00", "1240.00")])],
    ["Goods that never came", "Ten were ordered, eight are on the shelf, and the invoice says ten.", match({ number: "PO-77", supplier: "Example GmbH", isSameSupplier: true, isOpen: true, currency: "EUR", lines: [{ description: "Desk lamp", quantity: "10", unitPrice: "24.90", taxRate: "18", received: "8" }] }, [{ description: "Desk lamp", quantity: "10", unitPrice: "24.90", taxRate: "18", amount: "249.00" }]).checks[0]!.message],
  ] as const;
}
const Shot = ({ src, alt, className }: { src: StaticImageData; alt: string; className?: string }) => <Image src={src} alt={alt} unoptimized placeholder="empty" className={`h-auto w-full border border-line shadow-sheet ${className ?? ""}`} />;
const Photo = ({ src, alt, className }: { src: StaticImageData; alt: string; className?: string }) => <Image src={src} alt={alt} unoptimized placeholder="empty" className={`object-cover ${className ?? ""}`} />;
const Title = ({ children, id }: { children: ReactNode; id?: string }) => <h2 id={id} className="max-w-3xl text-3xl leading-[1.12] font-bold md:text-[44px]">{children}</h2>;
const sections = [["how", "How it works"], ["stops", "What it stops"], ["orders", "Orders"], ["learns", "How it learns"], ["files", "Files"], ["questions", "Questions"]] as const;
const photos = [["Acid Free Boxes", "iamdanw", "pixelm/6878166836"], ["Moleskine a quadretti e grafite", "Gilberto Taccari", "hummyhummy/2659815920"], ["Botany Greenland Bakery & Cafe", "itravelNZ", "itravelnz/7666840470"], ["SC5832 boxes of parts", "Patrick Finnegan", "vax-o-matic/2545654709"], ["The old filing cabinets", "mcfarlandmo", "mcfarlandmo/3275420128"], ["my new desk at night", "Burgermac", "burgermac/2887437661"], ["Art deco desk", "Maegan Tintari", "lovemaegan/4315298222"]] as const;
const questions: [string, string][] = [
  ["Does it use artificial intelligence?", "No language model, and no paid service. Text is taken from the file or recognized by Tesseract on this server. Values are found by rules about labels, places and arithmetic. That is why the same invoice always gives the same answer, and every answer can say why."],
  ["What happens when it reads something wrong?", "You see it before anything is approved: unsure values are marked, and wrong numbers rarely add up. You can type the right value or click it on the paper. After a click, InvoiceFlow remembers that place for this supplier."],
  ["Can it pay by itself?", "No. It writes a file with the payments that you chose, and you give that file to your bank. Banks differ in small things, so try the first one with a small amount."],
  ["Which invoices are hard for it?", "Handwriting, very dark or folded photos, and tables without any headings. Invoices in Albanian, English and German are understood; in other languages the amounts and the IBAN are often found, the rest less often."],
  ["Who can see my invoices?", "Only the people in your workspace. Files are stored in the database of this server and are not sent to anybody else. The code is open, so you can also run it on your own server."],
  ["Is this a finished product?", "It is a portfolio project of a student. It works and is tested, but there is no company, no support team and no guarantee behind it."],
];

export default async function Start() {
  const me = await whoIs(), day = new Date().toISOString().slice(0, 10), cases = answers();
  const enter = () => (me ? <ButtonLink href="/app" look="main" className="min-h-12 px-4 text-base sm:px-6">Open InvoiceFlow</ButtonLink> : <DemoButton look="main" className="min-h-12 px-4 text-base sm:px-6">Open the demo</DemoButton>);
  return <>
    <a href="#main" className="sr-only z-50 bg-ink px-4 py-2 text-white focus:not-sr-only focus:fixed">Skip to the content</a>
    <header className="sticky top-0 z-30 border-b border-line bg-paper"><div className="wrap flex h-16 items-center gap-7"><Link href="/" aria-label="InvoiceFlow"><Logo /></Link><Sections list={[...sections]} /><div className="ml-auto flex items-center gap-2">{me ? <ButtonLink href="/app" look="main">Open</ButtonLink> : <><ButtonLink href="/login" look="quiet">Log in</ButtonLink><ButtonLink href="/register" look="dark" className="max-sm:hidden">Create a workspace</ButtonLink></>}</div></div></header>
    <span id="top" className="absolute top-0" />
    <main id="main">
      <section className="relative isolate overflow-clip border-b border-line bg-[#e4eae8]"><Papers className="absolute inset-x-0 top-0 -z-10 h-[660px] [mask-image:linear-gradient(#000_86%,transparent)] max-md:h-[750px] max-md:[mask-image:linear-gradient(transparent_50%,#000_60%,#000_90%,transparent)]" /><div aria-hidden className="absolute top-0 left-0 -z-10 h-[660px] w-3/5 bg-linear-to-r from-[#e4eae8] from-65% to-transparent max-md:hidden" /><div className="wrap pt-12 pb-16 md:pb-24">
        <div className="flex min-h-[690px] max-w-[660px] flex-col gap-6 md:min-h-[560px] md:justify-center"><h1 className="text-[42px] leading-[1.02] font-bold tracking-[-.035em] md:text-7xl">Check the invoice <span className="marker">before you pay it</span></h1><p className="max-w-lg text-lg text-[#33435f]">InvoiceFlow reads PDFs, photos and Excel files, shows where every number stands on the paper, and stops what doesn’t add up.</p><div className="flex flex-wrap items-center gap-4">{enter()}<ButtonLink href="#how" className="min-h-12 px-4 text-base sm:px-6">See how it works</ButtonLink></div><p className="-mt-2 text-sm text-[#44536d]">No account needed.</p></div>
        <p className="mb-3 flex items-center gap-2 font-semibold"><ArrowDown size={18} aria-hidden />Try it here: change a number with a dashed line.</p>
        <LiveInvoice day={day} />
      </div></section>

      <section aria-labelledby="how" className="py-20 md:py-28"><div className="wrap"><Title id="how">From the paper to the payment in four steps</Title><ol className="mt-12 grid gap-8 md:grid-cols-4">{[["Upload", "Drop thirty files at once, take a photo with the phone, or let a scanner send them by itself."], ["Compare", "Click a value, and its place on the paper lights up. Click the paper, and you are in the field."], ["Decide", "Approve, correct or reject. With a problem, you have to say why it is right anyway."], ["Pay", "One file for the bank, one for the accountant. Everything that was done stands in the history."]].map(([name, text], index) => <li key={name} className="border-t-2 border-ink pt-4"><h3 className="text-lg font-bold"><span className="num mr-2 text-green">{index + 1}</span>{name}</h3><p className="mt-1.5 text-soft">{text}</p></li>)}</ol><div className="mt-12 grid items-start gap-6 lg:grid-cols-[minmax(0,3.1fr)_minmax(0,1fr)]"><Shot src={review} alt="An invoice with a wrong total: the paper on the left, the values and the problem on the right" /><Shot src={phone} alt="The same on a phone" className="max-lg:mx-auto max-lg:max-w-72" /></div>
        </div></section>

      <section aria-labelledby="stops" className="bg-paper py-20 md:py-28"><div className="wrap"><Title id="stops">Six ways to lose money, and what InvoiceFlow says about them</Title>
        <ul className="mt-12 border-t border-ink">{cases.map(([title, story, answer]) => <li key={title} className="grid gap-x-12 gap-y-3 border-b border-line py-7 md:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]"><div><h3 className="text-xl font-bold">{title}</h3><p className="mt-1 text-soft">{story}</p></div><p className="num flex gap-3 self-center text-red"><CircleX size={20} className="mt-0.5 shrink-0" aria-hidden />{answer}</p></li>)}</ul>
        <p className="mt-6 text-sm text-soft">The company and the numbers are made up. The sentences come from the same checks that run in the app.</p>
      </div></section>

      <section aria-labelledby="orders" className="border-t border-line py-20 md:py-28"><div className="wrap"><div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center"><div><Title id="orders">Three papers have to say the same</Title><p className="mt-6 max-w-lg text-lg text-[#33435f]">What you ordered, what arrived, and what you are asked to pay. InvoiceFlow puts them side by side, line by line, and names every difference down to the cent.</p></div><Photo src={shelves} alt="Boxes on long shelves, each one with a label" className="aspect-[2/1] w-full" /></div>
        <LiveMatch />
        <div className="mt-20 grid items-center gap-x-12 gap-y-8 md:mt-28 lg:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)]"><Clip name="order-match" poster="/videos/order-match.webp" width={1280} height={720} label="Recording of the demo, without sound: an invoice differs from its order in two places. The missing goods are written down, one problem is gone, and the invoice is rejected because of its price." />
          <div><h3 className="text-2xl font-bold md:text-3xl">From two problems to a clear answer</h3><ol className="mt-5 grid gap-3 text-[#33435f]">{["The invoice names its order, so it is found without a search.", "Two drill sets were billed but never written down. Somebody counts them.", "The invoice is compared again at that moment. One problem is left: the price.", "It is rejected with a reason, and everybody can read it later."].map((text, index) => <li key={text} className="grid grid-cols-[22px_minmax(0,1fr)] gap-2"><b className="num text-green">{index + 1}</b>{text}</li>)}</ol><p className="mt-5 text-sm text-[#44536d]">Recorded in the demo with made-up companies, and a little faster than in real life.</p></div></div>
      </div></section>

      <section aria-labelledby="learns" className="overflow-clip border-t border-line bg-paper py-20 md:py-28"><div className="wrap grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)] lg:items-center"><div><Title id="learns">Show it once, and it knows the supplier</Title><p className="mt-6 text-lg text-soft">Some invoices hide their number where no rule looks. Then you point at it, as you would with a pencil.</p>
        <ol className="mt-8 border-t border-ink">{[["Click the right word on the paper.", "The value is filled in for you."], ["The place is remembered.", "By the words around it, so a longer table does not matter."], ["The next invoice is right by itself.", "Those of this supplier that already wait are corrected too."]].map(([name, text], index) => <li key={name} className="grid grid-cols-[22px_minmax(0,1fr)] gap-3 border-b border-line py-4"><b className="num text-green">{index + 1}</b><span><b className="block">{name}</b><span className="text-soft">{text}</span></span></li>)}</ol></div>
        <div className="grid grid-cols-12 grid-rows-[auto_auto]"><Photo src={pencil} alt="A pencil beside a notebook with squared paper" className="col-span-9 col-start-4 row-start-1 row-end-2 aspect-[16/9] w-full object-bottom" /><div className="relative col-span-12 -mt-[22%] lg:col-span-11"><Shot src={teach} alt="Somebody shows the invoice number on the paper of a made-up supplier" /></div></div></div></section>

      <section id="files" className="border-y border-line bg-paper py-20 md:py-28"><div className="wrap grid gap-14 lg:grid-cols-2"><div><Title>What goes in</Title><ul className="mt-8 border-t border-ink">{([[FileText, "PDF", "With text, or a scan of paper"], [ImageIcon, "Photos", "PNG and JPG, also a little crooked"], [FileSpreadsheet, "Excel", "The first sheet of an .xlsx file"], [FileCode2, "Electronic invoices", "UBL and CII, also inside of a ZUGFeRD or Factur-X PDF"]] as const).map(([Icon, name, text]) => <li key={name} className="flex items-center gap-4 border-b border-line py-4"><Icon size={24} strokeWidth={1.6} className="shrink-0" aria-hidden /><b className="w-28 shrink-0 sm:w-44">{name}</b><span className="text-soft">{text}</span></li>)}</ul><p className="mt-5"><a href="/api/samples" download className="font-semibold text-green underline">Download made-up invoices to try it</a></p></div>
        <div><Title>What comes out</Title><ul className="mt-8 border-t border-ink">{[["Excel, CSV, JSON", "Invoices with all their lines"], ["PDF report", "One list with the sums of every currency"], ["Payment file", "SEPA (pain.001) for online banking"], ["REST API", "Invoices, orders and deliveries, with a key"]].map(([name, text]) => <li key={name} className="flex items-center gap-4 border-b border-line py-4"><b className="w-28 shrink-0 sm:w-44">{name}</b><span className="text-soft">{text}</span></li>)}</ul></div></div></section>

      <section className="py-20 md:py-28"><div className="wrap"><Title>Made for offices where one person does everything</Title><div className="mt-12 grid gap-x-8 gap-y-12 md:grid-cols-3">{([[shop, "Cakes behind the glass of a bakery", "Shops with many suppliers", "Forty invoices a month, and each one looks different. You see which supplier became more expensive, and since when."], [pallet, "Large boxes on wooden pallets", "Companies that buy abroad", "A German Rechnung, an Albanian faturë and an English invoice end up in one list. 1.234,50 and 1,234.50 are read as the same number."], [cabinets, "A corridor of filing cabinets, with handwritten labels such as Finance Budget", "Accountants", "Every client gets a workspace. The client uploads, you check, and nobody types a number twice."]] as const).map(([src, alt, name, text]) => <div key={name}><Photo src={src} alt={alt} className="aspect-[3/2] w-full" /><h3 className="mt-5 text-xl font-bold">{name}</h3><p className="mt-1.5 text-soft">{text}</p></div>)}</div></div></section>

      <section className="border-t border-line bg-paper py-20 md:py-28"><div className="wrap"><Title>Know every month where the money went</Title><div className="mt-12"><Shot src={overview} alt="The overview of the demo: open invoices, problems and next payments" /></div></div></section>

      <section aria-labelledby="questions" className="py-20 md:py-28"><div className="wrap grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]"><div><Title id="questions">Questions</Title><p className="mt-5 text-soft">Is yours not here? <a href="https://github.com/lindihyseni7-svg/invoiceflow/issues" className="font-semibold text-green underline">Ask it on GitHub</a>.</p></div><div className="border-t border-ink">{questions.map(([question, answer], index) => <details key={question} name="questions" open={index === 0} className="group border-b border-line"><summary className="flex list-none items-center justify-between gap-4 py-5 text-lg font-bold [&::-webkit-details-marker]:hidden">{question}<span aria-hidden className="text-2xl font-normal text-green group-open:rotate-45">+</span></summary><p className="max-w-2xl pb-6 text-soft">{answer}</p></details>)}</div></div></section>

      <section className="border-t border-line bg-paper py-20 md:py-28"><div className="wrap grid items-center gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"><Photo src={desk} alt="A desk in the evening with a lamp, a screen, and a cat that sits between them" className="aspect-[3/2] w-full" /><div><Title>There is a wrong invoice in the demo. Find it.</Title><p className="mt-6 max-w-md text-lg text-soft">It takes two minutes. Nothing you do there can break anything, and it is deleted after a day.</p><div className="mt-8 flex flex-wrap gap-3">{enter()}{!me && <ButtonLink href="/register" className="min-h-12 px-6 text-base">Create a workspace</ButtonLink>}</div></div></div></section>
    </main>
    <footer className="border-t border-line py-14"><div className="wrap grid gap-10 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]"><div><Logo /><p className="mt-4 max-w-sm text-soft">Built by Arlind Hyseni, a computer science student in Prishtina. All companies and invoices on this page are made up.</p></div>
      <nav aria-label="On this page"><h2 className="font-bold">On this page</h2><ul className="mt-2">{sections.map(([id, name]) => <li key={id}><a href={`#${id}`} className="inline-block py-1 text-soft hover:text-ink hover:underline">{name}</a></li>)}</ul></nav>
      <nav aria-label="More"><h2 className="font-bold">More</h2><ul className="mt-2">{[["https://github.com/lindihyseni7-svg/invoiceflow", "Code on GitHub"], ["https://arlindhyseni.online", "Portfolio"], ...(me ? [["/app", "Open InvoiceFlow"]] : [["/login", "Log in"], ["/register", "Create a workspace"]])].map(([href, name]) => <li key={name}><a href={href} className="inline-block py-1 text-soft hover:text-ink hover:underline">{name}</a></li>)}</ul></nav></div>
      <details className="wrap mt-10 border-t border-line pt-5 text-sm text-soft"><summary className="w-fit font-semibold hover:text-ink">Who took the photos</summary><p className="mt-2">All from Flickr under <a href="https://creativecommons.org/licenses/by/2.0/" className="underline hover:text-ink">CC BY 2.0</a>, cropped: {photos.map(([name, person, path], index) => <span key={path}>{index > 0 && ", "}<a href={`https://www.flickr.com/photos/${path}`} className="underline hover:text-ink">{name}</a> by {person}</span>)}.</p></details></footer>
    <ToTop />
  </>;
}
