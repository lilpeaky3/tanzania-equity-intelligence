import { writeFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import type { EquityLiquidityResult } from "@/lib/calculation-api";
import { draftFromHandoff, emptyDraft, toRequest } from "@/features/recommendations/recommendation-draft";
import { assessRecommendationIntegrity } from "@/features/recommendations/recommendation-integrity";
import { listedShareSubject } from "@/features/recommendations/listed-share-subject";

import { TICKERS as ALL, TRADE_DATES, companyFigures, seriesFor } from "./market-data";
import { signalRequest } from "./portfolio-prices";
import { composeShareEvidence, shareBars, shareSessions } from "./share-evidence";

// Stand-in for the API's liquidity response; the real calculation is exercised by the API tests.
const liquidity = {
  result: {
    observation_count: TRADE_DATES.length - 1,
    trading_day_count: TRADE_DATES.length - 1,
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
  calculatedAt: "2027-01-02T06:00:00.000Z",
};
const AS_OF = "2027-01-01T10:00";
// Evidence needs at least one day of trading in the period.
const TICKERS = ALL.filter((ticker) => seriesFor(ticker).some((row) => row.volume > 0));

describe("company figures", () => {
  it("are plausible for every share", () => {
    for (const ticker of ALL) {
      const figures = companyFigures(ticker)!, latest = seriesFor(ticker).at(-1)!.close;
      expect(figures.fairValue / latest, ticker).toBeGreaterThan(0.1);
      expect(figures.fairValue / latest, ticker).toBeLessThan(3);
      expect(Math.abs(figures.roePct), ticker).toBeLessThanOrEqual(80);
      expect(figures.debtToEquity, ticker).toBeGreaterThanOrEqual(0);
      expect(figures.dividendYieldPct, ticker).toBeGreaterThanOrEqual(0);
      expect(figures.dividendYieldPct, ticker).toBeLessThan(20);
    }
    expect(companyFigures("NOPE")).toBeNull();
  });
});

describe("sessions and bars sent to the shared calculations", () => {
  it("build sessions in the liquidity API's format, one fewer than the observations", () => {
    const sessions = shareSessions("NMB");
    expect(sessions).toHaveLength(TRADE_DATES.length - 1);
    expect(sessions[0].session_date).toBe(seriesFor("NMB")[1].tradeDate);
    expect(sessions.every(s => Number.isFinite(Number(s.simple_return)) && Number(s.traded_volume) > 0)).toBe(true);
    expect(sessions.every(s => /^-?\d+\.\d{8}$/.test(s.simple_return))).toBe(true);
  });

  it("carry the source of every bar", () => {
    const bars = shareBars("CRDB");
    expect(bars).toHaveLength(TRADE_DATES.length);
    expect(bars.every(b => b.source_code === "TEI_MARKET_ENGINE" && b.currency_code === "TZS")).toBe(true);
  });
});

describe("the package passes the Recommendation Center's own data controls", () => {
  it.each(TICKERS.map(t => [t]))("%s is complete and consistent", ticker => {
    const handoff = composeShareEvidence(ticker, liquidity)!;
    expect(handoff).not.toBeNull();
    const draft = { ...draftFromHandoff(emptyDraft, handoff), asOf: AS_OF };
    const assessment = assessRecommendationIntegrity(draft, ticker);
    expect(assessment.issues.filter(i => i.severity === "blocking")).toEqual([]);
    expect(assessment.engine).toBe("all");
    expect(assessment.lineage.filter(row => row.present)).toHaveLength(6);
    expect(assessment.lineage.every(row => !row.present || row.status === "match" || row.status === "entered")).toBe(true);
    expect(assessment.needsConfirmation).toBe(false);

    const request = toRequest(listedShareSubject(ticker), draft);
    expect(request.issuer_code).toBe(ticker);
    expect(request.valuation_currency_code).toBe("TZS");
    expect(request.valuation_fair_value_per_share).toBe(companyFigures(ticker)!.fairValue.toFixed(2));
    expect(request.valuation_current_share_price).toBe(String(seriesFor(ticker).at(-1)!.close));
    for (const key of ["financial_quality_source_reference", "dividends_source_reference", "market_trend_source_reference", "liquidity_source_reference", "valuation_source_reference", "valuation_price_source_reference"] as const) {
      expect(request[key]).toMatch(/TEI_MARKET_ENGINE/);
    }
  });

  it("can be scored on the evening of the session", () => {
    const handoff = composeShareEvidence("NMB", liquidity)!;
    const evening = new Date(`${seriesFor("NMB").at(-1)!.tradeDate}T15:45:00Z`);
    const local = new Date(evening.getTime() - evening.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    const draft = { ...draftFromHandoff(emptyDraft, handoff), asOf: local };
    expect(assessRecommendationIntegrity(draft, "NMB").blocking).toEqual([]);
  });

  it("cannot be combined with a real issuer's valuation", () => {
    const sim = composeShareEvidence("NMB", liquidity)!;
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
    expect(result.blocking.map(i => i.code)).toEqual(expect.arrayContaining(["subject_mismatch", "sources_mixed"]));
  });
});

describe("one instrument, one set of inputs, on every screen", () => {
  it.each(TICKERS.map(t => [t]))("%s gets identical figures in the Recommendation Center and Portfolio Studio signals", ticker => {
    const handoff = composeShareEvidence(ticker, liquidity)!;
    const center = toRequest(
      listedShareSubject(ticker),
      { ...draftFromHandoff(emptyDraft, handoff), asOf: AS_OF },
    );
    const studio = signalRequest(ticker)!;
    expect(center.valuation_fair_value_per_share).toBe(studio.valuation_fair_value_per_share);
    expect(center.valuation_current_share_price).toBe(studio.valuation_current_share_price);
    expect(center.return_on_equity_pct).toBe(studio.return_on_equity_pct);
    expect(center.debt_to_equity).toBe(studio.debt_to_equity);
    expect(center.dividend_yield_pct).toBe(studio.dividend_yield_pct);
  });
});

describe("contract fixture for the API", () => {
  // Requests exactly as the Recommendation Center would post them for three listed shares.
  // The API test posts them through the real request model and engine. Regenerate with
  // TEI_UPDATE_FIXTURES=1 npx vitest run share-evidence
  const fixturePath = resolve(__dirname, "../../../../api/tests/fixtures/web_recommendation_requests.json");
  const requests = () =>
    ["NMB", "EABL", "YETU"].map(ticker => {
      const handoff = composeShareEvidence(ticker, liquidity)!;
      const draft = { ...draftFromHandoff(emptyDraft, handoff), asOf: AS_OF };
      return toRequest(listedShareSubject(ticker), draft);
    });
  const serialise = () => JSON.stringify(requests(), null, 2) + "\n";

  it("matches the checked-in file the API test posts", () => {
    if (process.env.TEI_UPDATE_FIXTURES === "1" || !existsSync(fixturePath)) writeFileSync(fixturePath, serialise());
    // Time-zone independent: as_of comes from a local datetime-local string.
    const stored = JSON.parse(readFileSync(fixturePath, "utf8")) as Array<Record<string, string>>;
    const fresh = JSON.parse(serialise()) as Array<Record<string, string>>;
    expect(stored.map(r => ({ ...r, as_of: undefined }))).toEqual(fresh.map(r => ({ ...r, as_of: undefined })));
  });
});
