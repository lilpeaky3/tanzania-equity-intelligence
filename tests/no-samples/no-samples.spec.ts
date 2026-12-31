import { expect, test } from "@playwright/test";
import { SAMPLE_PAGES } from "../../apps/web/src/config/sample-data";

const SAMPLE_WORDS = /TEI_SYNTHETIC|[A-Z]-SIM\b|synthetic|sandbox|simulation/i;
const shots = process.env.SHOTS;

test("every page left in the menu works and shows no sample data", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`${page.url()}: ${error.message}`));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tanzania Equity Intelligence");
  const links = await page.locator('main a[href^="/"]').evaluateAll((all) => [...new Set(all.map((a) => a.getAttribute("href")!))]);
  expect(links.length).toBeGreaterThan(18);

  const problems: string[] = [];
  for (const href of ["/", ...links]) {
    const response = await page.goto(href);
    await page.waitForLoadState("networkidle");
    if (!response || response.status() >= 400) problems.push(`${href}: status ${response?.status()}`);
    // This page explains, by name, which pages have left.
    const text = href === "/data-sources" ? "" : await page.locator("body").innerText();
    const found = text.match(new RegExp(`.{0,60}(?:${SAMPLE_WORDS.source}).{0,40}`, "i"));
    if (found) problems.push(`${href}: “${found[0]}”`);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (wide > 1) problems.push(`${href}: ${wide}px too wide for a phone`);
    if (shots) await page.screenshot({ path: `${shots}/${href.replace(/\W+/g, "_") || "home"}.png` });
  }
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});

test("links to pages that have left lead to the explanation", async ({ page }) => {
  for (const path of SAMPLE_PAGES) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/data-sources$/);
  }
  await expect(page.getByRole("heading", { name: "Sample data is off" })).toBeVisible();
  await page.goto("/dashboard-v65-5.html");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tanzania Equity Intelligence");
});

test("a portfolio keeps its own records and only hides the sample ones", async ({ page }) => {
  const record = (id: string, assetId: string) => ({ id, portfolio: "Main portfolio", date: "2026-12-01", kind: "BUY", assetId, quantity: 10, price: 100, fees: 0, note: "" });
  await page.goto("/portfolio-studio", { waitUntil: "networkidle" });
  await page.evaluate((rows) => localStorage.setItem("tei.portfolio-studio.v1", JSON.stringify({ transactions: rows, prices: [] })), [record("a", "OWNED"), record("b", "NMB-SIM")]);
  await page.reload();
  await expect(page.getByText("OWNED").first()).toBeVisible();
  await expect(page.getByText("NMB-SIM")).toHaveCount(0);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("tei.portfolio-studio.v1")!).transactions.map((row: { assetId: string }) => row.assetId));
  expect(saved.sort()).toEqual(["NMB-SIM", "OWNED"]);
});

test("a DSE file is checked in the browser", async ({ page }) => {
  await page.goto("/data-sources");
  const header = "instrument_code,trade_date,open_price,high_price,low_price,close_price,volume,turnover,deal_count,currency_code,source_record_reference";
  const file = (rows: string[]) => ({ name: "prices.csv", mimeType: "text/csv", buffer: Buffer.from([header, ...rows].join("\n")) });
  await page.locator('input[type="file"]').setInputFiles(file(["AAA,2027-01-04,100,105,99,104,2000,206000,12,TZS,r1"]));
  await expect(page.getByText("1 row of 1 in prices.csv can be imported.")).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles(file(["AAA,2027-01-04,100,90,99,104,2000,206000,12,TZS,r1"]));
  await expect(page.getByText("Row 2: high_price is below another price of the day.")).toBeVisible();
});
