import { expect, test } from "@playwright/test";

test("DSE sandbox presents clearly labelled synthetic market observations", async ({ page }) => {
  await page.goto("/market-data-sandbox");
  await expect(page.getByRole("heading", { name: "DSE Data Sandbox" })).toBeVisible();
  await expect(page.getByText("Not official DSE data · Not live prices")).toBeVisible();
  await expect(page.getByText("10,000", { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Synthetic closing price chart for SYNTH01" })).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("link", { name: "DSE Data Sandbox" })).toHaveAttribute("aria-current", "page");
});

test("DSE sandbox filters, paginates and exports only the visible filter selection", async ({ page }) => {
  await page.goto("/market-data-sandbox");
  await page.getByLabel("Test instrument").selectOption("SYNTH02");
  await expect(page.getByText("250 rows match the current filters.")).toBeVisible();
  await expect(page.locator("tbody tr")).toHaveCount(50);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText("Showing 51–100 of 250 observations")).toBeVisible();
  await page.getByLabel("Search instrument or date").fill("2025-01");
  await expect(page.getByText(/rows match the current filters/)).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export filtered CSV" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("tei-synthetic-demo-market-data.csv");
});


test("sandbox applies a selected synthetic close to the local portfolio without creating a trade", async ({ page }) => {
  await page.goto("/market-data-sandbox");
  await page.getByLabel("Test instrument").selectOption("SYNTH02");
  await page.getByRole("button", { name: "Apply sample price to portfolio" }).click();
  await expect(page).toHaveURL(/\/portfolio-studio\?source=synthetic/);
  await expect(page.getByRole("status")).toContainText("Applied SYNTH02 synthetic sample close");
  await expect(page.getByLabel("Asset ID").nth(1)).toHaveValue("SYNTH02");
  await expect(page.getByLabel("Price date")).toHaveValue("2025-09-07");
  await expect(page.getByText("No transactions yet. Record a purchase, sale or dividend to create holdings.")).toBeVisible();
});
