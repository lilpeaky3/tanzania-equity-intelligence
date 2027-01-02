import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";
import snapshot from "../../apps/web/src/data/market-snapshot.json" with { type: "json" };

const LAST = snapshot.asOf;
const SESSIONS = snapshot.dates.length;
const COMPANIES = "Shares for";

test("lists every share, fund, bond and index for a session", async ({ page }) => {
  await page.goto("/market-data");
  await expect(page.getByRole("heading", { name: `Session of ${LAST}` })).toBeVisible();
  await expect(page.getByRole("region", { name: COMPANIES }).locator("tbody tr")).toHaveCount(28);
  for (const [tab, count] of [["Funds", 3], ["Bonds", 30], ["Indices", 5]] as const) {
    await page.getByRole("button", { name: new RegExp(`^${tab}`) }).click();
    await expect(page.getByRole("region", { name: `${tab} for` }).locator("tbody tr")).toHaveCount(count);
  }
  await page.getByRole("button", { name: "Previous session" }).click();
  await expect(page.getByRole("heading", { name: `Session of ${snapshot.dates.at(-2)}` })).toBeVisible();
});

test("the earlier address still works", async ({ page }) => {
  await page.goto("/market-data-sandbox");
  await expect(page).toHaveURL(/\/market-data$/);
});

test("filters the history, pages through it and exports the selection", async ({ page }) => {
  await page.goto("/market-data");
  await page.locator(".tei-market-explorer-controls select").selectOption("CRDB");
  await expect(page.getByText(`${SESSIONS} rows match.`)).toBeVisible();
  const history = page.getByRole("region", { name: "Full price history" });
  await expect(history.locator("tbody tr")).toHaveCount(50);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText(`Showing 51–100 of ${SESSIONS}`)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("tei-market-data.csv");
  expect(readFileSync(await file.path(), "utf8").trim().split("\n")).toHaveLength(SESSIONS + 1);
});

test("uses the latest close in the portfolio without recording a trade", async ({ page }) => {
  await page.goto("/market-data");
  await page.getByLabel("Search company or date").fill("2026-01");
  await page.getByLabel("Share or fund").selectOption("CRDB");
  await page.getByRole("button", { name: "Use this price" }).click();
  await expect(page).toHaveURL(/portfolio-studio/);
  await expect(page.getByLabel("Asset ID").nth(1)).toHaveValue("CRDB");
  await expect(page.getByLabel("Price date")).toHaveValue(LAST);
  await expect(page.getByText("No transactions yet. Record a purchase, sale or dividend to create holdings.")).toBeVisible();
});

test("exports aligned returns in the layout Portfolio risk imports", async ({ page }) => {
  await page.goto("/market-data");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export returns CSV" }).click();
  const lines = readFileSync(await (await download).path(), "utf8").trim().split("\n").map((line) => line.split(",").length);
  expect(lines).toEqual(Array(11).fill(SESSIONS + 1));
});

test("every page works when the prices come from DSE, which has no company figures", async ({ page }) => {
  test.setTimeout(120_000);
  const feed = { ...snapshot, source: "DSE_OFFICIAL", shares: snapshot.shares.map((share) => ({ ...share, company: null })) };
  await page.route("**/market-feed.json", (route) => route.fulfill({ json: feed }));
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`${page.url()}: ${error.message}`));
  for (const path of ["market-data", "investor-tools", "portfolio-analytics", "portfolio-risk", "portfolio-studio", "company-research", "market-intelligence", "recommendations", "user-test"]) {
    await page.goto(`/${path}`, { waitUntil: "networkidle" });
    // The user test names the engine as one possible answer.
    if (path !== "user-test") await expect(page.locator("main").first()).not.toContainText("TEI market engine");
  }
  expect(errors).toEqual([]);
});
