# InvoiceFlow

**Check the invoice before you pay it.** InvoiceFlow reads invoices from PDFs, photos and Excel files, shows where every number stands on the paper, and stops what doesn't add up: a wrong total, the same invoice twice, or a bank account that suddenly changed.

<a href="https://invoiceflow-csff.onrender.com"><img src="docs/live.svg" alt="Open the live site" width="330"></a>

*The free server sleeps when nobody uses it, so the first page can need up to a minute to load. After that it is fast. The demo needs no account.*

![The start page: a live invoice with a wrong total](docs/images/start.webp)

No paid service and no language model. Text comes out of the file or from Tesseract on the same server, and the values are found by rules, places and arithmetic. The same invoice always gives the same answer.

## What it does

- **Every value has a place.** Click a field and its spot on the paper lights up. Click the paper and you are in the field.
- **Checks that can explain themselves.** `585.90 + 105.46 is 691.36, but the total is 781.36.` Lines, sums, tax, dates, IBAN check digits, duplicates, unusual amounts.
- **Fraud alarm.** The first approved bank account of a supplier is remembered. Another one has to be confirmed by a person.
- **Order, delivery, invoice.** Write down what you ordered and what arrived. Each invoice is compared with both, line by line: `4 × “Bohrer-Set, 25-teilig” arrived, but 6 are billed: 2 did not come yet.`
- **Show it once.** When a number is read from the wrong place, click the right word. The next invoices of this supplier are read from there, and those that already wait are corrected.
- **Many formats.** PDF with text, scans and photos, `.xlsx`, and electronic invoices (UBL, CII, also inside ZUGFeRD and Factur-X). Albanian, English and German.
- **What comes out.** CSV, Excel, JSON, a PDF report, a SEPA payment file (`pain.001`) and a REST API with keys.
- **Ctrl K** finds invoices, suppliers and pages, and a short guide shows a new person around.
- **Works with others.** In [LoomStock](https://github.com/lindihyseni7-svg/loomstock) each order from a chat ends with a bill that InvoiceFlow reads over its API.
- **Work together.** Admins, reviewers and viewers, invitations, a history of who did what, statistics about how well it reads.

| | |
|---|---|
| ![Review](public/shots/review.webp) | ![A photo](docs/images/photo.webp) |
| ![An invoice beside its order](docs/images/match.webp) | ![An order](docs/images/order.webp) |
| ![Documents](docs/images/documents.webp) | ![Reports](docs/images/reports.webp) |

![On a phone](docs/images/phone.webp)

## How it works

```mermaid
flowchart LR
  file[PDF, photo, Excel, XML] --> queue[(Queue in PostgreSQL)]
  queue --> words{Has it text?}
  words -- yes --> layout[Words with their places]
  words -- no --> ocr[Tesseract] --> layout
  layout --> learned[Places somebody showed] --> rules[Labels, tables, arithmetic]
  rules --> checks[Checks] --> person[A person decides]
  person -- shows a place --> learned
  person --> out[Excel, SEPA, API]
```

1. **Words and places.** Every format becomes the same thing: a list of words with their boxes (`Paper`). XML and Excel give their values directly.
2. **Candidates.** For the total there are often five numbers that could be it. Each one gets points for its label, its place and whether it fits the arithmetic (`net + tax = total`). The points become the certainty that you see.
3. **Lessons.** A click is saved as "beside these words", not as a coordinate, so it works when the table above gets longer.
4. **Checks.** Money is calculated with whole numbers and never with floating point.

### Comparing with the order

[`engine/match.ts`](engine/match.ts) takes three things: the order, the sum of its deliveries, and the lines of the invoice.

- The order is found by the reference on the invoice. A person can choose another one, or say that there was none.
- Lines belong together when their names are the same. Accents, commas and capital letters make no difference, but every letter and digit does, so `M6` is never taken for `M8`. When a supplier uses another name, a person says so once and it is remembered for this supplier.
- Quantities count together with the invoices that were approved before. Ten pieces can't be billed twice on two invoices, also not when two people approve at the same moment: changes in a workspace happen one after the other.
- Prices are compared to a hundredth of a cent, then tax, then the totals. There is no percentage that is "close enough". Only the cents that programs round in different ways are allowed.
- More than ordered, more than arrived, a higher price, another tax or a line that nobody ordered are errors: an approval needs a reason, and it stays in the history. A lower price is only said. Both stop the approval by rule.
- A delivery is never changed. A mistake is corrected with a second one that has a minus and a reason.

The folder [`engine/`](engine) does all of this without a database, a server or a file. That is why the invoice on the start page can run the same code in the browser.

| Folder | What is in it |
|---|---|
| `engine/` | Reading and checking. Pure functions |
| `server/` | Files, OCR, database, accounts, queue, exports, API |
| `components/`, `app/` | The pages |
| `samples/` | Draws made-up invoices for the demo and the tests |
| `e2e/` | Tests in a real browser |

**Built with** TypeScript, Next.js 16, React 19, Tailwind CSS 4, PostgreSQL 16, pdf.js, Tesseract, Vitest and Playwright.

## The database

```mermaid
erDiagram
  workspaces ||--o{ users : has
  workspaces ||--o{ suppliers : knows
  workspaces ||--o{ documents : owns
  users ||--o{ sessions : opens
  users ||--o{ api_keys : makes
  suppliers ||--o{ lessons : "is read with"
  suppliers ||--o{ documents : sends
  suppliers ||--o{ orders : gets
  suppliers ||--o{ product_names : "calls things"
  orders ||--o{ order_lines : contains
  orders ||--o{ receipts : "arrives in"
  receipts ||--o{ receipt_lines : counts
  orders ||--o{ documents : "is billed by"
  files ||--o{ documents : "is the paper of"
  documents ||--o{ lines : contains
  documents ||--o{ checks : "gets"
  documents ||--o{ events : remembers
```

The queue is the `documents` table itself (`FOR UPDATE SKIP LOCKED`), so nothing is lost when the server restarts. The schema is in [`server/migrations`](server/migrations) and is applied at the start.

## Run it

With Docker:

```bash
docker compose up --build
```

Without Docker you need Node 22 and PostgreSQL:

```bash
cp .env.example .env
npm install
npm run dev
```

Then open <http://localhost:5070> and click **Open the demo**. The demo is filled with made-up companies, belongs to you alone and is deleted after a day.

| Variable | |
|---|---|
| `DATABASE_URL` | Needed. PostgreSQL |
| `SITE_URL` | The address of the site, for links in e-mails |
| `SMTP_URL`, `MAIL_FROM` | Optional. Without them an admin passes on the links by hand |

## Tests

```bash
npm run check && npm run lint
npm test          # needs TEST_DATABASE_URL or a local database "invoiceflow_test".
                  # The tests of the orders make a second one beside it, "invoiceflow_test_orders"
npm run build && npm start
npm run e2e       # while the app is running
```

How well it reads, measured by these tests on **made-up** invoices:

| | Right |
|---|---|
| 120 PDFs, six layouts, three languages: 10 values each and all lines | all |
| 8 simulated photos, a little crooked and blurred: 64 values | 59 (92%) |

Real invoices are more different than that. The page **Reports** shows the real number for your own invoices: how many values nobody had to correct.

## The API

Make a key in the settings, then:

```bash
curl -H "Authorization: Bearer if_..." -F file=@invoice.pdf http://localhost:5070/api/documents
curl -H "Authorization: Bearer if_..." "http://localhost:5070/api/documents?status=VALIDATED"
curl -H "Authorization: Bearer if_..." "http://localhost:5070/api/export?format=json"
```

An order and a delivery, for example from another program. `key` is any UUID: the same one twice is still one delivery.

```bash
curl -H "Authorization: Bearer if_..." -H "content-type: application/json" http://localhost:5070/api/orders -d '{
  "supplier": "Example Lighting Ltd", "number": "PO-77", "orderedOn": "2026-06-01", "currency": "EUR",
  "lines": [{ "description": "Desk lamp, black", "quantity": "10", "unitPrice": "24.90", "taxRate": "18" }] }'
curl -H "Authorization: Bearer if_..." -H "content-type: application/json" http://localhost:5070/api/orders/ID/receipts -d '{
  "key": "6f1c0c1e-7a55-4a0e-9a57-1d1f6a3f2b10", "receivedOn": "2026-06-08", "note": "LS 1180", "lines": [{ "position": 0, "quantity": "8" }] }'
```

Every invoice then has an `order` with the comparison, and its differences stand in `checks`.

All routes stand in one table in [`server/api.ts`](server/api.ts), each with the role that is needed.

## Security

- Passwords with scrypt. Of sessions, links and API keys only a hash is stored.
- Every query is limited to the workspace of the person, and the server checks the role on every route.
- The type of an upload is decided by its bytes, not by its name. Size and pages are limited, and files are never sent back as a web page.
- Limits for logins, demos and uploads, a strict Content Security Policy, and requests from other websites are refused.
- Cells in exports that begin like a formula are made harmless.

## Put it online

`render.yaml` describes a free web service on [Render](https://render.com). Create it as a Blueprint and set `DATABASE_URL`, for example from [Neon](https://neon.tech). It is only deployed after the tests are green.

## What it can't do

- Handwriting, folded or very dark photos, and tables without headings are read badly.
- An order can't be changed after it was saved. One that nothing arrived for can be deleted and written again, every other one can be closed.
- Orders are typed in or sent over the API. They are not read from a file.
- There are no units: 1 box and 10 pieces are two different numbers.
- Photos are recognized with the English model. It is faster and was better with numbers, but some special letters get lost.
- The payment file follows the SEPA standard but was not tried with a real bank.
- Files are stored in the database. That is simple and enough for a small office, not for millions of pages.
- On a free server the first visit after a break takes up to a minute, and a photo takes several seconds.

## Photos

All are from Flickr under [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/), cropped, and some with a little less color: [Acid Free Boxes](https://www.flickr.com/photos/pixelm/6878166836) by iamdanw, [Moleskine a quadretti e grafite](https://www.flickr.com/photos/hummyhummy/2659815920) by Gilberto Taccari, [Botany Greenland Bakery & Cafe](https://www.flickr.com/photos/itravelnz/7666840470) by itravelNZ, [SC5832 boxes of parts](https://www.flickr.com/photos/vax-o-matic/2545654709) by Patrick Finnegan, [The old filing cabinets](https://www.flickr.com/photos/mcfarlandmo/3275420128) by mcfarlandmo, [my new desk at night](https://www.flickr.com/photos/burgermac/2887437661) by Burgermac, [Art deco desk](https://www.flickr.com/photos/lovemaegan/4315298222) by Maegan Tintari. The video is a recording of the demo.

MIT License, without the photos. A portfolio project by [Arlind Hyseni](https://arlindhyseni.online), computer science student in Prishtina.
