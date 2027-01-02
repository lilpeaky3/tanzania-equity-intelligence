import { describe, expect, it } from "vitest";

import type { IssuerReportRecord } from "@/features/issuer-reports/issuer-report-api";
import { draftFromHandoff, emptyDraft, type Draft } from "./recommendation-draft";
import type { RecommendationHandoff } from "./recommendation-handoff";
import { prepareSubmission } from "./recommendation-submission";

const report: IssuerReportRecord = {
  id: "report-CRDB",
  issuer_code: "CRDB",
  title: "CRDB FY2026",
  period_type: "annual",
  period_start: "2026-01-01",
  period_end: "2026-12-31",
  consolidation_scope: "consolidated",
  reporting_currency: "TZS",
  registered_by: "tester",
  registered_at: "2026-12-01T00:00:00.000Z",
};

const handoff: RecommendationHandoff = {
  fairValue: "1200",
  valuationCurrencyCode: "TZS",
  valuationMethod: "DCF",
  valuationIssuerCode: "CRDB",
  valuationSecurityCode: "CRDB",
  valuationSource: "TEI FCFF DCF 1.0.0",
  valuationObservedAt: "2026-12-15T10:15:00.000Z",
  currentSharePrice: "1000",
  priceCurrencyCode: "TZS",
  priceInstrumentCode: "CRDB",
  priceObservedAt: "2026-12-18T14:00:00.000Z",
  priceSourceReference: "TEI close; CRDB; DSE",
};
const draftOf = (extra: Partial<Draft> = {}, source: RecommendationHandoff = handoff): Draft => ({
  ...draftFromHandoff(emptyDraft, source),
  asOf: "2026-12-20T10:00",
  ...extra,
});

describe("prepareSubmission", () => {
  it("returns the request and no problems for consistent evidence", () => {
    const result = prepareSubmission(report, draftOf());
    expect(result.problems).toEqual([]);
    expect(result.request?.issuer_code).toBe("CRDB");
  });

  it("still allows an empty form, so the engine can answer INSUFFICIENT DATA", () => {
    const result = prepareSubmission(report, { ...emptyDraft, asOf: "2026-12-20T10:00" });
    expect(result.problems).toEqual([]);
    expect(result.request).not.toBeNull();
  });

  it("asks for an issuer report when none is selected", () => {
    const result = prepareSubmission(undefined, draftOf());
    expect(result.request).toBeNull();
    expect(result.problems).toEqual(["Select an authorized issuer report."]);
  });

  it("explains a DCF that arrived without a price, once and helpfully", () => {
    const result = prepareSubmission(report, draftOf({}, { ...handoff, currentSharePrice: undefined, priceObservedAt: undefined, priceSourceReference: undefined }));
    expect(result.request).toBeNull();
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]).toMatch(/current share price/i);
    expect(result.problems[0]).toMatch(/Market Intelligence/);
  });

  it("reports every data-control problem at once, not just the first", () => {
    const mixed = draftOf({}, {
      ...handoff,
      priceInstrumentCode: "SYNTH01",
      priceSourceReference: "TEI close; SYNTH01; TEI_SYNTHETIC_DEMO",
      priceCurrencyCode: "USD",
    });
    const result = prepareSubmission(report, mixed);
    expect(result.request).toBeNull();
    expect(result.problems.length).toBeGreaterThanOrEqual(3);
    expect(result.problems.join(" ")).toMatch(/SYNTH01/);
    expect(result.problems.join(" ")).toMatch(/currency|USD/i);
    expect(result.problems.join(" ")).toMatch(/market engine figures/i);
  });

  it("requires the as-of time", () => {
    const result = prepareSubmission(report, draftOf({ asOf: "" }));
    expect(result.request).toBeNull();
    expect(result.problems.join(" ")).toMatch(/as-of/i);
  });

  it("names a half-completed category instead of failing silently", () => {
    const result = prepareSubmission(report, draftOf({ roe: "12", debtToEquity: "" }));
    expect(result.request).toBeNull();
    expect(result.problems.join(" ")).toMatch(/financial quality/i);
  });
});
