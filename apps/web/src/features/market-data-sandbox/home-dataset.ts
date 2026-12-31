/**
 * The slice of the shared sample dataset that the standalone home dashboard
 * shows. It is written to public/tei-demo-data.js, and a test fails if that file
 * no longer matches this function, so the home page and workspaces cannot drift.
 */
import {
  SANDBOX_LAST_DATE,
  SANDBOX_SOURCE_CODE,
  SANDBOX_TICKERS,
  SANDBOX_TRADING_DAYS,
  dailyReturns,
  seriesFor,
  syntheticFundamentals,
} from "./synthetic-market-data";
import { sampleProfile } from "./synthetic-market-names";

const COUNTERS = ["CRDB-SIM", "NMB-SIM", "TBL-SIM", "TPCC-SIM", "VODA-SIM", "TCC-SIM"];
const RANGES = { "1M": 21, "3M": 63, "6M": 126, "1Y": SANDBOX_TRADING_DAYS - 1 } as const;
const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;
const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

export function homeDataset() {
  const all = SANDBOX_TICKERS.map((ticker) => ({ ticker, rows: seriesFor(ticker) }));
  const last = SANDBOX_TRADING_DAYS - 1;
  const moves = all.map(({ rows }) => dailyReturns(rows.map((row) => row.close)));
  // Equal-weight index of all 40 sample shares, rebalanced daily, starting at 1,000.
  const level = [1000];
  for (let day = 0; day < last; day += 1) level.push(level[day] * (1 + mean(moves.map((series) => series[day]))));
  const latest = moves.map((series) => series[last - 1]);
  const sectors = [...new Set(SANDBOX_TICKERS.map((ticker) => sampleProfile(ticker).sector))];
  return {
    source: SANDBOX_SOURCE_CODE,
    asOf: SANDBOX_LAST_DATE,
    counters: COUNTERS.map((ticker) => {
      const rows = seriesFor(ticker);
      return {
        ticker: ticker.replace(/-SIM$/, ""),
        name: sampleProfile(ticker).name,
        sector: sampleProfile(ticker).sector,
        price: rows[last].close,
        chg: round((rows[last].close / rows[last - 1].close - 1) * 100),
        yieldPct: syntheticFundamentals(ticker)!.dividendYieldPct,
        history: rows.map((row) => [row.open, row.high, row.low, row.close, row.volume]),
      };
    }),
    index: {
      chg: round((level[last] / level[last - 1] - 1) * 100),
      ranges: Object.fromEntries(Object.entries(RANGES).map(([name, span]) => [
        name, Array.from({ length: 9 }, (_, step) => round(level[last - span + Math.round((span * step) / 8)])),
      ])),
    },
    breadth: { adv: latest.filter((move) => move > 0).length, dec: latest.filter((move) => move < 0).length, unch: latest.filter((move) => move === 0).length },
    sessions: [4, 3, 2, 1, 0].map((back) => ({
      label: back ? `S−${back}` : "Latest",
      // TZS billions
      turnover: round(all.reduce((sum, { rows }) => sum + rows[last - back].turnover, 0) / 1e9, 1),
      move: round((level[last - back] / level[last - back - 1] - 1) * 100),
    })),
    averageYield: round(mean(SANDBOX_TICKERS.map((ticker) => syntheticFundamentals(ticker)!.dividendYieldPct))),
    sectors: sectors.map((name) => {
      const members = all.filter(({ ticker }) => sampleProfile(ticker).sector === name);
      const facts = members.map(({ ticker }) => syntheticFundamentals(ticker)!);
      return {
        name,
        count: members.length,
        ret: round((mean(members.map(({ rows }) => rows[last].close / rows[last - 30].close)) - 1) * 100, 1),
        roe: round(mean(facts.map((fact) => fact.roePct)), 1),
        yieldPct: round(mean(facts.map((fact) => fact.dividendYieldPct)), 1),
      };
    }),
  };
}

export function homeDatasetScript(): string {
  return `/* Generated from the TEI sample dataset. Do not edit: see home-dataset.ts. Sample figures, not DSE prices. */\nwindow.TEI_DEMO = ${JSON.stringify(homeDataset())};\n`;
}
