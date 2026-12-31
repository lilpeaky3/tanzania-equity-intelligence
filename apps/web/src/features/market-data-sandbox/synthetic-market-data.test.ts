import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  MARKET_CSV_HEADER,
  SANDBOX_DATES,
  SANDBOX_INSTRUMENT_COUNT,
  SANDBOX_ROWS,
  SANDBOX_TICKERS,
  SANDBOX_TRADING_DAYS,
  canonicalTickerFor,
  dailyReturns,
  equalWeights,
  generateSandboxSeries,
  marketCsv,
  returnsCsv,
  seriesFor,
  summarise,
  syntheticFundamentals,
} from "./synthetic-market-data";

const closes = (ticker: string) => seriesFor(ticker).map((row) => row.close);

function correlation(a: number[], b: number[]): number {
  const n = a.length;
  const meanA = a.reduce((s, v) => s + v, 0) / n;
  const meanB = b.reduce((s, v) => s + v, 0) / n;
  let cov = 0, varA = 0, varB = 0;
  for (let i = 0; i < n; i += 1) {
    cov += (a[i] - meanA) * (b[i] - meanB);
    varA += (a[i] - meanA) ** 2;
    varB += (b[i] - meanB) ** 2;
  }
  return cov / Math.sqrt(varA * varB);
}

describe("sandbox calendar", () => {
  it("contains only weekdays, strictly ascending, 250 days", () => {
    expect(SANDBOX_DATES).toHaveLength(SANDBOX_TRADING_DAYS);
    for (const date of SANDBOX_DATES) {
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      expect(weekday).not.toBe(0);
      expect(weekday).not.toBe(6);
    }
    expect([...SANDBOX_DATES].sort()).toEqual([...SANDBOX_DATES]);
    expect(new Set(SANDBOX_DATES).size).toBe(SANDBOX_DATES.length);
  });

  it("gives every instrument the identical calendar so returns are aligned", () => {
    for (const ticker of SANDBOX_TICKERS) {
      expect(seriesFor(ticker).map((row) => row.tradeDate)).toEqual([...SANDBOX_DATES]);
    }
  });
});

describe("sandbox observations", () => {
  it("uses issuer-first simulation IDs and resolves legacy saved IDs", () => {
    expect(SANDBOX_TICKERS.slice(0, 4)).toEqual(["NMB-SIM", "CRDB-SIM", "TBL-SIM", "VODA-SIM"]);
    expect(canonicalTickerFor("SYNTH01")).toBe("NMB-SIM");
    expect(seriesFor("SYNTH01")).toEqual(seriesFor("NMB-SIM"));
    expect(seriesFor("SYNTH02")).toEqual(seriesFor("CRDB-SIM"));
    expect(syntheticFundamentals("SYNTH01")).toEqual(syntheticFundamentals("NMB-SIM"));
  });
  it("has 40 instruments x 250 days = 10,000 unique observations", () => {
    expect(SANDBOX_TICKERS).toHaveLength(SANDBOX_INSTRUMENT_COUNT);
    expect(SANDBOX_ROWS).toHaveLength(10_000);
    const keys = new Set(SANDBOX_ROWS.map((row) => `${row.ticker}|${row.tradeDate}`));
    expect(keys.size).toBe(10_000);
  });

  it("is ordered newest first for the explorer", () => {
    for (let i = 1; i < SANDBOX_ROWS.length; i += 1) {
      expect(SANDBOX_ROWS[i - 1].tradeDate >= SANDBOX_ROWS[i].tradeDate).toBe(true);
    }
  });

  it("always satisfies the API's OHLC rules with positive whole-number prices", () => {
    for (const row of SANDBOX_ROWS) {
      for (const price of [row.open, row.high, row.low, row.close]) {
        expect(Number.isInteger(price) && price >= 1).toBe(true);
      }
      expect(row.high).toBeGreaterThanOrEqual(Math.max(row.open, row.close, row.low));
      expect(row.low).toBeLessThanOrEqual(Math.min(row.open, row.close, row.high));
      expect(row.volume).toBeGreaterThan(0);
      expect(row.turnover).toBe(row.close * row.volume);
      expect(row.dealCount).toBeGreaterThanOrEqual(1);
    }
  });

  it("opens near the previous close and never moves more than the 10% daily cap", () => {
    for (const ticker of SANDBOX_TICKERS) {
      const series = seriesFor(ticker);
      for (let i = 1; i < series.length; i += 1) {
        const previous = series[i - 1].close;
        expect(Math.abs(series[i].open / previous - 1)).toBeLessThanOrEqual(0.105);
        expect(Math.abs(series[i].close / previous - 1)).toBeLessThanOrEqual(0.105);
      }
    }
  });

  it("is deterministic", () => {
    const again = generateSandboxSeries();
    for (const ticker of SANDBOX_TICKERS) expect(again.get(ticker)).toEqual(seriesFor(ticker));
  });
});

describe("sandbox behaves like a market for risk analysis", () => {
  it("has plausible annualised volatility and bounded daily returns", () => {
    const vols = SANDBOX_TICKERS.map((t) => summarise(closes(t))!.annualisedVolatility).sort((a, b) => a - b);
    expect(vols[0]).toBeGreaterThan(0.08);
    expect(vols[vols.length - 1]).toBeLessThan(0.6);
    expect(vols[Math.floor(vols.length / 2)]).toBeGreaterThan(0.15);
    expect(vols[Math.floor(vols.length / 2)]).toBeLessThan(0.4);
  });

  it("shares a market factor, so instruments are positively correlated on average", () => {
    const returns = SANDBOX_TICKERS.map((t) => dailyReturns(closes(t)));
    const pairs: number[] = [];
    for (let i = 0; i < returns.length; i += 1) {
      for (let j = i + 1; j < returns.length; j += 1) pairs.push(correlation(returns[i], returns[j]));
    }
    const mean = pairs.reduce((s, v) => s + v, 0) / pairs.length;
    expect(mean).toBeGreaterThan(0.05);
    expect(mean).toBeLessThan(0.6);
  });

  it("summarises drawdown as a non-positive fraction", () => {
    const summary = summarise(closes("NMB-SIM"))!;
    expect(summary.maxDrawdown).toBeLessThanOrEqual(0);
    expect(summary.maxDrawdown).toBeGreaterThan(-1);
    expect(summary.observations).toBe(SANDBOX_TRADING_DAYS);
    expect(summarise([1, 2])).toBeNull();
  });
});

describe("exports", () => {
  it("marketCsv uses the API importer's exact header and one line per row", () => {
    const csv = marketCsv(seriesFor("NMB-SIM").slice(0, 3));
    const lines = csv.split("\n");
    expect(lines[0]).toBe(MARKET_CSV_HEADER);
    expect(lines).toHaveLength(4);
    expect(lines[1].split(",")).toHaveLength(MARKET_CSV_HEADER.split(",").length);
    expect(lines[1]).toContain("TEI-SYNTHETIC-DEMO:NMB-SIM:2026-01-05");
  });

  it("equal weights sum to exactly 1", () => {
    for (const count of [1, 2, 3, 7, 10, 40]) {
      const micro = equalWeights(count).reduce((sum, w) => sum + Math.round(w * 1_000_000), 0);
      expect(micro).toBe(1_000_000);
    }
  });

  it("returnsCsv matches the Portfolio risk import format with aligned decimals", () => {
    const csv = returnsCsv(["NMB-SIM", "CRDB-SIM", "TBL-SIM"]);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(4);
    const header = lines[0].split(",");
    expect(header.slice(0, 3)).toEqual(["asset_id", "weight", "return_1"]);
    expect(header[header.length - 1]).toBe(`return_${SANDBOX_TRADING_DAYS - 1}`);
    const weights = lines.slice(1).map((line) => Number(line.split(",")[1]));
    expect(weights.reduce((s, w) => s + Math.round(w * 1_000_000), 0)).toBe(1_000_000);
    for (const line of lines.slice(1)) {
      const cells = line.split(",");
      expect(cells).toHaveLength(header.length);
      expect(cells.slice(2).every((c) => Number.isFinite(Number(c)))).toBe(true);
    }
  });
});

describe("web/API contract fixture", () => {
  // A small slice of the real export, imported by the API test suite
  // (apps/api/tests/test_synthetic_demo_web_contract.py). Regenerate after any
  // intentional change with: TEI_UPDATE_FIXTURES=1 npx vitest run synthetic-market-data
  const fixturePath = resolve(__dirname, "../../../../api/tests/fixtures/synthetic_demo_market_sample.csv");
  const sample = () =>
    marketCsv(
      SANDBOX_TICKERS.slice(0, 5).flatMap((ticker) => seriesFor(ticker).slice(0, 25)),
    ) + "\n";

  it("matches the checked-in file the API test imports", () => {
    if (process.env.TEI_UPDATE_FIXTURES === "1" || !existsSync(fixturePath)) {
      writeFileSync(fixturePath, sample());
    }
    expect(readFileSync(fixturePath, "utf8")).toBe(sample());
  });
});
