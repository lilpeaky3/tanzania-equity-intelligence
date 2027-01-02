/**
 * Market data to portfolio records.
 *
 * Turns market closes into ordinary portfolio transactions and valuation prices, so weights,
 * profit and loss, exports, the risk import and the BUY/HOLD/SELL engine all work from the same
 * prices. Every record carries the code of the source its price came from.
 */
import type { BuyHoldSellRecommendationRequest } from "@/lib/calculation-api";
import type { PortfolioPrice, PortfolioTransaction } from "@/features/portfolio-studio/portfolio-studio-model";
import {
  FIRST_TRADE_DATE, LAST_TRADE_DATE, MARKET_SOURCE, TRADE_DATES, canonicalTickerFor, companyFigures, dailyReturns,
  isListedShare, market, seriesFor, shareProfile, sourceName, type MarketRow,
} from "./market-data";

export const MODEL_PORTFOLIO_NOTE = "Model portfolio";

export interface Quote { date: string; close: number }

/** Close on the requested date, or on the last trading day before it. */
export function quoteOn(ticker: string, date: string): Quote | null {
  let found: MarketRow | null = null;
  for (const row of seriesFor(ticker)) {
    if (row.tradeDate <= date) found = row; else break;
  }
  return found ? { date: found.tradeDate, close: found.close } : null;
}

export const latestQuote = (ticker: string): Quote | null => quoteOn(ticker, LAST_TRADE_DATE);

export function portfolioPrice(portfolio: string, ticker: string, quote: Quote): PortfolioPrice {
  return { portfolio, assetId: canonicalTickerFor(ticker), price: quote.close, asOf: quote.date, sourceCode: MARKET_SOURCE };
}

export type BuyResult = { transaction: PortfolioTransaction; quote: Quote } | { error: string };

/** A BUY priced at the market close on (or before) `date`. */
export function buyAtClose(input: { portfolio: string; ticker: string; date: string; quantity: number; id: string; note?: string }): BuyResult {
  if (!isListedShare(input.ticker)) return { error: `${input.ticker} is not a listed share.` };
  const ticker = canonicalTickerFor(input.ticker);
  if (!input.portfolio.trim()) return { error: "Enter a portfolio name." };
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) return { error: "Enter a whole number of shares greater than zero." };
  if (input.date < FIRST_TRADE_DATE || input.date > LAST_TRADE_DATE) return { error: `Choose a date between ${FIRST_TRADE_DATE} and ${LAST_TRADE_DATE}.` };
  const quote = quoteOn(ticker, input.date);
  if (!quote) return { error: "There is no price for that date." };
  return {
    quote,
    transaction: {
      id: input.id, portfolio: input.portfolio.trim(), date: input.date, kind: "BUY", assetId: ticker,
      quantity: input.quantity, price: quote.close, fees: 0,
      note: input.note ?? `Close on ${quote.date}, ${sourceName(MARKET_SOURCE)}`, sourceCode: MARKET_SOURCE,
    },
  };
}

const MODEL_BASKET: ReadonlyArray<{ ticker: string; share: number }> = [
  { ticker: "NMB", share: 0.25 }, { ticker: "CRDB", share: 0.2 }, { ticker: "TPCC", share: 0.2 },
  { ticker: "VODA", share: 0.15 }, { ticker: "TBL", share: 0.1 }, { ticker: "NICO", share: 0.1 },
];
const MODEL_BUDGET_TZS = 10_000_000;

/**
 * A realistic activity history: a staged build-up, two part-sales and the dividends that were
 * paid while the shares were held, so every portfolio figure has something to work on.
 */
export function modelPortfolio(portfolio: string, newId: () => string): { transactions: PortfolioTransaction[]; prices: PortfolioPrice[] } {
  const transactions: PortfolioTransaction[] = [];
  const prices: PortfolioPrice[] = [];
  const tag = { sourceCode: MARKET_SOURCE } as const;
  const dayAt = (share: number) => TRADE_DATES[Math.floor((TRADE_DATES.length - 1) * share)];
  MODEL_BASKET.forEach(({ ticker, share }, index) => {
    const first = quoteOn(ticker, dayAt(0.2)), second = quoteOn(ticker, dayAt(0.5)), latest = latestQuote(ticker);
    if (!first || !second || !latest) return;
    const q1 = Math.max(1, Math.round((MODEL_BUDGET_TZS * share * 0.6) / first.close));
    const q2 = Math.max(1, Math.round((MODEL_BUDGET_TZS * share * 0.4) / second.close));
    const add = (date: string, kind: PortfolioTransaction["kind"], quantity: number, price: number, what: string) =>
      transactions.push({ id: newId(), portfolio, date, kind, assetId: ticker, quantity, price, fees: 0, note: `${MODEL_PORTFOLIO_NOTE}: ${what}`, ...tag });
    add(first.date, "BUY", q1, first.close, "initial position");
    add(second.date, "BUY", q2, second.close, "top-up");
    const sale = index < 2 ? quoteOn(ticker, dayAt(0.8)) : null;
    const sold = sale ? Math.max(1, Math.floor((q1 + q2) / 4)) : 0;
    if (sale) add(sale.date, "SELL", sold, sale.close, "part sale");
    for (const { code, exDate, amount } of market().dividends) {
      if (code !== ticker || exDate <= first.date) continue;
      const held = q1 + (exDate > second.date ? q2 : 0) - (sale && exDate > sale.date ? sold : 0);
      add(exDate, "DIVIDEND", 0, Math.round(held * amount), `dividend, TZS ${amount} a share`);
    }
    prices.push(portfolioPrice(portfolio, ticker, latest));
  });
  transactions.sort((a, b) => a.date.localeCompare(b.date));
  return { transactions, prices };
}

/* ------------------------------------------------------------ Signal inputs */

export interface SignalFigures { roePct: number; debtToEquity: number; dividendYieldPct: number; fairValueFactor: number }

/** The same company figures the Recommendation Center uses, so one share gets one signal everywhere. */
export function signalFigures(ticker: string): SignalFigures | null {
  const base = companyFigures(ticker);
  const latest = seriesFor(ticker).at(-1);
  if (!base || !latest) return null;
  return {
    roePct: base.roePct,
    debtToEquity: base.debtToEquity,
    dividendYieldPct: base.dividendYieldPct,
    fairValueFactor: base.fairValue / latest.close,
  };
}

function utcTimestamp(date: string, hour: number): string {
  return `${date}T${String(hour).padStart(2, "0")}:00:00.000Z`;
}

function shiftDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Full five-pillar request for the stateless /calculations/recommendation engine. */
export function signalRequest(ticker: string, asOfDate: string = LAST_TRADE_DATE): BuyHoldSellRecommendationRequest | null {
  ticker = canonicalTickerFor(ticker);
  const fundamentals = signalFigures(ticker);
  const latest = quoteOn(ticker, asOfDate);
  if (!fundamentals || !latest) return null;
  const rows = seriesFor(ticker).filter((row) => row.tradeDate <= latest.date);
  const asOf = utcTimestamp(latest.date, 16);
  const observed = utcTimestamp(latest.date, 15);
  const label = `${sourceName(MARKET_SOURCE)} (${MARKET_SOURCE}); ${ticker}`;

  const request: BuyHoldSellRecommendationRequest = {
    issuer_code: ticker,
    company_name: shareProfile(ticker).name,
    as_of: asOf,
    valuation_fair_value_per_share: (latest.close * fundamentals.fairValueFactor).toFixed(2),
    valuation_current_share_price: String(latest.close),
    valuation_currency_code: "TZS",
    valuation_observed_at: observed,
    valuation_source_reference: `${label}; fair value ${fundamentals.fairValueFactor.toFixed(3)} x close`,
    valuation_price_observed_at: observed,
    valuation_price_source_reference: `${label}; close ${latest.date}`,
    return_on_equity_pct: String(fundamentals.roePct),
    debt_to_equity: fundamentals.debtToEquity.toFixed(2),
    financial_quality_observed_at: observed,
    financial_quality_source_reference: `${label}; company figures`,
    dividend_yield_pct: String(fundamentals.dividendYieldPct),
    dividends_observed_at: observed,
    dividends_source_reference: `${label}; dividends`,
  };

  const baselineDate = shiftDays(latest.date, -90);
  const baseline = [...rows].reverse().find((row) => row.tradeDate <= baselineDate);
  if (baseline) {
    request.price_trend_pct = ((latest.close / baseline.close - 1) * 100).toFixed(4);
    request.market_trend_observed_at = observed;
    request.market_trend_source_reference = `${label}; ${baseline.tradeDate} to ${latest.date}`;
  }

  const window = rows.slice(-61);
  if (window.length >= 21) {
    const returns = dailyReturns(window.map((row) => row.close));
    const sessions = window.slice(1);
    // Amihud's measure is an average over days with trading, as in the API's liquidity calculation.
    const impact = returns.flatMap((value, i) => sessions[i].turnover > 0 ? [Math.abs(value) / (sessions[i].turnover / 1_000_000)] : []);
    if (impact.length) {
      request.zero_trading_day_ratio = (sessions.filter((row) => row.volume === 0).length / sessions.length).toFixed(4);
      request.amihud_illiquidity_per_tzs_million = (impact.reduce((sum, value) => sum + value, 0) / impact.length).toFixed(6);
      request.liquidity_observed_at = observed;
      request.liquidity_source_reference = `${label}; last ${sessions.length} sessions to ${latest.date}`;
    }
  }
  return request;
}

export interface WeightedShare { ticker: string; weight: number }

/** Keeps only listed shares with a positive weight, for the risk-import CSV. */
export function riskBasket(holdings: ReadonlyArray<{ assetId: string; weightPercent: number | null }>): WeightedShare[] {
  return holdings
    .filter((h) => isListedShare(h.assetId) && h.weightPercent !== null && h.weightPercent > 0)
    .map((h) => ({ ticker: canonicalTickerFor(h.assetId), weight: h.weightPercent as number }));
}
