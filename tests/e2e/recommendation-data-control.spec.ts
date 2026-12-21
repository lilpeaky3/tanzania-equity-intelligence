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
  const feedback = page.locator("#recommendation-submit-feedback");
  await expect(feedback).toBeVisible();
  await expect(feedback).toBeFocused();
  await expect(feedback).toContainText("things need attention");
  await expect(feedback).toContainText("SYNTH01");
  await expect(feedback).toContainText("Synthetic simulation data");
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

const okResult = (issuer: string) => ({
  calculation: "buy_hold_sell_recommendation",
  methodology_version: "1.0.0",
  result: {
    issuer_code: issuer, company_name: issuer, action: "BUY", score: "82", confidence_pct: "75", data_coverage_pct: "75",
    as_of: "2026-12-20T10:00:00Z", methodology_version: "1.0.0",
    categories: [{ name: "valuation", weight_pct: "35", score: "82", weighted_contribution: "28.7", explanation: "Sourced valuation evidence.", thresholds: { buy: "score threshold" }, metrics: [] }],
    reasons: ["BUY: weighted score 82/100."],
    thresholds: { action_score_bands: { BUY: "75+", HOLD: "45–74.99", SELL: "<45" }, minimum_data_coverage_pct: "70", required_categories: ["valuation", "financial_quality"], weighting: { valuation: "35" }, score_formula: "Weighted average score.", confidence_formula: "Completed evidence weight." },
  },
});

test("a DCF without a market price explains what to add instead of doing nothing", async ({ page }) => {
  await signedInWithReports(page, ["CRDB"]);
  let posted = 0;
  await page.route("**/api/calculations/recommendation", route => { posted += 1; return route.abort(); });
  await stageHandoff(page, crdbValuation);
  await page.goto("/recommendations");

  await expect(page.locator(".recommendation-hint")).toContainText("no market price yet");
  await expect(page.locator(".recommendation-hint").getByRole("link", { name: "Market Intelligence" })).toBeVisible();
  const button = page.getByRole("button", { name: "Calculate recommendation" });
  await expect(button).toBeEnabled();
  await button.click();
  const feedback = page.locator("#recommendation-submit-feedback");
  await expect(feedback).toBeFocused();
  await expect(feedback).toContainText("Add the current share price");
  expect(posted).toBe(0);
});

test("a successful calculation scrolls to and announces the result", async ({ page }) => {
  await signedInWithReports(page, ["CRDB"]);
  await page.route("**/api/calculations/recommendation", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify(okResult("CRDB")),
  }));
  await page.goto("/recommendations");
  await page.getByRole("button", { name: "Calculate recommendation" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Recommendation calculated for CRDB: BUY, score 82 out of 100." })).toBeAttached();
  await expect(page.locator(".recommendation-action-buy")).toBeInViewport();
});

test("API validation errors are shown beside the button in plain language", async ({ page }) => {
  await signedInWithReports(page, ["CRDB"]);
  await page.route("**/api/calculations/recommendation", route => route.fulfill({
    status: 422,
    contentType: "application/json",
    body: JSON.stringify({ detail: [{ loc: ["body", "price_trend_pct"], msg: "Input should be a valid decimal", type: "decimal_parsing" }] }),
  }));
  await page.goto("/recommendations");
  await page.getByRole("button", { name: "Calculate recommendation" }).click();
  const feedback = page.locator("#recommendation-submit-feedback");
  await expect(feedback).toBeFocused();
  await expect(feedback).toContainText("price_trend_pct: Input should be a valid decimal");
  await expect(feedback).not.toContainText("{");
});

test("Clear all inputs empties the form and removes stale evidence", async ({ page }) => {
  await signedInWithReports(page, ["CRDB"]);
  await stageHandoff(page, {
    ...crdbValuation,
    priceTrendPct: "6.2",
    trendInstrumentCode: "CRDB",
    trendObservedAt: "2026-12-18T14:00:00.000Z",
    trendSource: "TEI rights-filtered daily bars; CRDB; sources DSE",
  });
  await page.goto("/recommendations");
  await expect(page.getByLabel("90-day price return (%)")).toHaveValue("6.2");
  await page.getByRole("button", { name: "Clear all inputs" }).click();
  await expect(page.getByLabel("90-day price return (%)")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Clear all inputs" })).toBeDisabled();
});

test("the Sandbox's ?demo=synthetic link opens a consistent, labelled simulation for the chosen instrument", async ({ page }) => {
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
  await page.route("**/api/calculations/recommendation", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify(okResult("SYNTH09")),
  }));

  await page.goto("/recommendations?demo=synthetic&instrument=SYNTH09");
  await expect(page.getByLabel("Authorized issuer report")).toHaveValue("synthetic:SYNTH09");
  await expect(page.getByText(/SYNTHETIC DEMONSTRATION MODE/)).toBeVisible();
  await expect(page.locator(".recommendation-lineage")).toContainText("SYNTH09");
  await expect(page.locator(".recommendation-lineage")).not.toContainText("Different company");
  await page.getByRole("button", { name: "Calculate recommendation" }).click();
  await expect(page.locator(".recommendation-action-buy")).toBeVisible();
  await expect(page.locator(".recommendation-simulation-banner").last()).toContainText("SIMULATION");
});
