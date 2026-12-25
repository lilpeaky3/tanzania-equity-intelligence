import { describe, expect, it } from "vitest";
import { SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE, SANDBOX_SOURCE_CODE, SANDBOX_TICKERS } from "./synthetic-market-constants";
import { exactWeights, returnsCsv, seriesFor } from "./synthetic-market-data";
import {
  isSandboxAsset, sandboxBuy, sandboxFundamentals, sandboxLatestQuote, sandboxQuote,
  sandboxRiskBasket, sandboxSamplePortfolio, sandboxSignalRequest,
} from "./sandbox-portfolio";

const ids = () => { let n = 0; return () => `id-${n++}`; };

describe("sandbox quotes", () => {
  it("uses the close on the date, or the last trading day before it", () => {
    const row = seriesFor("TBL-SIM")[10];
    expect(sandboxQuote("TBL-SIM", row.tradeDate)).toEqual({ date: row.tradeDate, close: row.close });
    const saturday = "2026-03-07";
    expect(sandboxQuote("TBL-SIM", saturday)?.date).toBe("2026-03-06");
    expect(sandboxQuote("TBL-SIM", "2025-12-31")).toBeNull();
    expect(sandboxLatestQuote("TBL-SIM")?.date).toBe(SANDBOX_LAST_DATE);
  });
});

describe("sandboxBuy", () => {
  it("creates a tagged BUY at the sandbox close", () => {
    const result = sandboxBuy({ portfolio: " Test ", ticker: "TBL-SIM", date: "2026-03-07", quantity: 10, id: "x" });
    if ("error" in result) throw new Error(result.error);
    expect(result.transaction).toMatchObject({ portfolio: "Test", kind: "BUY", assetId: "TBL-SIM", quantity: 10, price: result.quote.close, sourceCode: SANDBOX_SOURCE_CODE });
  });

  it("writes canonical issuer-first IDs when called with a legacy alias", () => {
    const result = sandboxBuy({ portfolio: "Legacy", ticker: "SYNTH01", date: "2026-03-02", quantity: 3, id: "legacy-buy" });
    if ("error" in result) throw new Error(result.error);
    expect(result.transaction.assetId).toBe("NMB-SIM");
    expect(result.transaction.sourceCode).toBe(SANDBOX_SOURCE_CODE);
  });

  it("rejects non-sandbox tickers, bad quantities and out-of-window dates", () => {
    const base = { portfolio: "P", ticker: "TBL-SIM", date: "2026-03-02", quantity: 5, id: "x" };
    expect("error" in sandboxBuy({ ...base, ticker: "NMB" })).toBe(true);
    expect("error" in sandboxBuy({ ...base, quantity: 1.5 })).toBe(true);
    expect("error" in sandboxBuy({ ...base, quantity: 0 })).toBe(true);
    expect("error" in sandboxBuy({ ...base, date: "2025-01-01" })).toBe(true);
    expect("error" in sandboxBuy({ ...base, date: "2027-01-01" })).toBe(true);
    expect("error" in sandboxBuy({ ...base, portfolio: "  " })).toBe(true);
  });
});

describe("sample portfolio", () => {
  it("is tagged, never oversells and prices every instrument", () => {
    const { transactions, prices } = sandboxSamplePortfolio("Sample", ids());
    expect(transactions.length).toBeGreaterThan(10);
    expect(transactions.every((t) => t.sourceCode === SANDBOX_SOURCE_CODE && isSandboxAsset(t.assetId))).toBe(true);
    expect(new Set(transactions.map((t) => t.kind))).toEqual(new Set(["BUY", "SELL", "DIVIDEND"]));
    const held = new Map<string, number>();
    for (const t of transactions) {
      const delta = t.kind === "BUY" ? t.quantity : t.kind === "SELL" ? -t.quantity : 0;
      held.set(t.assetId, (held.get(t.assetId) ?? 0) + delta);
      expect(held.get(t.assetId)).toBeGreaterThanOrEqual(0);
    }
    expect(prices.map((p) => p.assetId).sort()).toEqual([...held.keys()].sort());
    expect(transactions.map((t) => t.date)).toEqual([...transactions.map((t) => t.date)].sort());
  });
});

describe("signal requests", () => {
  it("covers every pillar with sourced, timestamped, in-order evidence", () => {
    for (const ticker of SANDBOX_TICKERS) {
      const request = sandboxSignalRequest(ticker);
      expect(request).not.toBeNull();
      const r = request!;
      expect(r.issuer_code).toBe(ticker);
      expect(Number(r.valuation_fair_value_per_share)).toBeGreaterThan(0);
      for (const field of ["price_trend_pct", "zero_trading_day_ratio", "amihud_illiquidity_per_tzs_million", "return_on_equity_pct", "dividend_yield_pct"] as const) {
        expect(r[field], `${ticker} ${field}`).toBeTruthy();
      }
      for (const at of [r.valuation_observed_at, r.market_trend_observed_at, r.liquidity_observed_at, r.financial_quality_observed_at, r.dividends_observed_at, r.valuation_price_observed_at]) {
        expect(Date.parse(at!)).toBeLessThanOrEqual(Date.parse(r.as_of));
      }
      expect(r.valuation_source_reference).toContain("synthetic");
    }
  });

  it("omits trend and liquidity when there is too little history", () => {
    const request = sandboxSignalRequest("NMB-SIM", SANDBOX_FIRST_DATE)!;
    expect(request.price_trend_pct).toBeUndefined();
    expect(request.amihud_illiquidity_per_tzs_million).toBeUndefined();
  });

  it("gives deterministic, varied fundamentals", () => {
    expect(sandboxFundamentals("EABL-SIM")).toEqual(sandboxFundamentals("EABL-SIM"));
    expect(new Set(SANDBOX_TICKERS.map((t) => sandboxFundamentals(t)!.roePct)).size).toBeGreaterThan(10);
    expect(sandboxFundamentals("NOPE")).toBeNull();
  });
});

describe("risk export", () => {
  it("exports canonical IDs for legacy aliases", () => {
    const basket = sandboxRiskBasket([{ assetId: "SYNTH01", weightPercent: 100 }]);
    expect(basket).toEqual([{ ticker: "NMB-SIM", weight: 100 }]);
  });

  it("keeps sandbox holdings only and writes weights that sum to exactly 1", () => {
    const basket = sandboxRiskBasket([
      { assetId: "NMB-SIM", weightPercent: 60 }, { assetId: "NMB", weightPercent: 20 },
      { assetId: "CRDB-SIM", weightPercent: 20 }, { assetId: "TBL-SIM", weightPercent: null },
    ]);
    expect(basket.map((b) => b.ticker)).toEqual(["NMB-SIM", "CRDB-SIM"]);
    const weights = exactWeights(basket.map((b) => b.weight));
    expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    const lines = returnsCsv(basket.map((b) => b.ticker), weights).split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[1].startsWith("NMB-SIM,0.750000,")).toBe(true);
    expect(lines[0].split(",")).toHaveLength(lines[1].split(",").length);
  });
});
