/**
 * Calculations behind the Investor tools page, from the prices and company
 * figures in the market feed.
 */
import {
  TRADE_DATES,
  TICKERS,
  TRADING_DAYS_PER_YEAR,
  dailyReturns,
  seriesFor,
  summarise,
  companyFigures,
} from "@/features/market-data/market-data";

export const PERIODS = { "1 day": 1, "1 week": 5, "1 month": 21, "3 months": 63 } as const;
export type Period = keyof typeof PERIODS;

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/* ---------- Market map ---------- */
export interface MapItem { ticker: string; size: number; change: number; close: number }
export interface MapTile extends MapItem { x: number; y: number; width: number; height: number }

/** Average daily turnover sets the tile size, price change over the period sets its colour. */
export function marketMap(period: Period, sizeWindow = 20): MapItem[] {
  return TICKERS.map((ticker) => {
    const rows = seriesFor(ticker);
    const last = rows[rows.length - 1];
    const base = rows[Math.max(0, rows.length - 1 - PERIODS[period])];
    return {
      ticker,
      close: last.close,
      change: last.close / base.close - 1,
      size: mean(rows.slice(-sizeWindow).map((row) => row.turnover)),
    };
  }).sort((a, b) => b.size - a.size);
}

/** Squarified treemap (Bruls, Huizing and van Wijk): tiles keep their area and stay close to square. Shares without turnover get no tile. */
export function squarify(items: readonly MapItem[], width: number, height: number): MapTile[] {
  const total = items.reduce((sum, item) => sum + item.size, 0);
  if (!(total > 0) || !(width > 0) || !(height > 0)) return [];
  const queue = items.filter((item) => item.size > 0).sort((a, b) => b.size - a.size).map((item) => ({ item, area: (item.size / total) * width * height }));
  const tiles: MapTile[] = [];
  let x = 0, y = 0, w = width, h = height;
  const worst = (row: readonly { area: number }[], side: number) => {
    const sum = row.reduce((acc, cell) => acc + cell.area, 0);
    const largest = Math.max(...row.map((cell) => cell.area));
    const smallest = Math.min(...row.map((cell) => cell.area));
    return Math.max((side * side * largest) / (sum * sum), (sum * sum) / (side * side * smallest));
  };
  while (queue.length) {
    const side = Math.min(w, h);
    const row = [queue.shift()!];
    while (queue.length && worst([...row, queue[0]], side) <= worst(row, side)) row.push(queue.shift()!);
    const depth = row.reduce((sum, cell) => sum + cell.area, 0) / side;
    let offset = 0;
    for (const { item, area } of row) {
      const length = area / depth;
      tiles.push(w >= h
        ? { ...item, x, y: y + offset, width: depth, height: length }
        : { ...item, x: x + offset, y, width: length, height: depth });
      offset += length;
    }
    if (w >= h) { x += depth; w -= depth; } else { y += depth; h -= depth; }
  }
  return tiles;
}

/* ---------- Company check ---------- */
export interface Check { label: string; passed: boolean; evidence: string }
export interface CheckArea { name: string; checks: Check[]; score: number }

const percent = (value: number, places = 1) => `${(value * 100).toFixed(places)}%`;

/** Fifteen published pass-or-fail rules, three for each of five areas. Not a rating or advice. */
export function companyCheck(ticker: string): CheckArea[] | null {
  const facts = companyFigures(ticker);
  const rows = seriesFor(ticker);
  const risk = summarise(rows.map((row) => row.close));
  if (!facts || !risk) return null;
  const discount = 1 - rows[rows.length - 1].close / facts.fairValue;
  const area = (name: string, evidence: string, rules: [string, boolean][]): CheckArea => ({
    name,
    checks: rules.map(([label, passed]) => ({ label, passed, evidence })),
    score: rules.filter(([, passed]) => passed).length,
  });
  const gap = `${percent(Math.abs(discount))} ${discount >= 0 ? "below" : "above"} fair value`;
  return [
    area("Value", gap, [["Price is below fair value", discount > 0], ["At least 10% below", discount >= 0.1], ["At least 25% below", discount >= 0.25]]),
    area("Profit", `ROE ${facts.roePct}%`, [["ROE of 8% or more", facts.roePct >= 8], ["ROE of 12% or more", facts.roePct >= 12], ["ROE of 18% or more", facts.roePct >= 18]]),
    area("Debt", `Debt to equity ${facts.debtToEquity}`, [["Debt to equity of 2 or less", facts.debtToEquity <= 2], ["1 or less", facts.debtToEquity <= 1], ["0.5 or less", facts.debtToEquity <= 0.5]]),
    area("Income", `Dividend yield ${facts.dividendYieldPct}%`, [["Pays a dividend", facts.dividendYieldPct > 0], ["Yield of 3% or more", facts.dividendYieldPct >= 3], ["Yield of 5% or more", facts.dividendYieldPct >= 5]]),
    area("Stability", `Volatility ${percent(risk.annualisedVolatility)}, worst fall ${percent(risk.maxDrawdown)}`, [["Volatility of 35% or less", risk.annualisedVolatility <= 0.35], ["Volatility of 25% or less", risk.annualisedVolatility <= 0.25], ["Worst fall smaller than 20%", risk.maxDrawdown > -0.2]]),
  ];
}

/* ---------- Backtest ---------- */
/** Buy-and-hold index: equal money in each share on day one, no rebalancing, starting at 1. */
export function equalWeightIndex(tickers: readonly string[]): number[] {
  const series = tickers.map((ticker) => seriesFor(ticker)).filter((rows) => rows.length);
  if (!series.length) return [];
  // A share listed during the period keeps its first price until then.
  return TRADE_DATES.map((_, day) => mean(series.map((rows) => rows[Math.max(0, day - (TRADE_DATES.length - rows.length))].close / rows[0].close)));
}

export interface Backtest {
  dates: readonly string[];
  value: number[];
  market: number[];
  paidIn: number[];
  gain: number;
  marketGain: number;
  worstFall: number;
}

/** Pays the lump sum on day one and the monthly amount on the first session of each later month. No fees or tax. */
export function backtest(tickers: readonly string[], lumpSum: number, monthly: number): Backtest | null {
  const index = equalWeightIndex(tickers);
  if (!index.length || lumpSum < 0 || monthly < 0 || !(lumpSum + monthly > 0)) return null;
  const all = equalWeightIndex(TICKERS);
  const paidIn: number[] = [];
  let paid = 0, units = 0, marketUnits = 0;
  const value: number[] = [], market: number[] = [];
  index.forEach((level, day) => {
    const newMonth = day > 0 && TRADE_DATES[day].slice(0, 7) !== TRADE_DATES[day - 1].slice(0, 7);
    const payment = day === 0 ? lumpSum : newMonth ? monthly : 0;
    paid += payment;
    units += payment / level;
    marketUnits += payment / all[day];
    paidIn.push(paid);
    value.push(units * level);
    market.push(marketUnits * all[day]);
  });
  const last = index.length - 1;
  return {
    dates: TRADE_DATES, value, market, paidIn,
    gain: value[last] - paid, marketGain: market[last] - paid,
    worstFall: summarise(index)?.maxDrawdown ?? 0,
  };
}

/* ---------- Forecast ---------- */
export interface ForecastInput { years: number; lumpSum: number; monthly: number; annualReturn: number; paths?: number; seed?: number }
export interface Forecast { months: number[]; low: number[]; middle: number[]; high: number[]; paidIn: number[]; chanceOfLoss: number }

const MONTH_DAYS = TRADING_DAYS_PER_YEAR / 12;
const BLOCK = 10;

/**
 * Block-bootstrap Monte Carlo. It resamples ten-day runs of the selected
 * shares' own daily returns, which keeps their volatility and clustering, then
 * re-centres them on the annual return the user assumes. One year of history is
 * far too short to estimate that return, so it is never inferred.
 */
export function forecast(tickers: readonly string[], input: ForecastInput): Forecast | null {
  const { years, lumpSum, monthly, annualReturn, paths = 1000, seed = 2026 } = input;
  const history = dailyReturns(equalWeightIndex(tickers));
  if (history.length < BLOCK * 2 || !(years > 0) || years > 40 || annualReturn <= -1 || !(lumpSum + monthly > 0)) return null;
  const logs = history.map((value) => Math.log(1 + value));
  const shift = Math.log(1 + annualReturn) / TRADING_DAYS_PER_YEAR - mean(logs);
  const months = Math.round(years * 12);
  let state = seed >>> 0;
  const random = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
  const outcomes = Array.from({ length: months + 1 }, () => new Float64Array(paths));
  for (let path = 0; path < paths; path += 1) {
    let value = lumpSum, at = 0, left = 0;
    outcomes[0][path] = value;
    for (let month = 1; month <= months; month += 1) {
      let growth = 0;
      for (let day = 0; day < MONTH_DAYS; day += 1) {
        if (left === 0) { at = Math.floor(random() * (logs.length - BLOCK + 1)); left = BLOCK; }
        growth += logs[at] + shift;
        at += 1; left -= 1;
      }
      value = value * Math.exp(growth) + monthly;
      outcomes[month][path] = value;
    }
  }
  const paidIn = outcomes.map((_, month) => lumpSum + monthly * month);
  const total = paidIn[months];
  const chanceOfLoss = outcomes[months].filter((value) => value < total).length / paths;
  const at = (share: number) => outcomes.map((values) => [...values].sort((a, b) => a - b)[Math.floor(share * (paths - 1))]);
  return { months: outcomes.map((_, month) => month), low: at(0.1), middle: at(0.5), high: at(0.9), paidIn, chanceOfLoss };
}
