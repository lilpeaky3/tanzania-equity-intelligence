import { describe, expect, it } from "vitest";

import { emptyDraft, type Draft } from "./recommendation-draft";
import { assessRecommendationIntegrity } from "./recommendation-integrity";

const AS_OF = "2026-12-20T10:00";

/** A complete, internally consistent real-data draft for CRDB. */
const real: Draft = {
  ...emptyDraft,
  asOf: AS_OF,
  evidenceIssuerCode: "CRDB",
  valuationMethod: "DCF",
  valuationIssuerCode: "CRDB",
  valuationSecurityCode: "CRDB",
  fairValue: "1200",
  currencyCode: "TZS",
  valuationDate: "2026-12-15T09:00",
  valuationSource: "TEI FCFF DCF 1.0.0; input SHA-256 aaa",
  currentSharePrice: "1000",
  priceCurrencyCode: "TZS",
  priceInstrumentCode: "CRDB",
  priceObservedAt: "2026-12-18T17:00",
  priceSourceReference: "TEI rights-filtered close; CRDB; 2026-12-18; DSE",
  roe: "18",
  debtToEquity: "0.4",
  qualityDate: "2026-09-30T00:00",
  qualitySource: "FY2026 interim report p.12",
  dividendYield: "4.5",
  dividendsDate: "2026-09-30T00:00",
  dividendsSource: "FY2026 interim report p.14",
  trend: "6.2",
  trendInstrumentCode: "CRDB",
  trendDate: "2026-12-18T17:00",
  trendSource: "TEI rights-filtered daily bars; CRDB; sources DSE",
  zeroTradingRatio: "0.05",
  amihud: "0.8",
  liquidityInstrumentCode: "CRDB",
  liquidityDate: "2026-12-19T10:00",
  liquiditySource: "TEI equity-liquidity 1.0.0; 120 observed sessions",
};

const codes = (draft: Draft, issuer = "CRDB") =>
  assessRecommendationIntegrity(draft, issuer).issues.map(item => item.code);

describe("a consistent real-data draft", () => {
  it("can be scored with no issues", () => {
    const result = assessRecommendationIntegrity(real, "CRDB");
    expect(result.issues).toEqual([]);
    expect(result.canScore).toBe(true);
    expect(result.synthetic).toBe("none");
    expect(result.lineage.filter(row => row.present)).toHaveLength(6);
    expect(result.lineage.find(row => row.category === "trend")?.status).toBe("match");
  });
});

describe("subject consistency", () => {
  it("blocks a DCF for one issuer used for another", () => {
    expect(codes(real, "NMB")).toContain("valuation_issuer_mismatch");
  });

  it("blocks a real issuer's DCF divided by another instrument's price (the SYNTH01 default)", () => {
    const mixed = { ...real, priceInstrumentCode: "SYNTH01", priceSourceReference: "TEI rights-filtered close; SYNTH01; 2026-12-18; TEI_SYNTHETIC_DEMO" };
    const result = assessRecommendationIntegrity(mixed, "CRDB");
    expect(result.canScore).toBe(false);
    expect(result.issues.map(item => item.code)).toEqual(expect.arrayContaining(["subject_mismatch", "synthetic_mixed"]));
  });

  it("blocks trend or liquidity measured for another instrument", () => {
    expect(codes({ ...real, trendInstrumentCode: "NMB" })).toContain("subject_mismatch");
    expect(codes({ ...real, liquidityInstrumentCode: "NMB" })).toContain("subject_mismatch");
  });

  it("accepts the valuation security code as the same subject", () => {
    const withSecurity = { ...real, valuationSecurityCode: "CRDB-A", priceInstrumentCode: "CRDB-A", trendInstrumentCode: "CRDB-A", liquidityInstrumentCode: "CRDB-A" };
    expect(assessRecommendationIntegrity(withSecurity, "CRDB").canScore).toBe(true);
  });

  it("requires explicit confirmation for market inputs with no recorded instrument", () => {
    const unlabelled = { ...real, liquidityInstrumentCode: "", trendInstrumentCode: "" };
    const blocked = assessRecommendationIntegrity(unlabelled, "CRDB");
    expect(blocked.needsConfirmation).toBe(true);
    expect(blocked.canScore).toBe(false);
    const confirmed = assessRecommendationIntegrity({ ...unlabelled, confirmUnlabelled: "yes" }, "CRDB");
    expect(confirmed.canScore).toBe(true);
    expect(confirmed.warnings.map(item => item.code)).toContain("unconfirmed_subject");
  });

  it("does not need confirmation for values the user typed for the selected issuer", () => {
    const typed = { ...real, qualityIssuerCode: "", dividendsIssuerCode: "" };
    const result = assessRecommendationIntegrity(typed, "CRDB");
    expect(result.needsConfirmation).toBe(false);
    expect(result.lineage.find(row => row.category === "quality")?.status).toBe("entered");
    expect(result.canScore).toBe(true);
  });

  it("blocks evidence prepared for another issuer even without a DCF", () => {
    const manual = { ...real, fairValue: "", valuationUpside: "10", valuationIssuerCode: "", valuationSecurityCode: "", currentSharePrice: "", priceInstrumentCode: "", evidenceIssuerCode: "NMB", trendInstrumentCode: "CRDB", liquidityInstrumentCode: "CRDB" };
    expect(codes(manual, "CRDB")).toContain("evidence_for_other_issuer");
  });
});

describe("currency, timing and freshness", () => {
  it("blocks a valuation and price in different currencies", () => {
    expect(codes({ ...real, priceCurrencyCode: "USD" })).toContain("currency_mismatch");
  });

  it("warns, but does not block, when the price currency was not recorded", () => {
    const result = assessRecommendationIntegrity({ ...real, priceCurrencyCode: "" }, "CRDB");
    expect(result.canScore).toBe(true);
    expect(result.warnings.map(item => item.code)).toContain("price_currency_missing");
  });

  it("blocks evidence dated after the as-of time and names the category", () => {
    const result = assessRecommendationIntegrity({ ...real, trendDate: "2026-12-21T09:00" }, "CRDB");
    const issue = result.blocking.find(item => item.code === "observed_after_as_of");
    expect(issue?.category).toBe("trend");
  });

  it("flags stale evidence without blocking", () => {
    const result = assessRecommendationIntegrity({ ...real, priceObservedAt: "2026-10-01T17:00", trendDate: "2026-10-01T17:00" }, "CRDB");
    expect(result.canScore).toBe(true);
    expect(result.warnings.filter(item => item.code === "stale_evidence").map(item => item.category)).toEqual(expect.arrayContaining(["price", "trend"]));
  });
});

describe("synthetic simulation data", () => {
  const sim: Draft = {
    ...real,
    evidenceIssuerCode: "SYNTH01",
    valuationMethod: "SIMULATED",
    valuationIssuerCode: "SYNTH01",
    valuationSecurityCode: "SYNTH01",
    valuationSource: "TEI_SYNTHETIC_DEMO simulated fair value; SYNTH01",
    priceInstrumentCode: "SYNTH01",
    priceSourceReference: "TEI rights-filtered close; SYNTH01; TEI_SYNTHETIC_DEMO",
    qualityIssuerCode: "SYNTH01",
    qualitySource: "TEI_SYNTHETIC_DEMO simulated fundamentals; SYNTH01",
    dividendsIssuerCode: "SYNTH01",
    dividendsSource: "TEI_SYNTHETIC_DEMO simulated fundamentals; SYNTH01",
    trendInstrumentCode: "SYNTH01",
    trendSource: "TEI rights-filtered daily bars; SYNTH01; sources TEI_SYNTHETIC_DEMO",
    liquidityInstrumentCode: "SYNTH01",
    liquiditySource: "TEI equity-liquidity 1.0.0; SYNTH01; TEI_SYNTHETIC_DEMO",
  };

  it("is allowed on its own and identified as a simulation", () => {
    const result = assessRecommendationIntegrity(sim, "SYNTH01");
    expect(result.canScore).toBe(true);
    expect(result.synthetic).toBe("all");
  });

  it("is never combined with real evidence in either direction", () => {
    const realQualityInSim = { ...sim, qualityIssuerCode: "SYNTH01", qualitySource: "FY2026 interim report p.12" };
    const result = assessRecommendationIntegrity(realQualityInSim, "SYNTH01");
    expect(result.synthetic).toBe("mixed");
    expect(result.canScore).toBe(false);
  });
});

describe("sample (fictional) values", () => {
  it("blocks a DCF run on the built-in sample values", () => {
    const sample = {
      ...real,
      valuationIssuerCode: "SAMPLE_CO",
      valuationSecurityCode: "SAMPLE",
      valuationSource: "TEI FCFF DCF 1.0.0; Illustrative sample inputs only — fictional values, not issuer or DSE data. Replace with verified sources.",
    };
    const result = assessRecommendationIntegrity(sample, "SAMPLE_CO");
    expect(result.canScore).toBe(false);
    expect(result.blocking.map(item => item.code)).toContain("sample_data");
    expect(result.blocking.find(item => item.code === "sample_data")?.category).toBe("valuation");
  });

  it("blocks liquidity measured on the liquidity workspace's sample sessions", () => {
    const result = assessRecommendationIntegrity(
      { ...real, liquiditySource: `${real.liquiditySource}; Illustrative sample inputs only — fictional values, not issuer or DSE data` },
      "CRDB",
    );
    expect(result.canScore).toBe(false);
    expect(result.blocking.find(item => item.code === "sample_data")?.category).toBe("liquidity");
  });

  it("does not trigger on ordinary evidence", () => {
    expect(codes(real)).not.toContain("sample_data");
  });
});
