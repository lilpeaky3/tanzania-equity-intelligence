import { expect, test, type Page } from "@playwright/test";

const HANDOFF_KEY = "tei-recommendation-handoff-v1";

async function signedInWithReports(page: Page, issuers: string[]) {
  await page.route("**/api/research-auth/session", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ user: { id: "analyst-1", email: "analyst@example.test" } }),
  }));
  await page.route("**/api/issuer-reports", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(issuers.map(issuer_code => ({
      id: `report-${issuer_code}`,
      issuer_code,
      title: `${issuer_code} annual report`,
      period_type: "annual",
      period_start: "2026-01-01",
      period_end: "2026-12-31",
      consolidation_scope: "consolidated",
      reporting_currency: "TZS",
      registered_by: "analyst-1",
      registered_at: "2026-01-01T00:00:00Z",
    }))),
  }));
}

function stageHandoff(page: Page, handoff: Record<string, string>) {
  return page.addInitScript(([key, value]) => window.sessionStorage.setItem(key, value), [HANDOFF_KEY, JSON.stringify(handoff)] as const);
}

const crdbValuation = {
  fairValue: "1200",
  valuationCurrencyCode: "TZS",
  valuationMethod: "DCF",
  valuationIssuerCode: "CRDB",
  valuationSecurityCode: "CRDB",
  valuationSource: "TEI FCFF DCF 1.0.0; issuer-report:FY2026:page-23",
  valuationObservedAt: "2026-12-15T10:15:00.000Z",
};

test("a real issuer's DCF cannot be scored with another instrument's price", async ({ page }) => {
  await signedInWithReports(page, ["CRDB"]);
  let posted = 0;
  await page.route("**/api/calculations/recommendation", route => { posted += 1; return route.abort(); });
  await stageHandoff(page, {
    ...crdbValuation,
    // Market Intelligence defaults to the synthetic instrument SYNTH01.
    currentSharePrice: "296",
    priceCurrencyCode: "TZS",
    priceInstrumentCode: "SYNTH01",
    priceObservedAt: "2026-12-18T23:59:59.000Z",
    priceSourceReference: "TEI rights-filtered close; SYNTH01; 2026-12-18; TEI_SYNTHETIC_DEMO",
  });
  await page.goto("/recommendations");

  const readiness = page.locator(".recommendation-readiness");
  await expect(readiness).toContainText("Data control");
  await expect(readiness).toContainText("measured for SYNTH01, not CRDB");
  await expect(page.locator(".recommendation-lineage")).toContainText("Different company");

  await page.getByRole("button", { name: "Calculate recommendation" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "SYNTH01" }).first()).toBeVisible();
  expect(posted).toBe(0);
});

test("unlabelled market inputs need an explicit confirmation", async ({ page }) => {
  await signedInWithReports(page, ["CRDB"]);
  await stageHandoff(page, {
    liquidityZeroTradingRatio: "0.05",
    liquidityAmihud: "0.8",
    liquidityObservedAt: "2026-12-19T07:00:00.000Z",
    liquiditySource: "TEI equity-liquidity 1.0.0; 120 observed sessions",
  });
  await page.goto("/recommendations");
  await expect(page.locator(".recommendation-readiness")).toContainText("carry no recorded instrument");
  const confirm = page.getByLabel(/I confirm the market inputs marked/);
  await expect(confirm).not.toBeChecked();
  await confirm.check();
  await expect(page.locator(".recommendation-readiness")).not.toContainText("carry no recorded instrument");
  await expect(page.locator(".recommendation-lineage-warnings")).toContainText("Confirmed by you");
});

test("switching issuer clears inputs prepared for the previous one", async ({ page }) => {
  await signedInWithReports(page, ["CRDB", "NMB"]);
  await stageHandoff(page, {
    ...crdbValuation,
    priceTrendPct: "6.2",
    trendInstrumentCode: "CRDB",
    trendObservedAt: "2026-12-18T14:00:00.000Z",
    trendSource: "TEI rights-filtered daily bars; CRDB; sources DSE",
  });
  await page.goto("/recommendations");
  await expect(page.getByLabel("Authorized issuer report")).toHaveValue("report-CRDB");
  await expect(page.getByLabel("90-day price return (%)")).toHaveValue("6.2");

  await page.getByLabel("Authorized issuer report").selectOption("report-NMB");
  await expect(page.locator(".recommendation-notice")).toContainText("prepared for CRDB were cleared");
  await expect(page.getByLabel("90-day price return (%)")).toHaveValue("");
});

test("sample liquidity data cannot support a recommendation", async ({ page }) => {
  await signedInWithReports(page, ["CRDB"]);
  await stageHandoff(page, {
    liquidityZeroTradingRatio: "0.33",
    liquidityAmihud: "0.01",
    liquidityInstrumentCode: "CRDB",
    liquidityObservedAt: "2026-12-19T07:00:00.000Z",
    liquiditySource: "TEI equity-liquidity 1.0.0; 3 observed sessions; Illustrative sample inputs only — fictional values, not issuer or DSE data",
  });
  await page.goto("/recommendations");
  await expect(page.locator(".recommendation-readiness")).toContainText("illustrative sample values");
});

test("sandbox simulation flows into the Recommendation center as a labelled, consistent package", async ({ page }) => {
  await signedInWithReports(page, []);
  await page.route("**/api/calculations/equity/liquidity", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      calculation: "equity_liquidity",
      methodology_version: "1.0.0",
      calculated_at: "2026-12-20T06:00:00Z",
      result: {
        observation_count: 249, trading_day_count: 249, zero_trading_day_count: 0, zero_trading_day_ratio: "0",
        total_traded_value: "1", average_traded_value_per_session: "1", median_traded_value_on_trading_days: "1",
        average_amihud_illiquidity_per_tzs_million: "0.0004", average_daily_turnover: null, shares_outstanding: null,
        method_version: "1.0.0",
      },
    }),
  }));
  let request: Record<string, string> | null = null;
  await page.route("**/api/calculations/recommendation", route => {
    request = route.request().postDataJSON() as Record<string, string>;
    return route.abort();
  });

  await page.goto("/market-data-sandbox");
  await page.getByLabel("Chart instrument").selectOption("SYNTH05");
  await page.getByRole("button", { name: "Open in Recommendation center" }).click();
  await expect(page).toHaveURL(/\/recommendations/);

  // The simulation instrument is offered although no filed report exists for it.
  await expect(page.getByLabel("Authorized issuer report")).toHaveValue("synthetic:SYNTH05");
  await expect(page.locator(".recommendation-simulation-banner").first()).toContainText("SIMULATION");
  const lineage = page.locator(".recommendation-lineage");
  await expect(lineage).toContainText("SYNTH05");
  await expect(lineage).not.toContainText("Different company");
  await expect(lineage).not.toContainText("Not recorded");
  await expect(page.locator(".recommendation-readiness")).toContainText("Ready to calculate");

  await page.getByRole("button", { name: "Calculate recommendation" }).click();
  await expect.poll(() => request).not.toBeNull();
  expect(request!.issuer_code).toBe("SYNTH05");
  expect(request!.valuation_source_reference).toContain("TEI_SYNTHETIC_DEMO");
  expect(request!.liquidity_source_reference).toContain("TEI_SYNTHETIC_DEMO");
  expect(request!.valuation_currency_code).toBe("TZS");
});
