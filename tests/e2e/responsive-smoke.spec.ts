import { expect, test } from "@playwright/test";

const viewports = [
  { name: "large-desktop", width: 1920, height: 1080 },
  { name: "standard-laptop", width: 1366, height: 768 },
  { name: "small-laptop", width: 1024, height: 768 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "mobile", width: 390, height: 844 },
  { name: "small-mobile", width: 360, height: 800 },
] as const;

const routes = [
  "/",
  "/market-intelligence",
  "/issuer-reports",
  "/company-research",
  "/equity-screener",
  "/equity-valuation",
  "/valuation-studio",
  "/valuation-studio?method=dcf",
  "/valuation-studio?method=ddm",
  "/fixed-income",
  "/recommendations",
  "/portfolio-risk",
  "/academic-research",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/account",
];

test("legacy DCF route opens the DCF method inside Valuation Studio", async ({ page }) => {
  await page.goto("/equity-valuation");
  await expect(page).toHaveURL(/\/valuation-studio\?method=dcf$/);
  await expect(page.getByRole("heading", { name: /discounted cash flow/i })).toBeVisible();
  await expect(page.getByRole("link", { name: "DCF Valuation", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByLabel("Issuer code")).toHaveAttribute("required", "");
  await expect(page.getByLabel("Input source references")).toHaveAttribute("required", "");

  await page.goto("/valuation-studio?method=ddm");
  await expect(page.getByRole("heading", { name: "Dividend Discount Model" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Dividend Discount Model", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "DCF Valuation", exact: true })).not.toHaveAttribute("aria-current", "page");
});

test("DCF example values load in Valuation Studio", async ({ page }) => {
  await page.goto("/valuation-studio?method=dcf");
  await page.getByRole("button", { name: "Fill in an example" }).click();
  await expect(page.getByLabel("Issuer code")).toHaveValue("EXAMPLE_CO");
  await expect(page.getByLabel("Input source references")).toHaveValue(
    /Worked example, not any company’s figures/,
  );
});

test("example inputs are available in every method workspace", async ({ page }) => {
  const methods = ["dcf", "ddm", "relative", "asset-based", "irr", "sensitivity"];
  for (const method of methods) {
    await page.goto(`/valuation-studio?method=${method}`);
    await page.getByRole("button", { name: "Fill in an example" }).click();
    await expect(page.getByLabel("Issuer code"), `example inputs should load for ${method}`).toHaveValue("EXAMPLE_CO");
    if (method !== "dcf") {
      await expect(page.locator(".valuation-input-table tbody tr").first()).toBeVisible();
      await expect(page.locator(".valuation-input-table textarea")).toHaveValue(
        /Worked example, not any company’s figures/,
      );
      await expect(page.getByRole("status")).toContainText("Worked example");
    } else {
      await expect(page.locator(".valuation-field textarea")).toHaveValue(
        /Worked example, not any company’s figures/,
      );
      await expect(page.getByText(/The example shows how the method works/)).toBeVisible();
    }
  }
});

test("valuation result shows a concise results heading without explanatory copy", async ({ page }) => {
  const hash = "a".repeat(64);
  await page.route("**/api/calculations/ddm/gordon-growth/reproducible", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      calculation: "ddm_gordon_growth",
      methodology_version: "1.0.0",
      calculated_at: "2025-12-31T12:00:00Z",
      result: { value_per_share: "125.50" },
      provenance: {
        valuation_date: "2025-12-31",
        currency_code: "TZS",
        input_snapshot: "{}",
        result_snapshot: "{}",
        input_sha256: hash,
        result_sha256: hash,
      },
      source_references: ["Worked example"],
      issuer_code: "EXAMPLE_CO",
      security_code: "EXAMPLE",
    }),
  }));
  await page.goto("/valuation-studio?method=ddm");
  await page.getByRole("button", { name: "Fill in an example" }).click();
  await page.getByRole("button", { name: "Calculate DDM" }).click();
  await expect(page.getByRole("heading", { name: "Results", exact: true })).toBeVisible();
  await expect(page.getByText("What this means")).toHaveCount(0);
  await expect(page.getByText("Suggested next step")).toHaveCount(0);
  await expect(page.getByText("Model estimate")).toBeVisible();
  await expect(page.getByText("125.5")).toBeVisible();
});

test("bond workspace uses the bond calculation navigation label", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Bond calculation", exact: true })).toBeVisible();
  await page.goto("/fixed-income");
  await expect(page.getByRole("link", { name: "Bond calculation", exact: true }))
    .toHaveAttribute("aria-current", "page");
});

test("portfolio risk explains its overview and labels drawdown scale", async ({ page }) => {
  await page.goto("/portfolio-risk");
  await expect(page.getByText("PORTFOLIO VALUE", { exact: true })).toBeVisible();
  await expect(page.getByText(/calculated from each share’s closing prices/)).toBeVisible();
  await expect(page.locator(".risk-drawdown-panel").getByRole("img")).toBeVisible();
  await expect(page.locator(".risk-peak-summary").getByText("Maximum drawdown", { exact: true })).toBeVisible();
});

test("recommendation outcomes show clear scores and expandable evidence", async ({ page }) => {
  const actions: Record<string, string> = {
    BUY: "BUY",
    HOLD: "HOLD",
    SELL: "SELL",
    WARN: "INSUFFICIENT DATA",
  };
  await page.route("**/api/research-auth/session", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ user: { id: "analyst-1", email: "analyst@example.test" } }),
  }));
  await page.route("**/api/issuer-reports", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify(Object.keys(actions).map(issuer_code => ({
      id: `report-${issuer_code}`,
      issuer_code,
      title: `${issuer_code} annual report`,
      period_type: "annual",
      period_start: "2025-01-01",
      period_end: "2025-12-31",
      consolidation_scope: "consolidated",
      reporting_currency: "TZS",
      registered_by: "analyst-1",
      registered_at: "2026-01-01T00:00:00Z",
    }))),
  }));
  await page.route("**/api/calculations/recommendation", async route => {
    const request = route.request().postDataJSON() as { issuer_code: string };
    const action = actions[request.issuer_code];
    const insufficient = action === "INSUFFICIENT DATA";
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        calculation: "buy_hold_sell_recommendation",
        methodology_version: "1.0.0",
        result: {
          issuer_code: request.issuer_code,
          company_name: request.issuer_code,
          action,
          score: insufficient ? null : "82",
          confidence_pct: insufficient ? "50" : "75",
          data_coverage_pct: insufficient ? "50" : "75",
          as_of: "2026-12-17T04:00:00Z",
          methodology_version: "1.0.0",
          categories: [{
            name: "valuation",
            weight_pct: "35",
            score: insufficient ? null : "82",
            weighted_contribution: insufficient ? null : "28.7",
            explanation: insufficient ? "Insufficient data: no sourced valuation upside is available." : "Sourced valuation evidence.",
            thresholds: { buy: "score threshold" },
            metrics: [],
          }],
          reasons: insufficient
            ? ["Insufficient data: no sourced valuation upside is available."]
            : [`${action}: weighted score 82/100.`],
          thresholds: {
            action_score_bands: { BUY: "75+", HOLD: "45–74.99", SELL: "<45" },
            minimum_data_coverage_pct: "70",
            required_categories: ["valuation", "financial_quality"],
            weighting: { valuation: "35" },
            score_formula: "Weighted average score.",
            confidence_formula: "Completed evidence weight.",
          },
        },
      }),
    });
  });

  await page.goto("/recommendations");
  await expect(page.getByRole("heading", { name: "Results", exact: true })).toBeVisible();
  await expect(page.locator(".recommendation-readiness")).toContainText("Evidence still needed");
  await expect(page.locator(".recommendation-readiness")).toHaveCSS("background-color", "rgb(255, 242, 242)");

  for (const [issuer, action] of Object.entries(actions)) {
    await page.locator(".recommendation-field-wide select").selectOption(`report-${issuer}`);
    await page.getByRole("button", { name: "Calculate recommendation" }).click();
    await expect(page.getByRole("status", { name: new RegExp(action) })).toBeVisible();
  }

  const buy = page.locator(".recommendation-action-buy");
  const hold = page.locator(".recommendation-action-hold");
  const sell = page.locator(".recommendation-action-sell");
  const warning = page.locator(".recommendation-action-insufficient-data");
  await expect(buy).toHaveCSS("background-color", "rgb(232, 245, 237)");
  await expect(hold).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(sell).toHaveCSS("background-color", "rgb(255, 240, 240)");
  await expect(warning).toHaveCSS("color", "rgb(165, 47, 53)");
  await expect(page.locator('[aria-label="All weighted evidence results"]')).toHaveCount(4);
  await expect(page.getByText("Sourced valuation evidence.")).toHaveCount(3);
  await expect(page.getByText("Not scored · missing evidence")).toBeVisible();
  await expect(page.getByText("Insufficient data: no sourced valuation upside is available.").last()).toHaveCSS("color", "rgb(165, 47, 53)");
  await expect(page.locator(".recommendation-score-track[role=meter]")).toHaveCount(3);
  await expect(page.locator(".recommendation-category-evidence[open]")).toHaveCount(0);
  await expect(page.locator(".recommendation-thresholds[open]")).toHaveCount(0);
  await page.locator(".recommendation-category-evidence summary").first().click();
  await expect(page.locator(".recommendation-category-evidence[open]")).toHaveCount(1);
  await expect(page.locator(".recommendation-thresholds summary").first()).toHaveText("Decision rationale and thresholds");
  await page.locator(".recommendation-thresholds summary").first().click();
  await expect(page.locator(".recommendation-thresholds[open]")).toHaveCount(1);
});

for (const viewport of viewports) {
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const route of routes) {
      test(`${route} has no viewport-width overflow`, async ({ page }) => {
        await page.goto(route);
        await expect(page.locator("body")).toBeVisible();
        const overflow = await page.evaluate(() =>
          document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow, `${route} horizontal overflow`).toBeLessThanOrEqual(1);
      });
    }

    test("sign-in uses the server session endpoint and returns to a safe destination", async ({ page }) => {
      await page.route("**/api/research-auth/login", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ user: { id: "test-user", email: "researcher@example.test", displayName: "Researcher" } }),
      }));
      await page.goto("/login?next=/academic-research");
      await page.getByLabel("Email address").fill("researcher@example.test");
      await page.getByLabel("Password").fill("a-strong-password");
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.waitForURL("**/academic-research");
    });

    test("sign-up presents confirmation-required state", async ({ page }) => {
      await page.route("**/api/research-auth/register", route => route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({ registered: true, confirmationRequired: true, user: null }),
      }));
      await page.goto("/register");
      await page.getByLabel("Display name").fill("Researcher");
      await page.getByLabel("Email address").fill("researcher@example.test");
      await page.getByLabel("Password").fill("a-strong-password");
      await page.getByRole("button", { name: "Create account" }).click();
      await expect(page.getByRole("status")).toContainText("Check your email");
    });

    test("password recovery uses a non-enumerating confirmation", async ({ page }) => {
      await page.route("**/api/research-auth/recover", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ sent: true, message: "If an account exists for that email, a password recovery link will arrive shortly." }),
      }));
      await page.goto("/forgot-password");
      await page.getByLabel("Email address").fill("researcher@example.test");
      await page.getByRole("button", { name: "Send recovery link" }).click();
      await expect(page.getByRole("status")).toContainText("If an account exists");
    });

    test("recovery token is used in memory to update the password", async ({ page }) => {
      await page.route("**/api/research-auth/reset", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ updated: true }),
      }));
      await page.goto("/reset-password#access_token=temporary-recovery-token&type=recovery");
      await page.getByLabel("New password", { exact: true }).fill("a-new-secure-password");
      await page.getByLabel("Confirm new password", { exact: true }).fill("a-new-secure-password");
      await page.getByRole("button", { name: "Update password" }).click();
      await expect(page.getByRole("status")).toContainText("Password updated");
      await expect(page).toHaveURL(/\/reset-password$/);
    });

    test("profile changes are submitted through the profile API", async ({ page }) => {
      await page.route("**/api/research-auth/profile", async route => {
        if (route.request().method() === "GET") {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ user: { id: "test-user", email: "researcher@example.test", displayName: "Old name" } }),
          });
        } else {
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({ updated: true, displayName: "New name" }),
          });
        }
      });
      await page.goto("/account");
      await page.getByLabel("Display name").fill("New name");
      await page.getByRole("button", { name: "Save profile" }).click();
      await expect(page.getByRole("status")).toContainText("Profile saved");
    });

    test("portfolio efficient frontier submits aligned returns and renders allocations", async ({ page }) => {
      await page.route("**/api/calculations/portfolio/efficient-frontier", async route => {
        expect(route.request().postDataJSON()).toEqual({
          asset_ids: ["CRDB", "NMB"],
          asset_returns: [
            ["0.01", "0.02", "0.03", "0.04"],
            ["-0.01", "0.03", "0.04", "0.10"],
          ],
          target_returns: ["0.03", "0.04"],
        });
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            calculation: "portfolio_efficient_frontier",
            methodology_version: "1.0.0",
            result: {
              method_version: "1.0.0",
              points: [{
                asset_ids: ["CRDB", "NMB"],
                weights: [["CRDB", "0.6"], ["NMB", "0.4"]],
                expected_return: "0.03",
                target_return: "0.03",
                standard_deviation: "0.12",
              }, {
                asset_ids: ["CRDB", "NMB"],
                weights: [["CRDB", "0.4"], ["NMB", "0.6"]],
                expected_return: "0.04",
                target_return: "0.04",
                standard_deviation: "0.14",
              }],
            },
          }),
        });
      });
      await page.goto("/portfolio-risk");
      const inputs = page.getByLabel("Portfolio asset weights and return observations");
      for (const [row, values] of [
        [1, ["0.01", "0.02", "0.03", "0.04"]],
        [2, ["-0.01", "0.03", "0.04", "0.10"]],
      ] as const) {
        await inputs.getByLabel(`Asset ID row ${row}`).fill(row === 1 ? "CRDB" : "NMB");
        await inputs.getByLabel(`Weight (decimal) row ${row}`).fill(row === 1 ? "0.6" : "0.4");
        for (const [column, value] of values.entries()) {
          await inputs.getByLabel(`Return ${column + 1} row ${row}`).fill(value);
        }
      }
      const targets = page.getByLabel("Target period returns");
      await targets.getByLabel("Target return (decimal) row 1").fill("0.03");
      await targets.getByLabel("Target return (decimal) row 2").fill("0.04");
      await page.getByRole("button", { name: "Calculate efficient frontier" }).click();
      await expect(page.getByRole("table", { name: "Minimum-variance portfolios for the supplied target returns" })).toBeVisible();
      await expect(page.getByRole("cell", { name: "12%" })).toBeVisible();
      await expect(page.getByRole("columnheader", { name: "CRDB weight" })).toBeVisible();
    });

    test("market CSV import reports accepted and quarantined rows", async ({ page }) => {
      await page.route("**/api/research-auth/session", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ user: { id: "data-admin", email: "admin@example.test" } }),
      }));
      await page.route("**/api/market-data/sources", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ sources: [{ source_code: "DSE_OFFICIAL", display_name: "DSE", rights_status: "unassessed", permitted_uses: [] }] }),
      }));
      await page.route("**/api/market-data/coverage", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ coverage: [], analytics_rule: "permitted sources only" }),
      }));
      await page.route("**/api/market-data/equity-daily-bars**", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          count: 4,
          rights_filter: "permitted analytics sources only",
          records: [
            { trade_date: "2026-01-01", close_price: "10.25", currency_code: "TZS", source_code: "DSE_OFFICIAL", source_record_reference: "bar/1" },
            { trade_date: "2026-01-02", close_price: "11.50", currency_code: "TZS", source_code: "DSE_OFFICIAL", source_record_reference: "bar/2" },
            { trade_date: "2026-09-16", close_price: "100", currency_code: "TZS", source_code: "DSE_OFFICIAL", source_record_reference: "bar/3" },
            { trade_date: "2026-12-15", close_price: "110", currency_code: "TZS", source_code: "DSE_OFFICIAL", source_record_reference: "bar/4", captured_at: "2026-12-15T16:00:00Z" },
          ],
        }),
      }));
      await page.route("**/api/market-data/overview", route => route.fulfill({
        status: 200, contentType: "application/json", body: JSON.stringify({ summary: null, indices: [], breadth: [] }),
      }));
      await page.route("**/api/market-data/quotes", route => route.fulfill({
        status: 200, contentType: "application/json", body: JSON.stringify({ quotes: [], count: 0 }),
      }));
      await page.route("**/api/market-data/ingestion/status", route => route.fulfill({
        status: 200, contentType: "application/json", body: JSON.stringify({ runs: [] }),
      }));
      await page.route("**/api/issuer-reports", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{
          id: "report-1", issuer_code: "TBL", title: "Annual report",
          period_type: "annual", period_start: "2025-01-01", period_end: "2025-12-31",
          consolidation_scope: "consolidated", reporting_currency: "TZS",
          registered_by: "analyst-1", registered_at: "2026-01-01T00:00:00Z",
        }]),
      }));
      await page.route("**/api/market-data/imports/csv**", route => route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          batch: { id: "batch-1", filename: "sample.csv", content_sha256: "a".repeat(64), accepted_count: 1, quarantined_count: 1, duplicate_count: 0, status: "completed" },
          accepted: [],
          quarantined: [{ row_number: 3, raw_record: { instrument_code: "BAD" }, errors: ["invalid date"] }],
          duplicates: 0,
        }),
      }));
      await page.goto("/market-intelligence");
      await expect(page.getByRole("heading", { name: "Import a source-registered CSV" })).toBeVisible();
      await page.getByLabel("CSV file").setInputFiles({
        name: "sample.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("instrument_code,trade_date\\nCRDB,2026-01-01\\nBAD,not-a-date\\n"),
      });
      await page.getByRole("button", { name: "Validate and import" }).click();
      await expect(page.locator(".market-notice")).toContainText("1 accepted, 1 quarantined");
      await expect(page.getByText("invalid date")).toBeVisible();
      await page.getByRole("button", { name: "Load observations" }).click();
      await expect(page.getByRole("img", { name: /TBL close-price history/ })).toBeVisible();
      await expect(page.getByText("bar/1")).toBeVisible();
      await expect(page.getByRole("link", { name: "Use market data in recommendation" })).toBeVisible();
      await page.getByRole("link", { name: "Use market data in recommendation" }).click();
      await expect(page.getByLabel("90-day price return (%)")).toHaveValue("10.000000");
      await expect(page.getByLabel("Current share price (TZS)")).toHaveValue("110");
      await expect(page.getByText("Evidence still needed before a scored view")).toBeVisible();
      await expect(page.getByText(/Financial quality: ROE and debt-to-equity/)).toBeVisible();

      await page.evaluate(() => sessionStorage.setItem("tei-recommendation-handoff-v1", JSON.stringify({
        fairValue: "120",
        currencyCode: "TZS",
        valuationMethod: "DCF",
        valuationIssuerCode: "TBL",
        valuationSource: "TEI DCF; valuation date 2026-12-10; input SHA-256 abc; result SHA-256 def",
        valuationObservedAt: "2026-12-10T12:00:00.000Z",
      })));
      await page.goto("/recommendations");
      await expect(page.getByLabel("DCF fair value (TZS)")).toHaveValue("120");
      await expect(page.getByLabel("DCF output timestamp")).toHaveValue(/2026-12-10/);
      await expect(page.getByLabel("Current share price (TZS)")).toHaveValue("110");
      await expect(page.getByLabel("90-day price return (%)")).toHaveValue("10.000000");
    });

    test("company research shows source-linked approved observations", async ({ page }) => {
      await page.route("**/api/research-auth/session", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ user: { id: "analyst-1", email: "analyst@example.test" } }),
      }));
      await page.route("**/api/company-research", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{
          id: "report-1", issuer_code: "CRDB", title: "FY2025 Annual Report",
          period_type: "annual", period_start: "2025-01-01", period_end: "2025-12-31",
          consolidation_scope: "consolidated", reporting_currency: "TZS",
          registered_by: "analyst-1", registered_at: "2026-01-01T00:00:00Z",
        }]),
      }));
      await page.route("**/api/company-research/report-1/approved-observations", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{
          candidate_id: "candidate-1", concept_code: "Revenue", period_start: "2025-01-01",
          period_end: "2025-12-31", value: "1200000", currency_code: "TZS", unit: "currency",
          scale: "unit", revision_id: "revision-1", validation_report_id: "validation-1",
          approved_by: "reviewer-1", approved_at: "2026-01-02T00:00:00Z",
          source_name: "Annual report", source_title: "CRDB Annual Report FY2025",
          source_url: null, source_sha256: "f".repeat(64), source_locator: "Page 18",
          rights_status: "unassessed",
        }]),
      }));
      await page.goto("/company-research");
      await expect(page.getByRole("heading", { name: "Latest approved observations" })).toBeVisible();
      await expect(page.getByText("CRDB Annual Report FY2025")).toBeVisible();
      await expect(page.getByText("Page 18")).toBeVisible();
    });

    test("equity screener filters approved observations by concept", async ({ page }) => {
      await page.route("**/api/research-auth/session", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ user: { id: "analyst-1", email: "analyst@example.test" } }),
      }));
      await page.route("**/api/company-research", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{
          id: "report-1", issuer_code: "CRDB", title: "FY2025 Annual Report",
          period_type: "annual", period_start: "2025-01-01", period_end: "2025-12-31",
          consolidation_scope: "consolidated", reporting_currency: "TZS",
          registered_by: "analyst-1", registered_at: "2026-01-01T00:00:00Z",
        }]),
      }));
      await page.route("**/api/company-research/report-1/approved-observations", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{
          candidate_id: "candidate-1", concept_code: "Revenue", period_start: "2025-01-01",
          period_end: "2025-12-31", value: "1200000", currency_code: "TZS", unit: "currency",
          scale: "unit", revision_id: "revision-1", validation_report_id: "validation-1",
          approved_by: "reviewer-1", approved_at: "2026-01-02T00:00:00Z",
          source_name: "Annual report", source_title: "CRDB Annual Report FY2025",
          source_url: null, source_sha256: "f".repeat(64), source_locator: "Page 18",
          rights_status: "unassessed",
        }]),
      }));
      await page.goto("/equity-screener");
      await page.getByLabel("Financial concept").selectOption("Revenue");
      await expect(page.getByText("1 matches")).toBeVisible();
      await expect(page.getByText("CRDB Annual Report FY2025")).toBeVisible();
    });

    test("market and issuer research proxies reject requests without a session", async ({ request }) => {
      const marketResponse = await request.get("/api/market-data/sources");
      const issuerResponse = await request.get("/api/company-research");
      const reportResponse = await request.get("/api/issuer-reports");
      expect(marketResponse.status()).toBe(401);
      expect(issuerResponse.status()).toBe(401);
      expect(reportResponse.status()).toBe(401);
    });

    test("issuer report workspace restores the shared authenticated session", async ({ page }) => {
      await page.route("**/api/research-auth/session", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ user: { id: "analyst-1", email: "analyst@example.test" } }),
      }));
      await page.route("**/api/issuer-reports", route => {
        expect(route.request().method()).toBe("GET");
        return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([{
          id: "report-1", issuer_code: "CRDB", title: "FY2025 Annual Report",
          period_type: "annual", period_start: "2025-01-01", period_end: "2025-12-31",
          consolidation_scope: "consolidated", reporting_currency: "TZS",
          registered_by: "analyst-1", registered_at: "2026-01-01T00:00:00Z",
        }]),
        });
      });
      await page.route("**/api/issuer-reports/report-1", route => route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          report: {
            id: "report-1", issuer_code: "CRDB", title: "FY2025 Annual Report",
            period_type: "annual", period_start: "2025-01-01", period_end: "2025-12-31",
            consolidation_scope: "consolidated", reporting_currency: "TZS",
            registered_by: "analyst-1", registered_at: "2026-01-01T00:00:00Z",
          },
          evidence: [], extraction_runs: [], candidates: [], derived_status: "registered",
          counts: { evidence: 0, extraction_runs: 0, candidates: 0 },
        }),
      }));
      await page.goto("/issuer-reports");
      await expect(page.getByRole("heading", { name: "Issuer report workflow" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "FY2025 Annual Report" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Upload, scan and preserve" })).toBeVisible();
    });
  });
}
