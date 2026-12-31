/**
 * Sandbox ↔ portfolio bridge.
 *
 * Turns the deterministic TEI_SYNTHETIC_DEMO series into ordinary portfolio
 * records (transactions and valuation prices) so every downstream feature —
 * weights, P/L, exports, risk import and the BUY/HOLD/SELL engine — can be
 * exercised with realistic, internally consistent data. Everything created here
 * carries `sourceCode: TEI_SYNTHETIC_DEMO` so the interface can label it as test
 * data; calculations treat it exactly like any other holding.
 */

import type { BuyHoldSellRecommendationRequest } from "@/lib/calculation-api";
import type { PortfolioPrice, PortfolioTransaction } from "@/features/portfolio-studio/portfolio-studio-model";
import { SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE, SANDBOX_SOURCE_CODE, SANDBOX_TICKERS, isSandboxTicker, canonicalTickerFor } from "./synthetic-market-constants";
import { dailyReturns, seriesFor, syntheticFundamentals, type SandboxRow } from "./synthetic-market-data";

export const SANDBOX_SAMPLE_NOTE = "Sandbox sample portfolio";

export function isSandboxAsset(assetId: string): boolean {
  return isSandboxTicker(assetId);
}

export interface SandboxQuote { date: string; close: number }

/** Close on the requested date, or on the last trading day before it. */
export function sandboxQuote(ticker: string, date: string): SandboxQuote | null {
  let found: SandboxRow | null = null;
  for (const row of seriesFor(ticker)) {
    if (row.tradeDate <= date) found = row; else break;
  }
  return found ? { date: found.tradeDate, close: found.close } : null;
}

export function sandboxLatestQuote(ticker: string): SandboxQuote | null {
  return sandboxQuote(ticker, SANDBOX_LAST_DATE);
}

export function sandboxPrice(portfolio: string, ticker: string, quote: SandboxQuote): PortfolioPrice {
  return { portfolio, assetId: canonicalTickerFor(ticker), price: quote.close, asOf: quote.date, sourceCode: SANDBOX_SOURCE_CODE };
}

export type SandboxBuyResult = { transaction: PortfolioTransaction; quote: SandboxQuote } | { error: string };

/** A BUY priced at the sandbox close on (or before) `date`. */
export function sandboxBuy(input: { portfolio: string; ticker: string; date: string; quantity: number; id: string; note?: string }): SandboxBuyResult {
  if (!isSandboxAsset(input.ticker)) return { error: `${input.ticker} is not a sandbox instrument; use a registered -SIM identity.` };
  const ticker = canonicalTickerFor(input.ticker);
  if (!input.portfolio.trim()) return { error: "Enter a portfolio name." };
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) return { error: "Enter a whole number of shares greater than zero." };
  if (input.date < SANDBOX_FIRST_DATE || input.date > SANDBOX_LAST_DATE) return { error: `Choose a date between ${SANDBOX_FIRST_DATE} and ${SANDBOX_LAST_DATE}.` };
  const quote = sandboxQuote(ticker, input.date);
  if (!quote) return { error: "No sandbox price exists for that date." };
  return {
    quote,
    transaction: {
      id: input.id, portfolio: input.portfolio.trim(), date: input.date, kind: "BUY", assetId: ticker,
      quantity: input.quantity, price: quote.close, fees: 0,
      note: input.note ?? `Sandbox close ${quote.date}; synthetic test data`, sourceCode: SANDBOX_SOURCE_CODE,
    },
  };
}

const SAMPLE_BASKET: ReadonlyArray<{ ticker: string; share: number }> = [
  { ticker: "NMB-SIM", share: 0.25 }, { ticker: "DSE-SIM", share: 0.2 }, { ticker: "NICO-SIM", share: 0.2 },
  { ticker: "USL-SIM", share: 0.15 }, { ticker: "TPCC-SIM", share: 0.1 }, { ticker: "TEI-SIM-33", share: 0.1 },
];
const SAMPLE_BUDGET_TZS = 10_000_000;

/**
 * A realistic activity history: a staged build-up, two part-sales and dividends,
 * so P/L, realised proceeds, weights and dividend totals are all non-trivial.
 */
export function sandboxSamplePortfolio(portfolio: string, newId: () => string): { transactions: PortfolioTransaction[]; prices: PortfolioPrice[] } {
  const transactions: PortfolioTransaction[] = [];
  const prices: PortfolioPrice[] = [];
  const tag = { sourceCode: SANDBOX_SOURCE_CODE } as const;
  SAMPLE_BASKET.forEach(({ ticker, share }, index) => {
    const first = sandboxQuote(ticker, "2026-03-02");
    const second = sandboxQuote(ticker, "2026-07-01");
    const latest = sandboxLatestQuote(ticker);
    if (!first || !second || !latest) return;
    const q1 = Math.max(1, Math.round((SAMPLE_BUDGET_TZS * share * 0.6) / first.close));
    const q2 = Math.max(1, Math.round((SAMPLE_BUDGET_TZS * share * 0.4) / second.close));
    transactions.push({ id: newId(), portfolio, date: first.date, kind: "BUY", assetId: ticker, quantity: q1, price: first.close, fees: 0, note: `${SANDBOX_SAMPLE_NOTE}: initial position`, ...tag });
    transactions.push({ id: newId(), portfolio, date: second.date, kind: "BUY", assetId: ticker, quantity: q2, price: second.close, fees: 0, note: `${SANDBOX_SAMPLE_NOTE}: top-up`, ...tag });
    let held = q1 + q2;
    if (index < 2) {
      const sale = sandboxQuote(ticker, "2026-10-01");
      if (sale) {
        const sold = Math.max(1, Math.floor(held / 4));
        transactions.push({ id: newId(), portfolio, date: sale.date, kind: "SELL", assetId: ticker, quantity: sold, price: sale.close, fees: 0, note: `${SANDBOX_SAMPLE_NOTE}: part sale`, ...tag });
        held -= sold;
      }
    }
    if (index % 2 === 0) {
      const pay = sandboxQuote(ticker, "2026-09-15");
      if (pay) transactions.push({ id: newId(), portfolio, date: pay.date, kind: "DIVIDEND", assetId: ticker, quantity: 0, price: Math.round(held * pay.close * 0.02), fees: 0, note: `${SANDBOX_SAMPLE_NOTE}: dividend (2% of value)`, ...tag });
    }
    prices.push(sandboxPrice(portfolio, ticker, latest));
  });
  transactions.sort((a, b) => a.date.localeCompare(b.date));
  return { transactions, prices };
}

/* ------------------------------------------------------------ Signal inputs */

export interface SandboxFundamentals { roePct: number; debtToEquity: number; dividendYieldPct: number; fairValueFactor: number }

/**
 * Fundamentals for a sandbox instrument. They come from the same
 * `syntheticFundamentals` the Recommendation Center uses, so one instrument gets
 * one set of invented values (and one signal) everywhere. They describe no real company.
 */
export function sandboxFundamentals(ticker: string): SandboxFundamentals | null {
  const base = syntheticFundamentals(ticker);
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
export function sandboxSignalRequest(ticker: string, asOfDate: string = SANDBOX_LAST_DATE): BuyHoldSellRecommendationRequest | null {
  ticker = canonicalTickerFor(ticker);
  const fundamentals = sandboxFundamentals(ticker);
  const latest = sandboxQuote(ticker, asOfDate);
  if (!fundamentals || !latest) return null;
  const rows = seriesFor(ticker).filter((row) => row.tradeDate <= latest.date);
  const asOf = utcTimestamp(latest.date, 16);
  const observed = utcTimestamp(latest.date, 15);
  const label = `TEI_SYNTHETIC_DEMO synthetic test data; ${ticker}`;

  const request: BuyHoldSellRecommendationRequest = {
    issuer_code: ticker,
    company_name: `Synthetic test company ${ticker}`,
    as_of: asOf,
    valuation_fair_value_per_share: (latest.close * fundamentals.fairValueFactor).toFixed(2),
    valuation_current_share_price: String(latest.close),
    valuation_currency_code: "TZS",
    valuation_observed_at: observed,
    valuation_source_reference: `${label}; invented fair value (${fundamentals.fairValueFactor.toFixed(3)} x close); not a valuation of any company`,
    valuation_price_observed_at: observed,
    valuation_price_source_reference: `${label}; close ${latest.date}`,
    return_on_equity_pct: String(fundamentals.roePct),
    debt_to_equity: fundamentals.debtToEquity.toFixed(2),
    financial_quality_observed_at: observed,
    financial_quality_source_reference: `${label}; invented fundamentals`,
    dividend_yield_pct: String(fundamentals.dividendYieldPct),
    dividends_observed_at: observed,
    dividends_source_reference: `${label}; invented dividend yield`,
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
    const amihud = returns.reduce((sum, value, i) => sum + Math.abs(value) / (sessions[i].turnover / 1_000_000), 0) / returns.length;
    request.zero_trading_day_ratio = (sessions.filter((row) => row.volume === 0).length / sessions.length).toFixed(4);
    request.amihud_illiquidity_per_tzs_million = amihud.toFixed(6);
    request.liquidity_observed_at = observed;
    request.liquidity_source_reference = `${label}; last ${sessions.length} sessions to ${latest.date}`;
  }
  return request;
}

export interface WeightedSandboxAsset { ticker: string; weight: number }

/** Keeps only sandbox holdings with a positive weight, for the risk-import CSV. */
export function sandboxRiskBasket(holdings: ReadonlyArray<{ assetId: string; weightPercent: number | null }>): WeightedSandboxAsset[] {
  return holdings
    .filter((h) => isSandboxAsset(h.assetId) && h.weightPercent !== null && h.weightPercent > 0)
    .map((h) => ({ ticker: canonicalTickerFor(h.assetId), weight: h.weightPercent as number }));
}
