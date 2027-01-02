import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  MARKET_CSV_HEADER, MARKET_SOURCE, TICKERS, TRADE_DATES, canonicalTickerFor, companyFigures, equalWeights, exactWeights,
  isListedShare, loadMarket, market, marketCsv, marketRows, returnsCsv, seriesFor, shareLabel, sourceName, summarise,
} from "./market-data";

const snapshot = market();
afterEach(() => loadMarket(snapshot));

describe("the market feed", () => {
  it("has every DSE share, fund and index, and bonds of each kind", () => {
    expect(TICKERS).toHaveLength(28);
    expect(new Set(TICKERS).size).toBe(28);
    expect(snapshot.funds).toHaveLength(3);
    expect(snapshot.indices.map((index) => index.code)).toEqual(["DSEI", "TSI", "IA", "BI", "CS"]);
    expect(new Set(snapshot.bonds.map((bond) => bond.kind))).toEqual(new Set(["treasury", "corporate", "green", "sukuk", "infrastructure", "subnational"]));
  });

  it("gives every share the same sessions, on weekdays, in order", () => {
    expect([...new Set(TRADE_DATES)].sort()).toEqual([...TRADE_DATES]);
    for (const date of TRADE_DATES) expect([0, 6]).not.toContain(new Date(`${date}T00:00:00Z`).getUTCDay());
    for (const ticker of TICKERS) expect(seriesFor(ticker).map((row) => row.tradeDate)).toEqual([...TRADE_DATES]);
  });

  it("keeps the exchange's price rules", () => {
    for (const row of marketRows()) {
      expect(row.high).toBeGreaterThanOrEqual(Math.max(row.open, row.close, row.low));
      expect(row.low).toBeLessThanOrEqual(Math.min(row.open, row.close, row.high));
      expect(row.close % (row.close < 1000 ? 5 : 10)).toBe(0);
      expect(row.dealCount > 0).toBe(row.volume > 0);
    }
    for (const ticker of TICKERS) {
      const closes = seriesFor(ticker).map((row) => row.close);
      for (let i = 1; i < closes.length; i += 1) expect(Math.abs(closes[i] / closes[i - 1] - 1)).toBeLessThanOrEqual(0.16);
    }
  });

  it("moves like a frontier market, not like random noise", () => {
    const levels = snapshot.indices[0].levels.filter((level): level is number => level !== null);
    const index = summarise(levels)!;
    expect(index.annualisedVolatility).toBeGreaterThan(0.05);
    expect(index.annualisedVolatility).toBeLessThan(0.25);
    const quiet = TICKERS.filter((ticker) => seriesFor(ticker).filter((row) => row.volume === 0).length > TRADE_DATES.length / 4);
    expect(quiet.length).toBeGreaterThan(3);
  });
});

describe("codes and names", () => {
  it("still finds shares saved by earlier versions", () => {
    expect(canonicalTickerFor("SYNTH01")).toBe("NMB");
    expect(canonicalTickerFor("nmb-sim")).toBe("NMB");
    expect(seriesFor("NMB-SIM")).toEqual(seriesFor("NMB"));
    expect(isListedShare("SYNTH40")).toBe(false);
  });
  it("names shares and sources in plain words", () => {
    expect(shareLabel("NMB")).toBe("NMB Bank (NMB)");
    expect(sourceName("TEI_MARKET_ENGINE")).toBe("TEI market engine");
    expect(sourceName("DSE_OFFICIAL")).toBe("DSE");
  });
});

describe("switching to exchange data", () => {
  it("replaces every price and drops modelled company figures", () => {
    expect(companyFigures("NMB")).not.toBeNull();
    loadMarket({ ...snapshot, source: "DSE_OFFICIAL", shares: snapshot.shares.slice(0, 2).map((share) => ({ ...share, company: null })) });
    expect(MARKET_SOURCE).toBe("DSE_OFFICIAL");
    expect(TICKERS).toHaveLength(2);
    expect(companyFigures("NMB")).toBeNull();
    expect(marketCsv(seriesFor("NMB").slice(0, 1))).toContain("DSE_OFFICIAL:bar:NMB:");
  });
});

describe("exports", () => {
  it("writes the importer's header and one line for each row", () => {
    const lines = marketCsv(seriesFor("NMB").slice(0, 3)).split("\n");
    expect(lines[0]).toBe(MARKET_CSV_HEADER);
    expect(lines).toHaveLength(4);
    expect(lines[1].split(",")).toHaveLength(MARKET_CSV_HEADER.split(",").length);
  });

  it("writes weights that sum to exactly 1", () => {
    const sum = (weights: number[]) => weights.reduce((total, weight) => total + Math.round(weight * 1_000_000), 0);
    for (const count of [1, 2, 3, 7, 10, 28]) expect(sum(equalWeights(count))).toBe(1_000_000);
    expect(sum(exactWeights([1, 1, 1]))).toBe(1_000_000);
  });

  it("writes aligned returns in the Portfolio risk layout", () => {
    const lines = returnsCsv(["NMB", "CRDB", "TBL"]).split("\n").map((line) => line.split(","));
    expect(lines[0].slice(0, 3)).toEqual(["asset_id", "weight", "return_1"]);
    expect(lines[0].at(-1)).toBe(`return_${TRADE_DATES.length - 1}`);
    for (const cells of lines.slice(1)) {
      expect(cells).toHaveLength(lines[0].length);
      expect(cells.slice(1).every((cell) => Number.isFinite(Number(cell)))).toBe(true);
    }
  });
});

describe("file shared with the API tests", () => {
  // The API test suite imports this file. After a planned change, refresh it with:
  // TEI_UPDATE_FIXTURES=1 npx vitest run market-data
  const path = resolve(__dirname, "../../../../api/tests/fixtures/web_market_export.csv");
  const sample = () => `${marketCsv(TICKERS.slice(0, 5).flatMap((ticker) => seriesFor(ticker).slice(0, 25)))}\n`;
  it("matches the export", () => {
    if (process.env.TEI_UPDATE_FIXTURES === "1" || !existsSync(path)) writeFileSync(path, sample());
    expect(readFileSync(path, "utf8")).toBe(sample());
  });
});
