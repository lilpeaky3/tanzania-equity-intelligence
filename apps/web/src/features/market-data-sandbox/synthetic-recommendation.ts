import type { MarketBar } from "@/features/market-intelligence/market-intelligence-api";
import {
  liquidityRecommendationHandoff,
  marketTrendRecommendationHandoff,
  saveRecommendationHandoff,
  type RecommendationHandoff,
} from "@/features/recommendations/recommendation-handoff";
import { postEquityLiquidity, type EquityLiquidityResult } from "@/lib/calculation-api";

import { SANDBOX_SOURCE_CODE } from "./synthetic-market-constants";
import { dailyReturns, seriesFor, syntheticFundamentals } from "./synthetic-market-data";

const SIMULATION_NOTE = `${SANDBOX_SOURCE_CODE} simulation; not exchange-reported`;

/** The instrument's history in the same shape the stored-market-data API returns, so the
 *  standard trend and price handoff builder is used rather than a parallel implementation. */
export function syntheticBars(ticker: string): MarketBar[] {
  return seriesFor(ticker).map(row => ({
    trade_date: row.tradeDate,
    currency_code: "TZS",
    source_code: SANDBOX_SOURCE_CODE,
    source_record_reference: `TEI-SYNTHETIC-DEMO:${row.ticker}:${row.tradeDate}`,
    open_price: row.open,
    high_price: row.high,
    low_price: row.low,
    close_price: row.close,
    volume: row.volume,
    turnover: row.turnover,
  }));
}

/** Exchange sessions in the form the equity-liquidity calculation takes. */
export function syntheticSessions(ticker: string) {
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
 * Combines the market, liquidity and simulated-fundamental evidence for one synthetic
 * instrument into a single handoff. Every block names its subject and carries the
 * TEI_SYNTHETIC_DEMO provenance, so the Recommendation Center treats the whole package
 * as one internally consistent simulation.
 */
export function composeSyntheticHandoff(
  ticker: string,
  liquidity: { result: EquityLiquidityResult; calculatedAt: string },
): RecommendationHandoff | null {
  const fundamentals = syntheticFundamentals(ticker);
  const market = marketTrendRecommendationHandoff(ticker, syntheticBars(ticker));
  const sessions = syntheticSessions(ticker);
  // Liquidity is calculated now, but its evidence date is the final synthetic
  // trading session—not the wall-clock calculation time. Using the session date
  // keeps it at or before the recommendation as-of date.
  const series = seriesFor(ticker);
  const observedAt = new Date(`${series[series.length - 1].tradeDate}T23:59:59.000Z`).toISOString();
  const liquidityHandoff = liquidityRecommendationHandoff(
    liquidity.result,
    sessions,
    observedAt,
    ticker,
    false,
    `sources ${SANDBOX_SOURCE_CODE}`,
  );
  if (!fundamentals || !market || !liquidityHandoff) return null;
  return {
    ...market,
    ...liquidityHandoff,
    fairValue: fundamentals.fairValue.toFixed(2),
    valuationCurrencyCode: "TZS",
    valuationMethod: "SIMULATED",
    valuationIssuerCode: ticker,
    valuationSecurityCode: ticker,
    valuationSource: `${SIMULATION_NOTE}; simulated fair value for ${ticker}`,
    valuationObservedAt: observedAt,
    qualityRoePct: String(fundamentals.roePct),
    qualityDebtToEquity: fundamentals.debtToEquity.toFixed(2),
    qualityIssuerCode: ticker,
    qualityObservedAt: observedAt,
    qualitySource: `${SIMULATION_NOTE}; simulated fundamentals for ${ticker}`,
    dividendYieldPct: String(fundamentals.dividendYieldPct),
    dividendsIssuerCode: ticker,
    dividendsObservedAt: observedAt,
    dividendsSource: `${SIMULATION_NOTE}; simulated fundamentals for ${ticker}`,
  };
}

/** Runs the real liquidity calculation on the synthetic sessions and returns the full package. */
export async function buildSyntheticRecommendationHandoff(ticker: string): Promise<RecommendationHandoff> {
  const envelope = await postEquityLiquidity({ observations: syntheticSessions(ticker) });
  const handoff = composeSyntheticHandoff(ticker, {
    result: envelope.result,
    calculatedAt: envelope.calculated_at ?? new Date().toISOString(),
  });
  if (!handoff) throw new Error(`Could not build a complete simulation package for ${ticker}.`);
  return handoff;
}

/** Builds the package and stores it for the Recommendation Center. */
export async function prepareSyntheticRecommendation(ticker: string): Promise<void> {
  saveRecommendationHandoff(await buildSyntheticRecommendationHandoff(ticker));
}
