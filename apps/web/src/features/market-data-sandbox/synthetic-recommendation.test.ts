import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import type { EquityLiquidityResult } from "@/lib/calculation-api";
import { draftFromHandoff, emptyDraft, toRequest } from "@/features/recommendations/recommendation-draft";
import { assessRecommendationIntegrity } from "@/features/recommendations/recommendation-integrity";
import { syntheticSubjectReport } from "@/features/recommendations/synthetic-subject";

import { SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE, SANDBOX_TICKERS } from "./synthetic-market-constants";
import { SANDBOX_TRADING_DAYS, seriesFor, syntheticFundamentals } from "./synthetic-market-data";
import { sandboxSignalRequest } from "./sandbox-portfolio";
import { composeSyntheticHandoff, syntheticBars, syntheticSessions } from "./synthetic-recommendation";

// Stand-in for the API's liquidity response; the real calculation is exercised by the API tests.
const liquidity = {
  result: {
    observation_count: SANDBOX_TRADING_DAYS - 1,
    trading_day_count: SANDBOX_TRADING_DAYS - 1,
    zero_trading_day_count: 0,
    zero_trading_day_ratio: "0",
    total_traded_value: "1",
    average_traded_value_per_session: "1",
    median_traded_value_on_trading_days: "1",
    average_amihud_illiquidity_per_tzs_million: "0.0004",
    average_daily_turnover: null,
    shares_outstanding: null,
    method_version: "1.0.0",
  } as EquityLiquidityResult,
  calculatedAt: "2026-12-20T06:00:00.000Z",
};
const AS_OF = "2026-12-20T10:00";

describe("synthetic fundamentals", () => {
  it("are deterministic, bounded and cover every instrument", () => {
    for (const ticker of SANDBOX_TICKERS) {
      const first = syntheticFundamentals(ticker)!;
      expect(first).toEqual(syntheticFundamentals(ticker));
      const latest = seriesFor(ticker).at(-1)!.close;
      expect(first.fairValue / latest).toBeGreaterThanOrEqual(0.69);
      expect(first.fairValue / latest).toBeLessThanOrEqual(1.46);
      expect(first.roePct).toBeGreaterThanOrEqual(3);
      expect(first.roePct).toBeLessThanOrEqual(25);
      expect(first.debtToEquity).toBeGreaterThanOrEqual(0.1);
      expect(first.debtToEquity).toBeLessThanOrEqual(2.6);
      expect(first.dividendYieldPct).toBeGreaterThanOrEqual(0);
    }
    expect(syntheticFundamentals("NOPE")).toBeNull();
  });

  it("give a spread of valuations, not one outcome", () => {
    const gaps = SANDBOX_TICKERS.map(t => syntheticFundamentals(t)!.fairValue / seriesFor(t).at(-1)!.close);
    expect(Math.min(...gaps)).toBeLessThan(0.85);
    expect(Math.max(...gaps)).toBeGreaterThan(1.15);
  });
});

describe("sessions and bars sent to the shared calculations", () => {
  it("build sessions in the liquidity API's format, one fewer than the observations", () => {
    const sessions = syntheticSessions("SYNTH01");
    expect(sessions).toHaveLength(SANDBOX_TRADING_DAYS - 1);
    expect(sessions[0].session_date).toBe(seriesFor("SYNTH01")[1].tradeDate);
    expect(sessions.every(s => Number.isFinite(Number(s.simple_return)) && Number(s.traded_volume) > 0)).toBe(true);
    expect(sessions.every(s => /^-?\d+\.\d{8}$/.test(s.simple_return))).toBe(true);
  });

  it("tag bars with the synthetic source so provenance is detectable downstream", () => {
    const bars = syntheticBars("SYNTH02");
    expect(bars).toHaveLength(SANDBOX_TRADING_DAYS);
    expect(bars.every(b => b.source_code === "TEI_SYNTHETIC_DEMO" && b.currency_code === "TZS")).toBe(true);
  });
});

describe("the simulation package passes the Recommendation Center's own data controls", () => {
  it.each(SANDBOX_TICKERS.map(t => [t]))("%s is complete, consistent and synthetic throughout", ticker => {
    const handoff = composeSyntheticHandoff(ticker, liquidity)!;
    expect(handoff).not.toBeNull();
    const draft = { ...draftFromHandoff(emptyDraft, handoff), asOf: AS_OF };
    const assessment = assessRecommendationIntegrity(draft, ticker);
    expect(assessment.issues.filter(i => i.severity === "blocking")).toEqual([]);
    expect(assessment.synthetic).toBe("all");
    expect(assessment.lineage.filter(row => row.present)).toHaveLength(6);
    expect(assessment.lineage.every(row => !row.present || row.status === "match" || row.status === "entered")).toBe(true);
    expect(assessment.needsConfirmation).toBe(false);

    const request = toRequest(syntheticSubjectReport(ticker, SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE), draft);
    expect(request.issuer_code).toBe(ticker);
    expect(request.valuation_currency_code).toBe("TZS");
    expect(request.valuation_fair_value_per_share).toBe(syntheticFundamentals(ticker)!.fairValue.toFixed(2));
    expect(request.valuation_current_share_price).toBe(String(seriesFor(ticker).at(-1)!.close));
    for (const key of ["financial_quality_source_reference", "dividends_source_reference", "market_trend_source_reference", "liquidity_source_reference", "valuation_source_reference", "valuation_price_source_reference"] as const) {
      expect(request[key]).toMatch(/TEI_SYNTHETIC_DEMO/);
    }
  });

  it("cannot be combined with a real issuer's valuation", () => {
    const sim = composeSyntheticHandoff("SYNTH01", liquidity)!;
    const realValuation = {
      fairValue: "1200",
      valuationCurrencyCode: "TZS",
      valuationMethod: "DCF" as const,
      valuationIssuerCode: "CRDB",
      valuationSecurityCode: "CRDB",
      valuationSource: "TEI FCFF DCF 1.0.0; issuer-report:FY2025:page-23",
      valuationObservedAt: "2026-12-15T10:15:00.000Z",
    };
    const mixed = { ...draftFromHandoff(emptyDraft, { ...sim, ...realValuation }), asOf: AS_OF };
    const result = assessRecommendationIntegrity(mixed, "CRDB");
    expect(result.canScore).toBe(false);
    expect(result.blocking.map(i => i.code)).toEqual(expect.arrayContaining(["subject_mismatch", "synthetic_mixed"]));
  });
});

describe("one instrument, one set of inputs, on every screen", () => {
  it.each(SANDBOX_TICKERS.map(t => [t]))("%s gets identical fundamentals in the Recommendation Center and Portfolio Studio signals", ticker => {
    const handoff = composeSyntheticHandoff(ticker, liquidity)!;
    const center = toRequest(
      syntheticSubjectReport(ticker, SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE),
      { ...draftFromHandoff(emptyDraft, handoff), asOf: AS_OF },
    );
    const studio = sandboxSignalRequest(ticker)!;
    expect(center.valuation_fair_value_per_share).toBe(studio.valuation_fair_value_per_share);
    expect(center.valuation_current_share_price).toBe(studio.valuation_current_share_price);
    expect(center.return_on_equity_pct).toBe(studio.return_on_equity_pct);
    expect(center.debt_to_equity).toBe(studio.debt_to_equity);
    expect(center.dividend_yield_pct).toBe(studio.dividend_yield_pct);
  });
});

describe("contract fixture for the API", () => {
  // Requests exactly as the Recommendation Center would post them for three simulation instruments.
  // The API test posts them through the real request model and engine. Regenerate with
  // TEI_UPDATE_FIXTURES=1 npx vitest run synthetic-recommendation
  const fixturePath = resolve(__dirname, "../../../../api/tests/fixtures/synthetic_demo_recommendation_requests.json");
  const requests = () =>
    ["SYNTH01", "SYNTH07", "SYNTH23"].map(ticker => {
      const handoff = composeSyntheticHandoff(ticker, liquidity)!;
      const draft = { ...draftFromHandoff(emptyDraft, handoff), asOf: "2026-12-20T10:00" };
      return toRequest(syntheticSubjectReport(ticker, SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE), draft);
    });
  const serialise = () => JSON.stringify(requests(), null, 2) + "\n";

  it("matches the checked-in file the API test posts", () => {
    if (process.env.TEI_UPDATE_FIXTURES === "1" || !existsSync(fixturePath)) writeFileSync(fixturePath, serialise());
    // Time-zone independent: as_of comes from a local datetime-local string.
    const stored = JSON.parse(readFileSync(fixturePath, "utf8")) as Array<Record<string, string>>;
    const fresh = JSON.parse(serialise()) as Array<Record<string, string>>;
    // These timestamps describe the request/calculation observation moment, not the stable synthetic market inputs.
    const stableFields = (rows: Array<Record<string, string>>) => rows.map(r => ({ ...r, as_of: undefined, liquidity_observed_at: undefined }));
    expect(stableFields(stored)).toEqual(stableFields(fresh));
  });
});
