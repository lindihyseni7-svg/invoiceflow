import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

test.beforeEach(async ({ page }) => { page.on("pageerror", (error) => { throw error; }); await page.addInitScript((key) => localStorage.setItem(key, "seen"), "invoiceflow-guide"); });
async function demo(page: Page) { await page.goto("/"); await page.getByRole("button", { name: "Open the demo" }).first().click(); await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible({ timeout: 20_000 }); }
type Row = { id: string; supplier: string | null; kind: string; errors: number; name: string };
const waiting = async (page: Page) => ((await (await page.request.get("/api/documents?status=NEEDS_REVIEW&sort=old&size=50")).json()) as { rows: Row[] }).rows;
const open = async (page: Page, find: (row: Row) => boolean) => { await page.goto(`/app/documents/${(await waiting(page)).find(find)!.id}`); await expect(page.getByRole("tab", { name: "Values" })).toBeVisible(); };
const sound = async (page: Page, name: string) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect.soft(violations.map(({ id, nodes }) => `${name}: ${id} ${nodes[0]?.html}`)).toEqual([]);
  expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name} is wider than the screen`).toBeLessThanOrEqual(0);
};

test("the invoice on the start page is read again with every change", async ({ page }) => {
  await page.goto("/"); const say = page.getByRole("status").first();
  await expect(say).toContainText("Everything adds up");
  await page.getByLabel("Total due").fill("700.00"); await expect(say).toContainText("566.00 + 101.88 is 667.88, but the total is 700.00.");
  await page.getByRole("button", { name: "Put it right" }).click(); await page.getByRole("button", { name: "Swap the bank account" }).click(); await expect(say).toContainText("common fraud");
  await page.getByRole("button", { name: "Bill two lamps more" }).click(); await expect(say).toContainText("6 × 120.00 is 720.00");
  await page.getByRole("button", { name: "Change the tax" }).click(); await expect(say).not.toContainText("Everything adds up");
});

test("find the wrong invoice, correct it and approve it", async ({ page }) => {
  await demo(page); await open(page, ({ supplier, kind }) => supplier!.startsWith("Drita") && kind === "PDF");
  await expect(page.getByText("1 problem", { exact: true })).toBeVisible();
  const net = await page.getByLabel("Net amount", { exact: true }).inputValue(), tax = await page.getByLabel("Tax", { exact: true }).inputValue(), right = (Number(net) + Number(tax)).toFixed(2);
  await page.getByRole("button", { name: "Total on the paper", exact: true }).click(); await expect(page.getByLabel("Total", { exact: true })).toBeFocused();
  await page.getByLabel("Total", { exact: true }).fill("a lot"); await page.keyboard.press("Enter"); await expect(page.getByText("This is not an amount.").or(page.getByText("This can’t be used."))).toBeVisible();
  await page.getByLabel("Total", { exact: true }).fill(right); await page.keyboard.press("Enter");
  await expect(page.getByText("Everything adds up")).toBeVisible();
  const before = page.url(); await page.getByRole("button", { name: /^Approve/ }).click(); await expect(page.getByText("Approved. Here is the next one.")).toBeVisible(); await expect(page).not.toHaveURL(before);
  await page.goto(before); await page.getByRole("tab", { name: "History" }).click(); await expect(page.getByText("You approved it")).toBeVisible();
  await page.getByRole("button", { name: "Open again" }).click(); await expect(page.getByRole("button", { name: /^Approve/ })).toBeVisible();
});

test("show a place once, and three invoices are right", async ({ page }) => {
  await demo(page); await open(page, ({ supplier }) => supplier!.startsWith("Probedruck"));
  await expect(page.getByLabel("Invoice number", { exact: true })).toHaveValue("K-4471");
  await page.getByRole("button", { name: "Show invoice number on the paper" }).click();
  await page.getByRole("region", { name: "The document" }).getByRole("button", { name: /^V\d+-\d\d$/ }).click();
  await expect(page.getByText("2 other invoices were corrected too")).toBeVisible();
  await expect(page.getByLabel("Invoice number", { exact: true })).toHaveValue(/^V\d+-\d\d$/);
  expect((await waiting(page)).filter(({ supplier }) => supplier!.startsWith("Probedruck")).map(({ errors }) => errors)).toEqual([0, 0, 0]);
});

test("a changed account has to be confirmed", async ({ page }) => {
  await demo(page); await open(page, ({ supplier }) => supplier!.startsWith("Northlake"));
  await page.getByRole("button", { name: /^Approve/ }).click(); const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Approve anyway" }).click(); await expect(dialog.getByText("Did you ask the supplier?")).toBeVisible();
  await dialog.getByRole("checkbox").check(); await dialog.getByRole("button", { name: "Approve anyway" }).click(); await expect(dialog.getByText("The others want to know why.")).toBeVisible();
  await dialog.getByLabel("Why is it right anyway?").fill("Called them"); await dialog.getByRole("button", { name: "Approve anyway" }).click(); await expect(page.getByText(/^Approved\./)).toBeVisible();
});

test("an invoice is compared with its order, and goods that arrive change the answer", async ({ page }) => {
  await demo(page); await open(page, ({ supplier }) => supplier!.startsWith("Muster"));
  await expect(page.getByText("2 problems", { exact: true })).toBeVisible(); await page.getByRole("button", { name: "Show it" }).first().click();
  await expect(page.getByRole("article", { name: "Akkuschrauber 18 V" })).toContainText("7.50 more each, 22.50 more for 3"); await expect(page.getByRole("article", { name: "Schrauben M6, verzinkt" })).toContainText("as ordered");
  const invoice = page.url(); await page.getByRole("link", { name: "Open the order" }).click(); await page.getByRole("button", { name: "Goods arrived" }).click();
  const dialog = page.getByRole("dialog"); await expect(dialog.getByLabel(/Bohrer-Set/)).toHaveValue("2"); await dialog.getByLabel(/Bohrer-Set/).fill("x"); await dialog.getByRole("button", { name: "Write it down" }).click(); await expect(dialog.getByText("This is not a quantity.")).toBeVisible();
  await dialog.getByLabel(/Bohrer-Set/).fill("2"); await dialog.getByRole("button", { name: "Write it down" }).click(); await expect(page.getByText("6 of 6")).toBeVisible(); await page.goto(invoice); await expect(page.getByText("1 problem", { exact: true })).toBeVisible();
  // Nothing goes through without a word: the approval asks why.
  await page.getByRole("button", { name: /^Approve/ }).click(); await expect(page.getByRole("dialog")).toContainText("was ordered for 149.00, but 156.50 is billed"); await page.getByRole("dialog").getByRole("button", { name: "Approve anyway" }).click(); await expect(page.getByText("The others want to know why.")).toBeVisible();
});

test("a new order finds its invoice, and another name is learned", async ({ page }) => {
  await demo(page); const row = (await waiting(page)).findLast(({ supplier }) => supplier!.startsWith("Transporti"))!, document = (await (await page.request.get(`/api/documents/${row.id}`)).json()) as { lines: { description: string; quantity: string; unitPrice: string; taxRate: string }[] };
  await page.goto("/app/orders"); await page.getByRole("button", { name: "New order" }).click(); const dialog = page.getByRole("dialog"); await dialog.getByRole("button", { name: "Save order" }).click(); await expect(dialog.getByText("Please fill this in.").first()).toBeVisible();
  await dialog.getByLabel("Supplier").fill("Transporti Lepenci Sh.p.k."); await dialog.getByLabel("Order number").fill("T-900"); await dialog.getByRole("button", { name: "Save order" }).click(); await expect(dialog.getByRole("alert")).toContainText("Line 1: What was ordered?");
  for (const [index, line] of document.lines.entries()) { if (index > 0) await dialog.getByRole("button", { name: "Line", exact: true }).click(); await dialog.getByLabel(`What is ordered on line ${index + 1}`).fill(index === 0 ? "Our own name" : line.description); await dialog.getByLabel(`Quantity of line ${index + 1}`).fill(line.quantity.replace(".", ",")); await dialog.getByLabel(`Price each of line ${index + 1}`).fill(line.unitPrice); await dialog.getByLabel(`Tax % of line ${index + 1}`).fill(line.taxRate); }
  await dialog.getByRole("button", { name: "Save order" }).click(); await expect(page.getByRole("heading", { name: "Order T-900" })).toBeVisible(); await page.getByRole("button", { name: "Goods arrived" }).click(); await dialog.getByRole("button", { name: "Write it down" }).click(); await expect(page.getByText("Written down.")).toBeVisible();
  await page.goto(`/app/documents/${row.id}`); await expect(page.getByText(/names no order|is not the number of an order/).first()).toBeVisible(); await page.getByRole("tab", { name: /^Order/ }).click(); await page.getByLabel("Compare with").selectOption({ label: (await page.getByLabel("Compare with").locator("option", { hasText: "T-900" }).textContent())! });
  await expect(page.getByText("This is not on the order.").first()).toBeVisible(); await page.getByLabel(/Only another name/).first().selectOption("0"); await expect(page.getByText("Everything adds up")).toBeVisible(); await expect(page.getByText("On the invoice it is called").first()).toBeVisible();
});

test("the three papers on the start page", async ({ page }) => {
  await page.goto("/"); const say = page.getByRole("status").nth(1); await expect(say).toContainText("All three say the same");
  await page.getByRole("button", { name: "Two never came" }).click(); await expect(say).toContainText("2 did not come yet"); await page.getByRole("button", { name: "Lamps that arrived: one more" }).click(); await expect(say).toContainText("1 did not come yet");
  await page.getByRole("button", { name: "Add a line" }).click(); await expect(say).toContainText("“Express fee” is billed with 35.00, but it is not on order PO-77.");
  const video = page.locator("video"); await video.scrollIntoViewIfNeeded(); await expect.poll(() => video.evaluate((one: HTMLVideoElement) => !one.paused && one.currentTime > 0), { timeout: 15_000 }).toBe(true); await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" })); await expect.poll(() => video.evaluate((one: HTMLVideoElement) => one.paused)).toBe(true);
});

test("find the way on the start page, and back to it", async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 375, height: 780 } }); await page.goto("/"); await expect(page.getByRole("link", { name: "Back to the top" })).toHaveCount(0);
  await page.getByRole("button", { name: "Open the menu" }).click(); await page.keyboard.press("Escape"); await expect(page.getByRole("button", { name: "Open the menu" })).toBeFocused();
  await page.getByRole("button", { name: "Open the menu" }).click(); await page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Questions" }).click(); await expect(page.getByRole("heading", { name: "Questions" })).toBeInViewport(); await expect(page.locator("#menu")).toBeHidden();
  await page.getByRole("link", { name: "Back to the top" }).click(); await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
  await page.getByRole("link", { name: "Log in" }).first().click(); await page.getByRole("link", { name: /^Back ?to the website/ }).click(); await expect(page.getByRole("heading", { level: 1 })).toContainText("Check the invoice");
  await demo(page); await page.getByRole("link", { name: "Back to the website" }).click(); await page.getByRole("link", { name: "Open InvoiceFlow" }).first().click(); await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible(); await page.close();
});

test("upload on the first page", async ({ page }) => {
  await demo(page); const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Choose files" }).click()]); await chooser.setFiles(join(import.meta.dirname, "../samples/photo.jpg"));
  await expect(page.getByText("1 invoice was uploaded")).toBeVisible(); await page.getByRole("link", { name: "See them" }).click(); await expect(page.getByRole("heading", { name: "Documents" })).toBeVisible(); await expect(page.getByText(/^photo\.jpg/).first()).toBeVisible();
});

test("upload, search, export and pay", async ({ page }) => {
  await demo(page); await page.goto("/app/documents");
  await page.getByLabel("Choose invoices").setInputFiles([{ name: "bad.pdf", mimeType: "application/pdf", buffer: Buffer.from("hello") }, { name: "photo-new.jpg", mimeType: "image/jpeg", buffer: readFileSync(join(import.meta.dirname, "../samples/photo.jpg")) }]);
  await expect(page.getByText("Only PDF, PNG, JPG")).toBeVisible(); await expect(page.getByText("1 invoice was uploaded")).toBeVisible();
  await page.getByRole("searchbox", { name: "Search" }).fill("photo-new"); await expect(page.getByRole("link", { name: /photo-new\.jpg/ })).toContainText("problem", { timeout: 25_000 });
  await page.getByRole("searchbox", { name: "Search" }).fill("nothing like this"); await expect(page.getByText("Nothing fits to this filter")).toBeVisible(); await page.getByRole("button", { name: "Show everything" }).click();
  await page.getByRole("button", { name: "Next" }).click(); await expect(page.getByText(/^26–50 of/)).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByLabel("Export this list").selectOption("xlsx")]); expect(file.suggestedFilename()).toMatch(/^invoices-.*\.xlsx$/);
  await page.goto("/app/reports"); const [payments] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Make the file" }).click()]); expect(payments.suggestedFilename()).toMatch(/^payments-.*\.xml$/);
  await expect(page.getByText("Nothing to pay")).toBeVisible();
});

test("a new workspace, and somebody who may only look", async ({ page, browser }) => {
  const mark = Date.now(); await page.goto("/register"); await page.getByRole("button", { name: "Create it" }).click(); await expect(page.getByText("Please fill this in.").first()).toBeVisible();
  await page.getByLabel("Your name").fill("Ana"); await page.getByLabel("Company").fill("Test Company"); await page.getByLabel("E-mail").fill(`ana${mark}@example.com`); await page.getByLabel("Password").fill("a good password"); await page.getByRole("button", { name: "Create it" }).click();
  await expect(page.getByText("Welcome, Ana")).toBeVisible();
  await page.goto("/app/settings"); await page.getByRole("button", { name: "Invite" }).click(); const dialog = page.getByRole("dialog"); await dialog.getByLabel("E-mail").fill(`ben${mark}@example.com`); await dialog.getByLabel("Role").selectOption("VIEWER"); await dialog.getByRole("button", { name: "Invite" }).click();
  const link = await page.getByRole("dialog", { name: "Invitation" }).getByText(/\/join\?token=/).innerText(), other = await (await browser.newContext()).newPage();
  await other.goto(new URL(link).pathname + new URL(link).search); await other.getByLabel("Your name").fill("Ben"); await other.getByLabel("Password").fill("another password"); await other.getByRole("button", { name: "Join" }).click(); await expect(other.getByText("Welcome, Ben")).toBeVisible();
  await other.goto("/app/documents"); await expect(other.getByText("Every invoice that came in.")).toBeVisible(); await expect(other.getByRole("button", { name: "Choose files" })).toHaveCount(0); expect((await other.request.post("/api/people", { data: { email: "x@example.com", role: "ADMIN" } })).status()).toBe(403);
  await page.goto("/app"); await page.getByRole("button", { name: "Log out" }).click(); await expect(page).toHaveURL("/"); await page.goto("/app"); await expect(page).toHaveURL("/login");
  await page.getByLabel("E-mail").fill(`ana${mark}@example.com`); await page.getByLabel("Password").fill("wrong"); await page.getByRole("button", { name: "Log in" }).click(); await expect(page.getByText("The address or the password is wrong.")).toBeVisible();
});

for (const [name, size] of [["computer", { width: 1360, height: 860 }], ["phone", { width: 375, height: 780 }]] as const) test(`every page is sound on a ${name}`, async ({ page }) => {
  test.setTimeout(90_000); await page.setViewportSize(size); await page.emulateMedia({ reducedMotion: "reduce" });
  for (const path of ["/", "/login", "/register", "/forgot"]) { await page.goto(path); await sound(page, path); }
  await demo(page); await sound(page, "overview");
  for (const path of ["documents", "orders", "suppliers", "reports", "activity", "settings"]) { await page.goto(`/app/${path}`); await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0); await sound(page, path); }
  await page.goto("/app/suppliers"); await page.getByRole("link", { name: "Beispiel Papier GmbH" }).click(); await expect(page.getByRole("heading", { name: "Prices" })).toBeVisible(); await sound(page, "supplier");
  await page.goto("/app/orders"); await page.getByRole("button", { name: "New order" }).click(); await sound(page, "new order"); await page.keyboard.press("Escape"); await page.getByRole("link", { name: /-029$/ }).click(); await expect(page.getByText("What was ordered")).toBeVisible(); await sound(page, "order"); await page.getByRole("button", { name: "Goods arrived" }).click(); await sound(page, "delivery");
  await open(page, ({ supplier }) => supplier!.startsWith("Muster")); await page.getByRole("tab", { name: /^Order/ }).click(); await expect(page.getByText("With the prices of the order")).toBeVisible(); await sound(page, "match");
  await open(page, ({ errors }) => errors > 0); await sound(page, "review");
  if (name === "phone") { await page.getByRole("button", { name: "Paper", exact: true }).click(); await sound(page, "paper"); }
  else for (const tab of ["Lines", "History"]) { await page.getByRole("tab", { name: tab }).click(); await sound(page, tab); }
});

test("search with the keyboard, and the guide", async ({ page }) => {
  await demo(page); const [first] = (await waiting(page)).filter(({ supplier }) => supplier); await page.keyboard.press("Control+k"); const search = page.getByRole("combobox", { name: "Search everything" }); await search.fill(first!.supplier!);
  await expect(page.getByRole("option", { name: first!.supplier! }).first()).toBeVisible(); const { violations } = await new AxeBuilder({ page }).analyze(); expect(violations.map(({ id, nodes }) => `${id} ${nodes[0]?.html}`)).toEqual([]); await page.keyboard.press("Enter"); await expect(page).toHaveURL(/documents\/[0-9a-f-]{36}/);
  await page.keyboard.press("Control+k"); await search.fill("show me"); await page.keyboard.press("Enter"); const guide = page.getByRole("complementary", { name: "Guide" }); for (let step = 0; step < 5; step++) await guide.getByRole("button", { name: "Next" }).click(); await guide.getByRole("button", { name: "Done" }).click(); await expect(guide).toBeHidden();
});
