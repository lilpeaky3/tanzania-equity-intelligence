/**
 * The market data every TEI page reads.
 *
 * The server fetches one feed (see lib/market-feed.ts). MarketGate loads it here once, before a
 * page that needs it is shown, so pages can read prices directly. The feed comes from DSE when
 * that is licensed and from the TEI market engine until then. Pages do not know the difference,
 * and `marketSource()` says which one it is.
 */

export const TRADING_DAYS_PER_YEAR = 252;
export const ENGINE_SOURCE = "TEI_MARKET_ENGINE";

/** open, high, low, close, volume, turnover, deals */
export type Bar = readonly [number, number, number, number, number, number, number];
export interface CompanyFigures { eps: number; dps: number; roePct: number; debtToEquity: number; fairValue: number }
export interface FeedInstrument { code: string; name: string; from: number; bars: readonly Bar[] }
export interface FeedShare extends FeedInstrument {
  sector: string; segment: string | null; sharesInIssue: number; company: CompanyFigures | null;
}
/** date index, clean price, yield, face value, turnover, deals */
export type BondTrade = readonly [number, number, number, number, number, number];
export interface FeedBond {
  code: string; name: string; kind: string; tenor: number; coupon: number; currency: string; frequency: number;
  issued: string; matures: string; amountBn: number; trades: readonly BondTrade[];
}
export interface MarketFeed {
  source: string;
  asOf: string;
  dates: readonly string[];
  shares: readonly FeedShare[];
  funds: readonly FeedInstrument[];
  indices: readonly { code: string; name: string; levels: readonly (number | null)[] }[];
  /** total value, domestic value, turnover, volume, deals */
  market: readonly (readonly [number, number, number, number, number] | null)[];
  bonds: readonly FeedBond[];
  curve: readonly (readonly [number, number])[];
  dividends: readonly { code: string; exDate: string; amount: number }[];
}

export interface MarketRow {
  tradeDate: string; ticker: string; open: number; high: number; low: number; close: number;
  volume: number; turnover: number; dealCount: number;
}

/* ---------- Loaded feed ---------- */
let feed: MarketFeed | null = null;
let series = new Map<string, MarketRow[]>();
let shares = new Map<string, FeedShare>();

/** Listed shares, in the exchange's order of importance to TEI. Empty until the feed is loaded. */
export let TICKERS: readonly string[] = [];
export let TRADE_DATES: readonly string[] = [];
export let FIRST_TRADE_DATE = "";
export let LAST_TRADE_DATE = "";
export let MARKET_SOURCE = "";

const rowsOf = (item: FeedInstrument, dates: readonly string[]): MarketRow[] =>
  item.bars.map(([open, high, low, close, volume, turnover, dealCount], step) => ({
    tradeDate: dates[item.from + step], ticker: item.code, open, high, low, close, volume, turnover, dealCount,
  }));

export function loadMarket(next: MarketFeed): void {
  feed = next;
  series = new Map([...next.shares, ...next.funds].map((item) => [item.code, rowsOf(item, next.dates)]));
  shares = new Map(next.shares.map((share) => [share.code, share]));
  TICKERS = next.shares.map((share) => share.code);
  TRADE_DATES = next.dates;
  FIRST_TRADE_DATE = next.dates[0];
  LAST_TRADE_DATE = next.asOf;
  MARKET_SOURCE = next.source;
}

export const marketLoaded = () => feed !== null;
export function market(): MarketFeed {
  if (!feed) throw new Error("Market data was read before it was loaded. Wrap the page in MarketGate.");
  return feed;
}

/* ---------- Names ---------- */
/** Plain name of where prices come from, for source columns and exports. */
export const sourceName = (code: string) => code === ENGINE_SOURCE ? "TEI market engine" : code === "DSE_OFFICIAL" ? "DSE" : code;

/** Codes that earlier versions of TEI saved in people's browsers. */
const EARLIER: Record<string, string> = { TCPLC: "TCCL" };
const FIRST_CODES = ["NMB", "CRDB", "TBL", "VODA", "DSE", "DCB", "EABL", "JHL", "KA", "KCB", "MBP", "NICO", "NMG", "PAL", "SWIS", "TCCL", "TOL", "TTP", "SWALA", "USL", "MKCB", "MCB", "YETU", "MUCOBA", "AFRIPRISE", "JATU", "TCC", "TPCC"];
/** Source code of the test data that earlier versions used. */
export const EARLIER_SOURCE = "TEI_SYNTHETIC_DEMO";

/** "nmb", "NMB-SIM" and "SYNTH01" all mean NMB. */
export function canonicalTickerFor(code: string): string {
  const upper = code.toUpperCase();
  const numbered = /^SYNTH(\d\d)$/.exec(upper);
  if (numbered) return FIRST_CODES[Number(numbered[1]) - 1] ?? upper;
  const plain = upper.replace(/-SIM$/, "");
  return EARLIER[plain] ?? plain;
}

/** True for records TEI priced itself, by this version or an earlier one. */
export const pricedByTei = (sourceCode: string | undefined) =>
  sourceCode === EARLIER_SOURCE || sourceCode === ENGINE_SOURCE || sourceCode === "DSE_OFFICIAL";

export const isListedShare = (code: string) => shares.has(canonicalTickerFor(code));

export interface ShareProfile { ticker: string; name: string; sector: string }
export function shareProfile(ticker: string): ShareProfile {
  const share = shares.get(canonicalTickerFor(ticker));
  return share ? { ticker: share.code, name: share.name, sector: share.sector } : { ticker, name: ticker, sector: "Other" };
}
/** For example "NMB Bank (NMB)". */
export function shareLabel(ticker: string): string {
  const { name } = shareProfile(ticker);
  return name === ticker ? ticker : `${name} (${ticker})`;
}

/* ---------- Prices ---------- */
/** Oldest first. Shares and funds. */
export function seriesFor(ticker: string): readonly MarketRow[] {
  return series.get(canonicalTickerFor(ticker)) ?? [];
}

/** Every share's rows, newest day first and then by ticker. */
export function marketRows(): MarketRow[] {
  return TICKERS.flatMap((ticker) => series.get(ticker) ?? [])
    .sort((a, b) => b.tradeDate.localeCompare(a.tradeDate) || a.ticker.localeCompare(b.ticker));
}

/** Earnings, book and dividend figures. Null when the feed has none, as with exchange data. */
export function companyFigures(ticker: string): (CompanyFigures & { ticker: string; dividendYieldPct: number }) | null {
  const share = shares.get(canonicalTickerFor(ticker));
  const last = share?.bars.at(-1)?.[3];
  if (!share?.company || !last) return null;
  return { ticker: share.code, ...share.company, dividendYieldPct: Math.round((share.company.dps / last) * 1000) / 10 };
}

/** Simple period returns of consecutive closes (length = closes.length - 1). */
export function dailyReturns(closes: readonly number[]): number[] {
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i += 1) returns.push(closes[i] / closes[i - 1] - 1);
  return returns;
}

export interface SeriesSummary { observations: number; totalReturn: number; annualisedVolatility: number; maxDrawdown: number }

export function summarise(closes: readonly number[]): SeriesSummary | null {
  if (closes.length < 3) return null;
  const returns = dailyReturns(closes);
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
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

/* ---------- Files ---------- */
export const MARKET_CSV_HEADER =
  "instrument_code,trade_date,open_price,high_price,low_price,close_price,volume,turnover,deal_count,currency_code,source_record_reference";

/** CSV in the exact column layout of the API's equity importer. */
export function marketCsv(rows: readonly MarketRow[]): string {
  return [MARKET_CSV_HEADER, ...rows.map((row) => [
    row.ticker, row.tradeDate, row.open, row.high, row.low, row.close,
    row.volume, row.turnover, row.dealCount, "TZS", `${MARKET_SOURCE}:bar:${row.ticker}:${row.tradeDate}`,
  ].join(","))].join("\n");
}

/** Equal weights as decimals with six places that sum to exactly 1. */
export function equalWeights(count: number): number[] {
  const micro = Math.floor(1_000_000 / count);
  return Array.from({ length: count }, (_, index) => (index === 0 ? 1_000_000 - micro * (count - 1) : micro) / 1_000_000);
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

/** Aligned daily returns in Portfolio risk's import format: asset_id, weight, return_1 ... return_N. */
export function returnsCsv(tickers: readonly string[], customWeights?: readonly number[]): string {
  const weights = customWeights ? exactWeights(customWeights) : equalWeights(tickers.length);
  const rows = tickers.map((ticker, index) => [ticker, weights[index].toFixed(6),
    ...dailyReturns(seriesFor(ticker).map((row) => row.close)).map((value) => value.toFixed(6))].join(","));
  const header = ["asset_id", "weight", ...Array.from({ length: TRADE_DATES.length - 1 }, (_, i) => `return_${i + 1}`)];
  return [header.join(","), ...rows].join("\n");
}
