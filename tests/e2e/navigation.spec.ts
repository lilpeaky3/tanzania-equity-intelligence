import { expect, test } from "@playwright/test";

const menu = (page: import("@playwright/test").Page) => page.getByRole("navigation", { name: "Main navigation" });

test("the menu separates market data from calculators on every page", async ({ page }) => {
  await page.goto("/treasury-calculator");
  await expect(menu(page).getByRole("group")).toHaveCount(4);
  await expect(menu(page).getByRole("group", { name: "Calculators: You enter the figures" }).getByRole("link", { name: "Bonds and Treasury" })).toHaveAttribute("aria-current", "page");
  // Calculators carry no market prices.
  await expect(page.getByRole("region", { name: "Latest closing prices" })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Pages in Bonds and Treasury" }).getByRole("link", { name: "Bond calculator" }).click();
  await expect(page).toHaveURL(/fixed-income/);
});

test("pages with market data show the price belt, which can be stopped", async ({ page }) => {
  await page.goto("/market-data");
  const belt = page.getByRole("region", { name: "Latest closing prices" });
  await expect(belt.getByText("DSEI").first()).toBeVisible();
  await belt.getByRole("button", { name: "Stop the prices" }).click();
  await expect(belt.getByRole("button", { name: "Move the prices" })).toBeVisible();
});

for (const [device, options] of [["with animations off", { reducedMotion: "reduce" }], ["on a phone after a touch", { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } }]] as const) {
  test(`the price belt moves by itself ${device}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, ...options });
    const page = await context.newPage();
    for (const [address, track] of [["/market-data", ".price-belt-track"], ["/dashboard-v65-5.html", "#beltTrack"]]) {
      await page.goto(address);
      await page.locator(`${track} li`).first().waitFor();
      if ("hasTouch" in options) await page.locator(`${track} li`).nth(1).tap({ force: true });
      const left = () => page.locator(track).evaluate((element) => element.getBoundingClientRect().left);
      const before = await left();
      await expect.poll(left).toBeLessThan(before - 5);
    }
    await context.close();
  });
}

test("the dashboard has the same menu, and its sections open from other pages", async ({ page }) => {
  await page.goto("/valuation-studio");
  await expect(menu(page).getByRole("link", { name: "Data and evidence" })).toBeVisible();
  const names = await menu(page).getByRole("link").allTextContents();
  await page.getByRole("navigation", { name: "Pages in Valuation" }).getByRole("link", { name: "Quick valuation" }).click();
  await expect(page).toHaveURL(/view=valuation/);
  const home = page.frameLocator("iframe");
  await expect(home.getByRole("heading", { level: 1 })).toHaveText("Quick valuation");
  expect(await home.locator("#sideNav [role=group] a").allTextContents()).toEqual(names);
  await expect(home.locator("#belt")).toBeHidden();
  await home.getByRole("link", { name: "Dashboard" }).click();
  await expect(home.locator("#belt")).toBeVisible();
});
