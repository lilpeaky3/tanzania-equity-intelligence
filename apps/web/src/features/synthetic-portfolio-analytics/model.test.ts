import { describe, expect, it } from "vitest";
import { buildPortfolioAnalytics, holdingsFromTransactions, makeEqualWeightSample } from "./model";

describe("synthetic portfolio analytics", () => {
  it("builds a full risk and performance dataset from aligned synthetic series", () => {
    const result = buildPortfolioAnalytics(makeEqualWeightSample());
    expect(result).not.toBeNull();
    expect(result?.holdings).toHaveLength(6);
    expect(result?.portfolioReturns).toHaveLength(249);
    expect(result?.indexedPerformance).toHaveLength(250);
    expect(result?.correlations).toHaveLength(6);
    expect(result?.frontier.length).toBeGreaterThan(1000);
    expect(result?.efficientFrontier.length).toBeGreaterThan(0);
    expect(result?.sourceCode).toBe("TEI_SYNTHETIC_DEMO");
    expect(result?.holdings.reduce((sum, holding) => sum + holding.weight, 0)).toBeCloseTo(1, 10);
  });

  it("keeps the correlation matrix symmetric with unit diagonal", () => {
    const result = buildPortfolioAnalytics(makeEqualWeightSample());
    expect(result).not.toBeNull();
    for (let row = 0; row < 6; row += 1) {
      expect(result?.correlations[row][row]).toBeCloseTo(1, 8);
      for (let column = 0; column < 6; column += 1) {
        expect(result?.correlations[row][column]).toBeCloseTo(result?.correlations[column][row] ?? 0, 8);
      }
    }
  });

  it("uses only positive synthetic holdings from the selected saved portfolio", () => {
    const holdings = holdingsFromTransactions([
      { portfolio: "Main portfolio", kind: "BUY", assetId: "NMB-SIM", quantity: 10 },
      { portfolio: "Main portfolio", kind: "SELL", assetId: "NMB-SIM", quantity: 2 },
      { portfolio: "Main portfolio", kind: "BUY", assetId: "CRDB-SIM", quantity: 4 },
      { portfolio: "Other", kind: "BUY", assetId: "TBL-SIM", quantity: 20 },
      { portfolio: "Main portfolio", kind: "BUY", assetId: "TBL", quantity: 100 },
      { portfolio: "Main portfolio", kind: "BUY", assetId: "VODA-SIM", quantity: -1 },
    ]);
    expect(holdings).toEqual([
      { ticker: "NMB-SIM", shares: 8 },
      { ticker: "CRDB-SIM", shares: 4 },
    ]);
  });

  it("migrates legacy saved sandbox IDs to issuer-first identities", () => {
    const holdings = holdingsFromTransactions([
      { portfolio: "Main portfolio", kind: "BUY", assetId: "SYNTH01", quantity: 10 },
      { portfolio: "Main portfolio", kind: "SELL", assetId: "NMB-SIM", quantity: 2 },
      { portfolio: "Main portfolio", kind: "BUY", assetId: "SYNTH02", quantity: 4 },
    ]);
    expect(holdings).toEqual([
      { ticker: "NMB-SIM", shares: 8 },
      { ticker: "CRDB-SIM", shares: 4 },
    ]);
  });

  it("normalizes legacy analytics inputs and combines duplicate aliases", () => {
    const result = buildPortfolioAnalytics([
      { ticker: "SYNTH01", shares: 50 },
      { ticker: "NMB-SIM", shares: 50 },
      { ticker: "SYNTH02", shares: 100 },
    ]);
    expect(result?.holdings.map((holding) => holding.ticker)).toEqual(["NMB-SIM", "CRDB-SIM"]);
    expect(result?.holdings.map((holding) => holding.shares)).toEqual([100, 100]);
  });

  it("uses the configured annual risk-free rate in Sharpe calculations", () => {
    const fivePercent = buildPortfolioAnalytics(makeEqualWeightSample(), 1800, 0.05);
    const tenPercent = buildPortfolioAnalytics(makeEqualWeightSample(), 1800, 0.10);
    expect(fivePercent?.riskFreeRateAnnual).toBe(0.05);
    expect(tenPercent?.riskFreeRateAnnual).toBe(0.10);
    expect((fivePercent?.sharpe ?? 0) - (tenPercent?.sharpe ?? 0))
      .toBeCloseTo(0.05 / (fivePercent?.volatility ?? 1), 8);
  });

  it("rejects an invalid annual risk-free rate", () => {
    expect(() => buildPortfolioAnalytics(makeEqualWeightSample(), 1800, 1.01))
      .toThrow("between -100% and 100%");
  });

  it("returns null when fewer than two eligible synthetic instruments are held", () => {
    expect(buildPortfolioAnalytics([{ ticker: "NMB-SIM", shares: 1 }])).toBeNull();
  });
});
