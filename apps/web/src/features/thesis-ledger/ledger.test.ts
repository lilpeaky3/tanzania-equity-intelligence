import { describe, expect, it } from "vitest";
import { calculateLedgerMetrics } from "./ledger";
import type { InvestmentThesis } from "./types";
import { validateEvidence, validatePrediction, validateThesisDraft } from "./validation";

describe("thesis ledger domain helpers", () => {
  it("starts at zero and reports separate accountability metrics", () => {
    expect(calculateLedgerMetrics([])).toMatchObject({ activeTheses: 0, pendingPredictions: 0, hitRate: null });
    const thesis = { status: "Active", evidence: [{ classification: "Neutral" }], predictions: [{ outcome: "Pending" }] } as unknown as InvestmentThesis;
    const metrics = calculateLedgerMetrics([thesis]);
    expect(metrics.activeTheses).toBe(1);
    expect(metrics.pendingPredictions).toBe(1);
    expect(metrics.evaluatedPredictions).toBe(0);
    expect(metrics.hitRate).toBeNull();
    expect(metrics.supportingEvidence).toBe(0);
    expect(metrics.contradictingEvidence).toBe(0);
  });

  it("requires thesis identity and core narrative fields", () => {
    const result = validateThesisDraft({
      companyId: "",
      instrument: "",
      currency: "tzs",
      title: "",
      bullCase: "",
      bearCase: "",
      rationale: "",
      horizon: "",
      assumptions: "",
      risksAndCatalysts: "",
      status: "Draft",
      author: "",
    });
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(3);
  });

  it("requires evidence source location or reference", () => {
    const result = validateEvidence({
      description: "A sourced observation",
      sourceName: "Issuer report",
      sourceUrl: "",
      sourceReference: "",
      classification: "Neutral",
      commentary: "Commentary",
    });
    expect(result.valid).toBe(false);
  });

  it("rejects non-finite prediction targets", () => {
    const result = validatePrediction({
      statement: "Metric improvement",
      metric: "Gross margin",
      unit: "percentage points",
      targetValue: "Infinity",
      evaluationDate: "2026-12-31",
    });
    expect(result.valid).toBe(false);
  });
});
