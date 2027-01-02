import type { MarketBar } from "@/features/market-intelligence/market-intelligence-api";
import {
  liquidityRecommendationHandoff,
  marketTrendRecommendationHandoff,
  saveRecommendationHandoff,
  sessionEnd,
  type RecommendationHandoff,
} from "@/features/recommendations/recommendation-handoff";
import { postEquityLiquidity, type EquityLiquidityResult } from "@/lib/calculation-api";
import { MARKET_SOURCE, companyFigures, dailyReturns, seriesFor, sourceName } from "./market-data";

/** The share's history in the shape the stored-market-data API returns, so the
 *  standard trend and price handoff builder is used rather than a second one. */
export function shareBars(ticker: string): MarketBar[] {
  return seriesFor(ticker).map(row => ({
    trade_date: row.tradeDate,
    currency_code: "TZS",
    source_code: MARKET_SOURCE,
    source_record_reference: `${MARKET_SOURCE}:bar:${row.ticker}:${row.tradeDate}`,
    open_price: row.open,
    high_price: row.high,
    low_price: row.low,
    close_price: row.close,
    volume: row.volume,
    turnover: row.turnover,
  }));
}

/** Exchange sessions in the form the equity-liquidity calculation takes. */
export function shareSessions(ticker: string) {
  const series = seriesFor(ticker);
  const returns = dailyReturns(series.map(row => row.close));
  return returns.map((value, index) => ({
    session_date: series[index + 1].tradeDate,
    simple_return: value.toFixed(8),
    traded_value: String(series[index + 1].turnover),
    traded_volume: String(series[index + 1].volume),
  }));
}

/**
 * Combines the market, liquidity and company evidence for one share into a single handoff.
 * Every block names its subject and its source, so the Recommendation Center can check that the
 * whole package belongs together.
 */
export function composeShareEvidence(
  ticker: string,
  liquidity: { result: EquityLiquidityResult; calculatedAt: string },
): RecommendationHandoff | null {
  const company = companyFigures(ticker);
  const market = marketTrendRecommendationHandoff(ticker, shareBars(ticker));
  const series = seriesFor(ticker);
  if (!company || !market || !series.length) return null;
  // Liquidity is calculated now, but its evidence date is the final session, not the clock time
  // of the calculation. That keeps it at or before the recommendation's as-of date.
  const observedAt = sessionEnd(series[series.length - 1].tradeDate);
  const liquidityHandoff = liquidityRecommendationHandoff(
    liquidity.result, shareSessions(ticker), observedAt, ticker, false, `sources ${MARKET_SOURCE}`,
  );
  if (!liquidityHandoff) return null;
  const source = (figure: string) => `${sourceName(MARKET_SOURCE)} (${MARKET_SOURCE}); ${figure} for ${ticker}`;
  return {
    ...market,
    ...liquidityHandoff,
    fairValue: company.fairValue.toFixed(2),
    valuationCurrencyCode: "TZS",
    valuationMethod: "MODEL",
    valuationIssuerCode: ticker,
    valuationSecurityCode: ticker,
    valuationSource: source("fair value from earnings, book value and average price"),
    valuationObservedAt: observedAt,
    qualityRoePct: String(company.roePct),
    qualityDebtToEquity: company.debtToEquity.toFixed(2),
    qualityIssuerCode: ticker,
    qualityObservedAt: observedAt,
    qualitySource: source("company figures"),
    dividendYieldPct: String(company.dividendYieldPct),
    dividendsIssuerCode: ticker,
    dividendsObservedAt: observedAt,
    dividendsSource: source("dividends"),
  };
}

/** Runs the liquidity calculation on the share's sessions and returns the full package. */
export async function buildShareEvidence(ticker: string): Promise<RecommendationHandoff> {
  if (!companyFigures(ticker)) throw new Error(`Company figures for ${ticker} are not in the market feed. Use an approved issuer report instead.`);
  if (!seriesFor(ticker).some(row => row.volume > 0)) throw new Error(`${ticker} has not traded in this period, so it cannot be scored.`);
  const envelope = await postEquityLiquidity({ observations: shareSessions(ticker) });
  const handoff = composeShareEvidence(ticker, {
    result: envelope.result,
    calculatedAt: envelope.calculated_at ?? new Date().toISOString(),
  });
  if (!handoff) throw new Error(`Could not collect complete evidence for ${ticker}.`);
  return handoff;
}

/** Builds the package and stores it for the Recommendation Center. */
export async function sendShareEvidence(ticker: string): Promise<void> {
  saveRecommendationHandoff(await buildShareEvidence(ticker));
}
