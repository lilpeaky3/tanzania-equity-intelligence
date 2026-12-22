import {
  SANDBOX_FIRST_DATE,
  SANDBOX_LAST_DATE,
  SANDBOX_ROWS,
  SANDBOX_SOURCE_CODE,
  SANDBOX_TICKERS,
  SANDBOX_TRADING_DAYS,
  seriesFor,
} from "@/features/market-data-sandbox/synthetic-market-data";

export interface DashboardMover {
  ticker: string;
  close: number;
  change: number;
  changePct: number;
  volume: number;
  turnover: number;
}

export interface SyntheticDashboardSnapshot {
  sourceCode: string;
  firstDate: string;
  lastDate: string;
  tradingDays: number;
  instrumentCount: number;
  observationCount: number;
  compositeValue: number;
  compositeChangePct: number;
  turnover: number;
  volume: number;
  chart: { time: string; value: number }[];
  movers: DashboardMover[];
}

export function buildSyntheticDashboardSnapshot(): SyntheticDashboardSnapshot {
  const series = SANDBOX_TICKERS.map((ticker) => seriesFor(ticker));
  const chart = Array.from({ length: SANDBOX_TRADING_DAYS }, (_, day) => {
    const indexed = series.map((rows) => (rows[day]?.close ?? 0) / (rows[0]?.close ?? 1) * 100);
    return {
      time: series[0]?.[day]?.tradeDate ?? SANDBOX_FIRST_DATE,
      value: indexed.reduce((sum, value) => sum + value, 0) / Math.max(1, indexed.length),
    };
  });
  const latest = series.map((rows) => rows.at(-1)).filter((row): row is NonNullable<typeof row> => Boolean(row));
  const previous = series.map((rows) => rows.at(-2)).filter((row): row is NonNullable<typeof row> => Boolean(row));
  const movers = latest.map((row, index) => {
    const prior = previous[index];
    const change = prior ? row.close - prior.close : 0;
    return {
      ticker: row.ticker,
      close: row.close,
      change,
      changePct: prior && prior.close ? change / prior.close : 0,
      volume: row.volume,
      turnover: row.turnover,
    };
  }).sort((a, b) => b.changePct - a.changePct);

  const turnover = latest.reduce((sum, row) => sum + row.turnover, 0);
  const volume = latest.reduce((sum, row) => sum + row.volume, 0);
  const compositeValue = chart.at(-1)?.value ?? 100;
  const compositeChangePct = chart.length > 1
    ? compositeValue / chart[chart.length - 2].value - 1
    : 0;

  return {
    sourceCode: SANDBOX_SOURCE_CODE,
    firstDate: SANDBOX_FIRST_DATE,
    lastDate: SANDBOX_LAST_DATE,
    tradingDays: SANDBOX_TRADING_DAYS,
    instrumentCount: SANDBOX_TICKERS.length,
    observationCount: SANDBOX_ROWS.length,
    compositeValue,
    compositeChangePct,
    turnover,
    volume,
    chart,
    movers,
  };
}
