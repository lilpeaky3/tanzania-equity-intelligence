/**
 * Canonical generator for the TEI synthetic market dataset (source code
 * TEI_SYNTHETIC_DEMO).
 *
 * The data is synthetic and deterministic. It is shaped like exchange data so
 * charts, risk metrics and imports can be exercised end to end:
 *   - trading days only (Monday to Friday, public holidays are not modelled);
 *   - one shared calendar, so every instrument is aligned for return analysis;
 *   - price paths with a common market factor, per-instrument beta and
 *     idiosyncratic noise, mild volatility clustering and a +/-10% daily cap;
 *   - each open continues from the previous close, and OHLC is always valid.
 *
 * Only + - * / and Math.round/abs/min/max/floor are used. Those are exactly
 * specified by IEEE 754 / ECMAScript, so the output is bit-for-bit identical in
 * every browser and Node version (unlike Math.exp, Math.log or Math.cos).
 */

import {
  SANDBOX_DATES,
  SANDBOX_INSTRUMENT_COUNT,
  SANDBOX_TICKERS,
  SANDBOX_TRADING_DAYS,
  tickerFor,
  canonicalTickerFor,
} from "./synthetic-market-constants";

export {
  SANDBOX_DATES,
  SANDBOX_FIRST_DATE,
  SANDBOX_INSTRUMENT_COUNT,
  SANDBOX_LAST_DATE,
  SANDBOX_SOURCE_CODE,
  SANDBOX_START_DATE,
  SANDBOX_TICKERS,
  SANDBOX_TRADING_DAYS,
  tickerFor,
  canonicalTickerFor,
} from "./synthetic-market-constants";

export const TRADING_DAYS_PER_YEAR = 252;
const DAILY_MOVE_CAP = 0.1;

export interface SandboxRow {
  tradeDate: string;
  ticker: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover: number;
  dealCount: number;
}

export const MARKET_CSV_HEADER =
  "instrument_code,trade_date,open_price,high_price,low_price,close_price,volume,turnover,deal_count,currency_code,source_record_reference";

/** mulberry32: small, fast, integer-only seeded generator returning [0, 1). */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Irwin-Hall: the sum of 12 uniforms minus 6 is ~N(0,1) with tails bounded at 6. */
function standardNormal(random: () => number): number {
  let total = 0;
  for (let i = 0; i < 12; i += 1) total += random();
  return total - 6;
}

/** Ascending series for every instrument, keyed by ticker. */
export function generateSandboxSeries(): Map<string, SandboxRow[]> {
  // One market factor shared by all instruments gives realistic correlation.
  const marketRandom = mulberry32(20260105);
  const market: number[] = [];
  const volatilityScale: number[] = [];
  let smoothedShock = 1;
  for (let day = 0; day < SANDBOX_TRADING_DAYS; day += 1) {
    volatilityScale.push(0.7 + 0.5 * smoothedShock);
    const shock = standardNormal(marketRandom);
    market.push(0.0003 + 0.0065 * volatilityScale[day] * shock);
    // Volatility clustering: calm after calm, turbulent after turbulent days.
    smoothedShock = 0.9 * smoothedShock + 0.1 * Math.min(3, Math.abs(shock));
  }

  const series = new Map<string, SandboxRow[]>();
  let startPrice = 300;
  for (let index = 0; index < SANDBOX_INSTRUMENT_COUNT; index += 1) {
    const ticker = tickerFor(index);
    const random = mulberry32(1000 + index * 7919);
    const beta = 0.6 + (0.8 * ((index * 7) % 10)) / 9;
    const idiosyncraticVolatility = 0.008 + (0.012 * ((index * 11) % 10)) / 9;
    const drift = (0.0002 * (((index * 3) % 5) - 2)) / 2;
    const liquidity = 20_000 * (1 + ((index * 7) % 13));

    let latent = Math.round(startPrice);
    let previousClose = latent;
    startPrice *= 1.09;
    const rows: SandboxRow[] = [];

    for (let day = 0; day < SANDBOX_TRADING_DAYS; day += 1) {
      const raw =
        drift +
        beta * market[day] +
        idiosyncraticVolatility * volatilityScale[day] * standardNormal(random);
      const move = Math.max(-DAILY_MOVE_CAP, Math.min(DAILY_MOVE_CAP, raw));
      latent *= 1 + move;
      const close = Math.max(1, Math.round(latent));

      const gap = Math.max(
        -DAILY_MOVE_CAP,
        Math.min(DAILY_MOVE_CAP, 0.25 * idiosyncraticVolatility * standardNormal(random)),
      );
      const open = Math.max(1, Math.round(previousClose * (1 + gap)));
      const reach = (width: number) =>
        Math.round(close * 0.4 * idiosyncraticVolatility * Math.abs(standardNormal(random)) * width);
      const high = Math.max(open, close) + reach(1);
      const low = Math.max(1, Math.min(open, close) - reach(1));

      const volume = Math.max(
        1,
        Math.round(liquidity * (0.4 + 1.2 * random()) * (1 + 12 * Math.abs(move))),
      );
      rows.push({
        tradeDate: SANDBOX_DATES[day],
        ticker,
        open,
        high,
        low,
        close,
        volume,
        turnover: close * volume,
        dealCount: Math.max(1, Math.round(volume / 500)),
      });
      previousClose = close;
    }
    series.set(ticker, rows);
  }
  return series;
}

const SERIES = generateSandboxSeries();

/** Every observation, newest first then by ticker (the explorer's order). */
export const SANDBOX_ROWS: readonly SandboxRow[] = [...SERIES.values()]
  .flat()
  .sort((a, b) => b.tradeDate.localeCompare(a.tradeDate) || a.ticker.localeCompare(b.ticker));

/** Ascending, full-history series for one instrument. */
export function seriesFor(ticker: string): readonly SandboxRow[] {
  return SERIES.get(canonicalTickerFor(ticker)) ?? [];
}

/** Simple period returns of consecutive closes (length = closes.length - 1). */
export function dailyReturns(closes: readonly number[]): number[] {
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i += 1) returns.push(closes[i] / closes[i - 1] - 1);
  return returns;
}

export interface SeriesSummary {
  observations: number;
  totalReturn: number;
  annualisedVolatility: number;
  maxDrawdown: number;
}

export function summarise(closes: readonly number[]): SeriesSummary | null {
  if (closes.length < 3) return null;
  const returns = dailyReturns(closes);
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance =
    returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
  let peak = closes[0];
  let maxDrawdown = 0;
  for (const close of closes) {
    peak = Math.max(peak, close);
    maxDrawdown = Math.min(maxDrawdown, close / peak - 1);
  }
  return {
    observations: closes.length,
    totalReturn: closes[closes.length - 1] / closes[0] - 1,
    annualisedVolatility: Math.sqrt(variance) * Math.sqrt(TRADING_DAYS_PER_YEAR),
    maxDrawdown,
  };
}

/** CSV in the exact column contract of the API's DSE equity-bar importer. */
export function marketCsv(rows: readonly SandboxRow[]): string {
  const lines = rows.map((row) =>
    [
      row.ticker, row.tradeDate, row.open, row.high, row.low, row.close,
      row.volume, row.turnover, row.dealCount, "TZS",
      `TEI-SYNTHETIC-DEMO:${row.ticker}:${row.tradeDate}`,
    ].join(","),
  );
  return [MARKET_CSV_HEADER, ...lines].join("\n");
}

/** Equal weights as decimals with six places that sum to exactly 1. */
export function equalWeights(count: number): number[] {
  const micro = Math.floor(1_000_000 / count);
  return Array.from({ length: count }, (_, index) =>
    (index === 0 ? 1_000_000 - micro * (count - 1) : micro) / 1_000_000,
  );
}

/** Normalises positive weights to six decimals that sum to exactly 1 (the largest absorbs rounding). */
export function exactWeights(weights: readonly number[]): number[] {
  const total = weights.reduce((sum, value) => sum + value, 0);
  if (!(total > 0) || weights.some((value) => !(value >= 0))) throw new Error("Weights must be non-negative with a positive total.");
  const micro = weights.map((value) => Math.floor((value / total) * 1_000_000));
  const largest = micro.indexOf(Math.max(...micro));
  micro[largest] += 1_000_000 - micro.reduce((sum, value) => sum + value, 0);
  return micro.map((value) => value / 1_000_000);
}

/**
 * Aligned periodic simple returns in the Portfolio risk workbench's import
 * format: asset_id, weight, return_1 ... return_N (decimals, one asset per row).
 */
export function returnsCsv(tickers: readonly string[], customWeights?: readonly number[]): string {
  const weights = customWeights ? exactWeights(customWeights) : equalWeights(tickers.length);
  const rows = tickers.map((ticker, index) => {
    const returns = dailyReturns(seriesFor(ticker).map((row) => row.close));
    return [ticker, weights[index].toFixed(6), ...returns.map((value) => value.toFixed(6))].join(",");
  });
  const columns = SANDBOX_TRADING_DAYS - 1;
  const header = ["asset_id", "weight", ...Array.from({ length: columns }, (_, i) => `return_${i + 1}`)];
  return [header.join(","), ...rows].join("\n");
}

export interface SyntheticFundamentals {
  ticker: string;
  /** Simulated fair value per share, in TZS. */
  fairValue: number;
  roePct: number;
  debtToEquity: number;
  dividendYieldPct: number;
}

const round = (value: number, places: number) => {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
};

/**
 * Deterministic simulated fundamentals so a synthetic instrument can complete
 * every Recommendation Center category. They are NOT issuer-reported figures.
 * Fair value is set a seeded distance from the latest simulated close
 * (-30% to +45%) so the simulation produces a spread of recommendations.
 */
export function syntheticFundamentals(ticker: string): SyntheticFundamentals | null {
  const canonicalTicker = canonicalTickerFor(ticker);
  const series = SERIES.get(canonicalTicker);
  const index = SANDBOX_TICKERS.indexOf(canonicalTicker);
  if (!series || index < 0) return null;
  const random = mulberry32(5000 + index * 104729);
  const gap = -0.3 + 0.75 * random();
  const latest = series[series.length - 1].close;
  return {
    ticker: canonicalTicker,
    fairValue: round(latest * (1 + gap), 2),
    roePct: round(3 + 22 * random(), 1),
    debtToEquity: round(0.1 + 2.5 * random(), 2),
    dividendYieldPct: random() < 0.2 ? 0 : round(0.5 + 7.5 * random(), 1),
  };
}
