import { describe, expect, it } from "vitest";
import { SANDBOX_TICKERS, seriesFor } from "@/features/market-data-sandbox/synthetic-market-data";
import { backtest, companyCheck, equalWeightIndex, forecast, marketMap, squarify } from "./model";

const PICKS = SANDBOX_TICKERS.slice(0, 4);

describe("market map", () => {
  it("measures the change over the chosen number of sessions", () => {
    const rows = seriesFor(PICKS[0]);
    const item = marketMap("1 week").find((entry) => entry.ticker === PICKS[0])!;
    expect(item.change).toBeCloseTo(rows[rows.length - 1].close / rows[rows.length - 6].close - 1, 12);
  });

  it("fills the box exactly, in proportion to turnover, without leaving it", () => {
    const items = marketMap("1 day");
    const tiles = squarify(items, 900, 420);
    const total = items.reduce((sum, item) => sum + item.size, 0);
    expect(tiles).toHaveLength(SANDBOX_TICKERS.length);
    expect(tiles.reduce((sum, tile) => sum + tile.width * tile.height, 0)).toBeCloseTo(900 * 420, 3);
    for (const tile of tiles) {
      expect((tile.width * tile.height) / (900 * 420)).toBeCloseTo(tile.size / total, 9);
      expect(tile.x + tile.width).toBeLessThanOrEqual(900.001);
      expect(tile.y + tile.height).toBeLessThanOrEqual(420.001);
    }
  });

  it("returns nothing for an empty box", () => {
    expect(squarify(marketMap("1 day"), 0, 100)).toEqual([]);
  });
});

describe("company check", () => {
  it("scores five areas from three rules each, and harder rules never pass alone", () => {
    for (const ticker of SANDBOX_TICKERS) {
      const areas = companyCheck(ticker)!;
      expect(areas.map((area) => area.name)).toEqual(["Value", "Profit", "Debt", "Income", "Stability"]);
      for (const area of areas) expect(area.score).toBe(area.checks.filter((check) => check.passed).length);
      for (const area of areas.slice(0, 4)) {
        const passes = area.checks.map((check) => Number(check.passed));
        expect(passes).toEqual([...passes].sort((a, b) => b - a));
      }
    }
  });

  it("has no answer for an unknown share", () => expect(companyCheck("NOT-A-SHARE")).toBeNull());
});

describe("backtest", () => {
  it("matches a hand calculation for a lump sum in one share", () => {
    const rows = seriesFor(PICKS[0]);
    const result = backtest([PICKS[0]], 1_000_000, 0)!;
    expect(result.value[result.value.length - 1]).toBeCloseTo((1_000_000 * rows[rows.length - 1].close) / rows[0].close, 4);
  });

  it("equals the market when every share is held, and counts each monthly payment once", () => {
    const result = backtest(SANDBOX_TICKERS, 500_000, 50_000)!;
    const last = result.value.length - 1;
    const months = new Set(result.dates.map((date) => date.slice(0, 7))).size;
    expect(result.value[last]).toBeCloseTo(result.market[last], 4);
    expect(result.paidIn[last]).toBe(500_000 + 50_000 * (months - 1));
  });

  it("refuses an empty selection or no money", () => {
    expect(backtest([], 1000, 0)).toBeNull();
    expect(backtest(PICKS, 0, 0)).toBeNull();
    expect(equalWeightIndex([])).toEqual([]);
  });
});

describe("forecast", () => {
  const input = { years: 5, lumpSum: 1_000_000, monthly: 0, annualReturn: 0.1 };

  it("is repeatable and keeps its bands in order", () => {
    const a = forecast(PICKS, input)!;
    expect(forecast(PICKS, input)).toEqual(a);
    a.months.forEach((month) => {
      expect(a.low[month]).toBeLessThanOrEqual(a.middle[month]);
      expect(a.middle[month]).toBeLessThanOrEqual(a.high[month]);
    });
  });

  it("centres the middle path on the assumed return, not on one year of history", () => {
    const result = forecast(PICKS, { ...input, paths: 4000 })!;
    expect(result.middle[60] / (1_000_000 * 1.1 ** 5)).toBeGreaterThan(0.95);
    expect(result.middle[60] / (1_000_000 * 1.1 ** 5)).toBeLessThan(1.05);
  });

  it("shows more chance of loss when the assumed return is lower", () => {
    expect(forecast(PICKS, { ...input, annualReturn: -0.05 })!.chanceOfLoss).toBeGreaterThan(forecast(PICKS, { ...input, annualReturn: 0.15 })!.chanceOfLoss);
  });

  it("rejects impossible inputs", () => {
    expect(forecast(PICKS, { ...input, years: 0 })).toBeNull();
    expect(forecast(PICKS, { ...input, annualReturn: -1 })).toBeNull();
    expect(forecast([], input)).toBeNull();
  });
});
