import { describe, expect, it } from "vitest";
import { FIRST_TRADE_DATE, LAST_TRADE_DATE, MARKET_SOURCE, TICKERS, isListedShare } from "./market-data";
import { exactWeights, returnsCsv, seriesFor } from "./market-data";
import {
  buyAtClose, signalFigures, latestQuote, quoteOn,
  riskBasket, modelPortfolio, signalRequest,
} from "./portfolio-prices";

const ids = () => { let n = 0; return () => `id-${n++}`; };

describe("market quotes", () => {
  it("uses the close on the date, or the last trading day before it", () => {
    const row = seriesFor("TBL")[10];
    expect(quoteOn("TBL", row.tradeDate)).toEqual({ date: row.tradeDate, close: row.close });
    const saturday = "2026-03-07";
    expect(quoteOn("TBL", saturday)?.date).toBe("2026-03-06");
    expect(quoteOn("TBL", "2025-11-30")).toBeNull();
    expect(latestQuote("TBL")?.date).toBe(LAST_TRADE_DATE);
  });
});

describe("buyAtClose", () => {
  it("creates a tagged BUY at the market close", () => {
    const result = buyAtClose({ portfolio: " Test ", ticker: "TBL", date: "2026-03-07", quantity: 10, id: "x" });
    if ("error" in result) throw new Error(result.error);
    expect(result.transaction).toMatchObject({ portfolio: "Test", kind: "BUY", assetId: "TBL", quantity: 10, price: result.quote.close, sourceCode: MARKET_SOURCE });
  });

  it("writes today's code for a code from an earlier version", () => {
    const result = buyAtClose({ portfolio: "Legacy", ticker: "SYNTH01", date: "2026-03-02", quantity: 3, id: "legacy-buy" });
    if ("error" in result) throw new Error(result.error);
    expect(result.transaction.assetId).toBe("NMB");
    expect(result.transaction.sourceCode).toBe(MARKET_SOURCE);
  });

  it("rejects unlisted codes, bad quantities and dates without prices", () => {
    const base = { portfolio: "P", ticker: "TBL", date: "2026-03-02", quantity: 5, id: "x" };
    expect("error" in buyAtClose({ ...base, ticker: "NOPE" })).toBe(true);
    expect("error" in buyAtClose({ ...base, quantity: 1.5 })).toBe(true);
    expect("error" in buyAtClose({ ...base, quantity: 0 })).toBe(true);
    expect("error" in buyAtClose({ ...base, date: "2025-01-01" })).toBe(true);
    expect("error" in buyAtClose({ ...base, date: "2027-01-01" })).toBe(true);
    expect("error" in buyAtClose({ ...base, portfolio: "  " })).toBe(true);
  });
});

describe("model portfolio", () => {
  it("is tagged, never oversells and prices every instrument", () => {
    const { transactions, prices } = modelPortfolio("Sample", ids());
    expect(transactions.length).toBeGreaterThan(10);
    expect(transactions.every((t) => t.sourceCode === MARKET_SOURCE && isListedShare(t.assetId))).toBe(true);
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
    for (const ticker of TICKERS) {
      // A share that did not trade has no liquidity evidence, and none is made up for it.
      if (!seriesFor(ticker).slice(-60).some((row) => row.volume > 0)) {
        expect(signalRequest(ticker)?.amihud_illiquidity_per_tzs_million).toBeUndefined();
        continue;
      }
      const request = signalRequest(ticker);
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
      expect(r.valuation_source_reference).toContain(MARKET_SOURCE);
    }
  });

  it("omits trend and liquidity when there is too little history", () => {
    const request = signalRequest("NMB", FIRST_TRADE_DATE)!;
    expect(request.price_trend_pct).toBeUndefined();
    expect(request.amihud_illiquidity_per_tzs_million).toBeUndefined();
  });

  it("gives each share its own figures", () => {
    expect(signalFigures("EABL")).toEqual(signalFigures("EABL"));
    expect(new Set(TICKERS.map((t) => signalFigures(t)!.roePct)).size).toBeGreaterThan(10);
    expect(signalFigures("NOPE")).toBeNull();
  });
});

describe("risk export", () => {
  it("exports today's codes", () => {
    const basket = riskBasket([{ assetId: "SYNTH01", weightPercent: 100 }]);
    expect(basket).toEqual([{ ticker: "NMB", weight: 100 }]);
  });

  it("keeps listed shares only and writes weights that sum to exactly 1", () => {
    const basket = riskBasket([
      { assetId: "NMB", weightPercent: 60 }, { assetId: "OWN-HOUSE", weightPercent: 20 },
      { assetId: "CRDB", weightPercent: 20 }, { assetId: "TBL", weightPercent: null },
    ]);
    expect(basket.map((b) => b.ticker)).toEqual(["NMB", "CRDB"]);
    const weights = exactWeights(basket.map((b) => b.weight));
    expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    const lines = returnsCsv(basket.map((b) => b.ticker), weights).split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[1].startsWith("NMB,0.750000,")).toBe(true);
    expect(lines[0].split(",")).toHaveLength(lines[1].split(",").length);
  });
});
