import {
  MARKET_SOURCE,
  market,
  TRADING_DAYS_PER_YEAR,
  dailyReturns,
  seriesFor,
  canonicalTickerFor,
  isListedShare,
} from "../market-data/market-data";

export interface AnalyticsHolding {
  ticker: string;
  shares: number;
  weight: number;
  marketValue: number;
  latestPrice: number;
  asOf: string;
}

export interface FrontierPoint {
  volatility: number;
  annualReturn: number;
  sharpe: number;
  weights: number[];
}

export interface PortfolioAnalytics {
  holdings: AnalyticsHolding[];
  dates: string[];
  portfolioReturns: number[];
  indexedPerformance: Array<{ date: string; value: number; drawdown: number }>;
  annualReturn: number;
  volatility: number;
  maxDrawdown: number;
  sharpe: number;
  riskFreeRateAnnual: number;
  averageDailyReturn: number;
  topOne: number;
  topThree: number;
  hhi: number;
  effectiveHoldings: number;
  correlations: number[][];
  frontier: FrontierPoint[];
  efficientFrontier: FrontierPoint[];
  minimumVariance: FrontierPoint;
  maximumSharpe: FrontierPoint;
  sourceCode: string;
}

export interface SavedTransaction {
  portfolio?: unknown;
  kind?: unknown;
  assetId?: unknown;
  quantity?: unknown;
}

export function holdingsFromTransactions(
  transactions: readonly SavedTransaction[],
  portfolioName = "Main portfolio",
): Array<{ ticker: string; shares: number }> {
  const positions = new Map<string, number>();
  for (const transaction of transactions) {
    if (transaction.portfolio !== portfolioName) continue;
    if (typeof transaction.assetId !== "string" || !isListedShare(transaction.assetId)) continue;
    if (typeof transaction.quantity !== "number" || !Number.isFinite(transaction.quantity)) continue;
    const signed = transaction.kind === "BUY" ? transaction.quantity : transaction.kind === "SELL" ? -transaction.quantity : 0;
    const ticker = canonicalTickerFor(transaction.assetId);
    positions.set(ticker, (positions.get(ticker) ?? 0) + signed);
  }
  return [...positions.entries()]
    .filter(([, shares]) => shares > 0)
    .map(([ticker, shares]) => ({ ticker, shares }));
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
}

function sampleVariance(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const average = mean(values);
  return values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1);
}

function covariance(left: readonly number[], right: readonly number[]): number {
  if (left.length < 2 || left.length !== right.length) return 0;
  const leftMean = mean(left);
  const rightMean = mean(right);
  return left.reduce((sum, value, index) => sum + (value - leftMean) * (right[index] - rightMean), 0) / (left.length - 1);
}

function correlation(left: readonly number[], right: readonly number[]): number {
  const denominator = Math.sqrt(sampleVariance(left) * sampleVariance(right));
  return denominator > 0 ? covariance(left, right) / denominator : 0;
}

function evaluateWeights(weights: number[], returns: number[][], riskFreeRateAnnual: number): FrontierPoint {
  const count = returns[0]?.length ?? 0;
  const portfolioReturns = Array.from({ length: count }, (_, day) =>
    weights.reduce((sum, weight, asset) => sum + weight * (returns[asset]?.[day] ?? 0), 0),
  );
  const dailyMean = mean(portfolioReturns);
  const volatility = Math.sqrt(sampleVariance(portfolioReturns) * TRADING_DAYS_PER_YEAR);
  const annualReturn = Math.pow(Math.max(0.000001, 1 + dailyMean), TRADING_DAYS_PER_YEAR) - 1;
  const sharpe = volatility > 0 ? (annualReturn - riskFreeRateAnnual) / volatility : 0;
  return { volatility, annualReturn, sharpe, weights };
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildPortfolioAnalytics(
  requestedHoldings: readonly { ticker: string; shares: number }[],
  frontierSamples = 1800,
  riskFreeRateAnnual = 0.05,
): PortfolioAnalytics | null {
  if (!Number.isFinite(riskFreeRateAnnual) || riskFreeRateAnnual < -1 || riskFreeRateAnnual > 1) {
    throw new Error("The annual risk-free rate must be between -100% and 100%.");
  }
  const normalized = new Map<string, number>();
  for (const holding of requestedHoldings) {
    if (!isListedShare(holding.ticker) || !Number.isFinite(holding.shares) || holding.shares <= 0) continue;
    const ticker = canonicalTickerFor(holding.ticker);
    normalized.set(ticker, (normalized.get(ticker) ?? 0) + holding.shares);
  }
  const holdingsInput = [...normalized.entries()]
    .map(([ticker, shares]) => ({ ticker, shares }))
    .slice(0, 12);
  if (holdingsInput.length < 2) return null;

  const assetRows = holdingsInput.map((holding) => {
    const rows = seriesFor(holding.ticker);
    return { ...holding, rows, closes: rows.map((row) => row.close), returns: dailyReturns(rows.map((row) => row.close)) };
  });
  const sharedLength = Math.min(...assetRows.map((asset) => asset.returns.length));
  if (sharedLength < 30) return null;
  const alignedReturns = assetRows.map((asset) => asset.returns.slice(-sharedLength));
  const latestPrices = assetRows.map((asset) => asset.rows[asset.rows.length - 1]);
  const marketValues = assetRows.map((asset, index) => asset.shares * latestPrices[index].close);
  const totalMarketValue = marketValues.reduce((sum, value) => sum + value, 0);
  if (!(totalMarketValue > 0)) return null;
  const weights = marketValues.map((value) => value / totalMarketValue);
  const dates = assetRows[0].rows.slice(-(sharedLength + 1)).map((row) => row.tradeDate);
  const portfolioReturns = Array.from({ length: sharedLength }, (_, day) =>
    weights.reduce((sum, weight, asset) => sum + weight * alignedReturns[asset][day], 0),
  );
  const cumulative = [{ date: dates[0], value: 100, drawdown: 0 }];
  let indexValue = 100;
  let peak = 100;
  let maxDrawdown = 0;
  for (let day = 0; day < portfolioReturns.length; day += 1) {
    indexValue *= 1 + portfolioReturns[day];
    peak = Math.max(peak, indexValue);
    const drawdown = indexValue / peak - 1;
    maxDrawdown = Math.min(maxDrawdown, drawdown);
    cumulative.push({ date: dates[day + 1] ?? dates[dates.length - 1], value: indexValue, drawdown });
  }
  const annualReturn = Math.pow(Math.max(0.000001, indexValue / 100), TRADING_DAYS_PER_YEAR / sharedLength) - 1;
  const volatility = Math.sqrt(sampleVariance(portfolioReturns) * TRADING_DAYS_PER_YEAR);
  const averageDailyReturn = mean(portfolioReturns);
  const sharpe = volatility > 0 ? (annualReturn - riskFreeRateAnnual) / volatility : 0;
  const sortedWeights = [...weights].sort((a, b) => b - a);
  const hhi = weights.reduce((sum, weight) => sum + weight * weight, 0);
  const correlations = alignedReturns.map((row) => alignedReturns.map((other) => correlation(row, other)));

  const evaluate = (candidateWeights: number[]) => evaluateWeights(candidateWeights, alignedReturns, riskFreeRateAnnual);
  const frontier: FrontierPoint[] = [];
  const equal = weights.map(() => 1 / weights.length);
  frontier.push(evaluate(equal), evaluate(weights));
  const random = seededRandom(20261220);
  for (let sample = 0; sample < frontierSamples; sample += 1) {
    const raw = weights.map(() => Math.pow(random(), 2.4));
    const total = raw.reduce((sum, value) => sum + value, 0);
    frontier.push(evaluate(raw.map((value) => value / total)));
  }
  const minimumVariance = frontier.reduce((best, point) => point.volatility < best.volatility ? point : best);
  const orderedFrontier = [...frontier].sort((left, right) => left.volatility - right.volatility);
  const efficientFrontier: FrontierPoint[] = [];
  let bestReturnAtLowerRisk = Number.NEGATIVE_INFINITY;
  for (const point of orderedFrontier) {
    if (point.annualReturn > bestReturnAtLowerRisk + 1e-9) {
      efficientFrontier.push(point);
      bestReturnAtLowerRisk = point.annualReturn;
    }
  }
  const maximumSharpe = frontier.reduce((best, point) => point.sharpe > best.sharpe ? point : best);

  return {
    holdings: assetRows.map((asset, index) => ({
      ticker: asset.ticker,
      shares: asset.shares,
      weight: weights[index],
      marketValue: marketValues[index],
      latestPrice: latestPrices[index].close,
      asOf: latestPrices[index].tradeDate,
    })),
    dates,
    portfolioReturns,
    indexedPerformance: cumulative,
    annualReturn,
    volatility,
    maxDrawdown,
    sharpe,
    riskFreeRateAnnual,
    averageDailyReturn,
    topOne: sortedWeights[0] ?? 0,
    topThree: sortedWeights.slice(0, 3).reduce((sum, weight) => sum + weight, 0),
    hhi,
    effectiveHoldings: hhi > 0 ? 1 / hhi : 0,
    correlations,
    frontier,
    efficientFrontier,
    minimumVariance,
    maximumSharpe,
    sourceCode: MARKET_SOURCE,
  };
}

/** The six largest shares by market value, with the same amount of money in each. */
export function leadingShares(amount = 10_000_000): Array<{ ticker: string; shares: number }> {
  return [...market().shares]
    .map((share) => ({ ticker: share.code, close: share.bars[share.bars.length - 1][3], local: share.segment !== null, size: share.sharesInIssue * share.bars[share.bars.length - 1][3] }))
    .filter((share) => share.local)
    .sort((a, b) => b.size - a.size)
    .slice(0, 6)
    .map(({ ticker, close }) => ({ ticker, shares: Math.max(1, Math.round(amount / close)) }));
}
