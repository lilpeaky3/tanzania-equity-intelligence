import { describe, expect, it } from "vitest";

import type { IssuerReportRecord } from "@/features/issuer-reports/issuer-report-api";
import {
  clearEvidence,
  draftFromHandoff,
  draftIssuerCode,
  emptyDraft,
  hasEvidence,
  toRequest,
} from "./recommendation-draft";
import type { RecommendationHandoff } from "./recommendation-handoff";

const report = (issuer: string): IssuerReportRecord => ({
  id: `report-${issuer}`,
  issuer_code: issuer,
  title: `${issuer} FY2026`,
  period_type: "annual",
  period_start: "2026-01-01",
  period_end: "2026-12-31",
  consolidation_scope: "consolidated",
  reporting_currency: "TZS",
  registered_by: "tester",
  registered_at: "2026-12-01T00:00:00.000Z",
});

// Whole-minute timestamps so the local-time round trip is exact in any time zone.
const full: RecommendationHandoff = {
  fairValue: "1234.5678",
  valuationCurrencyCode: "TZS",
  valuationMethod: "DCF",
  valuationIssuerCode: "CRDB",
  valuationSecurityCode: "CRDB",
  valuationSource: "TEI FCFF DCF 1.0.0; input SHA-256 abc",
  valuationObservedAt: "2026-12-15T10:15:00.000Z",
  currentSharePrice: "1000.25",
  priceCurrencyCode: "TZS",
  priceInstrumentCode: "CRDB",
  priceObservedAt: "2026-12-18T14:00:00.000Z",
  priceSourceReference: "TEI rights-filtered close; CRDB; 2026-12-18; DSE",
  priceTrendPct: "6.123456",
  trendInstrumentCode: "CRDB",
  trendObservedAt: "2026-12-18T14:00:00.000Z",
  trendSource: "TEI rights-filtered daily bars; CRDB",
  liquidityZeroTradingRatio: "0.05",
  liquidityAmihud: "0.8123",
  liquidityInstrumentCode: "CRDB",
  liquidityObservedAt: "2026-12-19T07:00:00.000Z",
  liquiditySource: "TEI equity-liquidity 1.0.0; 120 observed sessions",
  qualityRoePct: "18.4",
  qualityDebtToEquity: "0.42",
  qualityIssuerCode: "CRDB",
  qualityObservedAt: "2026-09-30T00:00:00.000Z",
  qualitySource: "FY2026 interim report p.12",
  dividendYieldPct: "4.5",
  dividendsIssuerCode: "CRDB",
  dividendsObservedAt: "2026-09-30T00:00:00.000Z",
  dividendsSource: "FY2026 interim report p.14",
};

const withAsOf = (draft: typeof emptyDraft) => ({ ...draft, asOf: "2026-12-20T10:00" });

describe("handoff to form to API request keeps every value exactly", () => {
  const request = toRequest(report("CRDB"), withAsOf(draftFromHandoff(emptyDraft, full)));

  it("passes numbers as the original strings, never reformatted or rounded", () => {
    expect(request.valuation_fair_value_per_share).toBe("1234.5678");
    expect(request.valuation_current_share_price).toBe("1000.25");
    expect(request.price_trend_pct).toBe("6.123456");
    expect(request.zero_trading_day_ratio).toBe("0.05");
    expect(request.amihud_illiquidity_per_tzs_million).toBe("0.8123");
    expect(request.return_on_equity_pct).toBe("18.4");
    expect(request.debt_to_equity).toBe("0.42");
    expect(request.dividend_yield_pct).toBe("4.5");
  });

  it("passes timestamps through the local-time form unchanged", () => {
    expect(request.valuation_observed_at).toBe("2026-12-15T10:15:00.000Z");
    expect(request.valuation_price_observed_at).toBe("2026-12-18T14:00:00.000Z");
    expect(request.market_trend_observed_at).toBe("2026-12-18T14:00:00.000Z");
    expect(request.liquidity_observed_at).toBe("2026-12-19T07:00:00.000Z");
    expect(request.financial_quality_observed_at).toBe("2026-09-30T00:00:00.000Z");
    expect(request.dividends_observed_at).toBe("2026-09-30T00:00:00.000Z");
  });

  it("passes provenance and the valuation currency", () => {
    expect(request.valuation_currency_code).toBe("TZS");
    expect(request.valuation_source_reference).toBe(full.valuationSource);
    expect(request.valuation_price_source_reference).toBe(full.priceSourceReference);
    expect(request.market_trend_source_reference).toBe(full.trendSource);
    expect(request.liquidity_source_reference).toBe(full.liquiditySource);
    expect(request.issuer_code).toBe("CRDB");
  });

  it("refuses to build a request for a different issuer than the valuation", () => {
    expect(() => toRequest(report("NMB"), withAsOf(draftFromHandoff(emptyDraft, full)))).toThrow(/does not match/);
  });
});

describe("applying handoffs to a draft", () => {
  it("replaces a whole evidence block and never mixes old and new fields", () => {
    const first = draftFromHandoff(emptyDraft, full);
    const second = draftFromHandoff(first, {
      priceTrendPct: "-2",
      trendObservedAt: "2026-12-19T09:00:00.000Z",
      trendSource: "TEI bars; NMB",
      trendInstrumentCode: "NMB",
    });
    expect(second.trend).toBe("-2");
    expect(second.trendInstrumentCode).toBe("NMB");
    expect(second.trendSource).toBe("TEI bars; NMB");
    // blocks that were not part of the new handoff stay as they were
    expect(second.fairValue).toBe(full.fairValue);
    expect(second.liquidityInstrumentCode).toBe("CRDB");
  });

  it("does not carry a subject over from an earlier block that the new handoff lacks", () => {
    const first = draftFromHandoff(emptyDraft, full);
    const second = draftFromHandoff(first, {
      liquidityZeroTradingRatio: "0.2",
      liquidityAmihud: "1.5",
      liquidityObservedAt: "2026-12-19T07:00:00.000Z",
      liquiditySource: "TEI equity-liquidity 1.0.0; unlabelled",
    });
    expect(second.zeroTradingRatio).toBe("0.2");
    expect(second.liquidityInstrumentCode).toBe("");
  });

  it("resets a previous confirmation whenever new evidence arrives", () => {
    const confirmed = { ...draftFromHandoff(emptyDraft, full), confirmUnlabelled: "yes" };
    expect(draftFromHandoff(confirmed, { priceTrendPct: "1", trendObservedAt: "2026-12-19T09:00:00.000Z", trendSource: "x" }).confirmUnlabelled).toBe("");
    expect(draftFromHandoff(confirmed, {}).confirmUnlabelled).toBe("yes");
  });

  it("binds the draft to the valuation's issuer", () => {
    const draft = draftFromHandoff(emptyDraft, full);
    expect(draftIssuerCode(draft)).toBe("CRDB");
    expect(hasEvidence(draft)).toBe(true);
  });
});

describe("clearing evidence when the issuer changes", () => {
  it("removes every evidence field and keeps only the as-of time", () => {
    const draft = withAsOf(draftFromHandoff(emptyDraft, full));
    const cleared = clearEvidence(draft);
    expect(cleared.asOf).toBe("2026-12-20T10:00");
    expect(hasEvidence(cleared)).toBe(false);
    expect(draftIssuerCode(cleared)).toBe("");
    expect({ ...cleared, asOf: "" }).toEqual(emptyDraft);
  });
});
