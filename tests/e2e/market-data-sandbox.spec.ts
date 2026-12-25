import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { SANDBOX_LAST_DATE } from "../../apps/web/src/features/market-data-sandbox/synthetic-market-data";

test("DSE sandbox presents clearly labelled synthetic market observations", async ({ page }) => {
  await page.goto("/market-data-sandbox");
  await expect(page.getByRole("heading", { name: "DSE Data Sandbox" })).toBeVisible();
  await expect(page.getByText("Simulated market prices · Not official DSE quotes")).toBeVisible();
  await expect(page.getByText("10,000", { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Synthetic closing price chart for NMB-SIM" })).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("link", { name: "DSE Data Sandbox" })).toHaveAttribute("aria-current", "page");
});

test("DSE sandbox filters, paginates and exports only the visible filter selection", async ({ page }) => {
  await page.goto("/market-data-sandbox");
  await page.getByLabel("Test instrument").selectOption("CRDB-SIM");
  await expect(page.getByText("250 rows match the current filters.")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(50);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Showing 51–100 of 250 observations")).toBeVisible();
  await page.getByLabel("Search instrument or date").fill("2026-01");
  await expect(page.getByText(/rows match the current filters/)).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export filtered CSV" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("tei-synthetic-demo-market-data.csv");
});


test("sandbox applies a selected synthetic close to the local portfolio without creating a trade", async ({ page }) => {
  await page.goto("/market-data-sandbox");
  await page.getByLabel("Chart instrument").selectOption("CRDB-SIM");
  await page.getByRole("button", { name: "Apply sample price to portfolio" }).click();
  await expect(page).toHaveURL(/portfolio-studio/);
  await expect(page.getByRole("status")).toContainText("Applied CRDB-SIM synthetic sample close");
  await expect(page.getByLabel("Asset ID").nth(1)).toHaveValue("CRDB-SIM");
  // The latest observation is a real trading day, never a weekend.
  await expect(page.getByLabel("Price date")).toHaveValue(SANDBOX_LAST_DATE);
  await expect(page.getByText("No transactions yet. Record a purchase, sale or dividend to create holdings.")).toBeVisible();
});

test("applied price is the instrument's latest close even while the table is filtered", async ({ page }) => {
  await page.goto("/market-data-sandbox");
  await page.getByLabel("Search instrument or date").fill("2026-01");
  await page.getByRole("button", { name: "Apply sample price to portfolio" }).click();
  await expect(page.getByLabel("Price date")).toHaveValue(SANDBOX_LAST_DATE);
});

test("chart is independent of the table filter and offers day and month views", async ({ page }) => {
  await page.goto("/market-data-sandbox");
  await page.getByLabel("Test instrument").selectOption("ALL");
  await expect(page.getByRole("img", { name: "Synthetic closing price chart for NMB-SIM" })).toBeVisible();
  await expect(page.getByText(/250 daily observations/)).toBeVisible();
  await page.getByRole("button", { name: "Monthly" }).click();
  await expect(page.getByText(/12 monthly observations/)).toBeVisible();
  await page.getByRole("button", { name: "Daily" }).click();
  await page.getByRole("button", { name: "3M" }).click();
  await expect(page.getByText(/daily observations/)).toBeVisible();
  await expect(page.getByText(/250 daily observations/)).toHaveCount(0);
});

test("sandbox exports aligned returns in the Portfolio risk import format", async ({ page }) => {
  await page.goto("/market-data-sandbox");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export returns CSV" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("tei-synthetic-demo-returns-10-assets.csv");
  const lines = readFileSync(await download.path(), "utf8").trim().split("\n");
  expect(lines).toHaveLength(11);
  expect(lines[0].startsWith("asset_id,weight,return_1,")).toBe(true);
  expect(lines[0].split(",")).toHaveLength(251);
  expect(new Set(lines.slice(1).map(line => line.split(",").length))).toEqual(new Set([251]));
});
