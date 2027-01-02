export type TransactionKind = "BUY" | "SELL" | "DIVIDEND";

export interface PortfolioTransaction {
  id: string;
  portfolio: string;
  date: string;
  kind: TransactionKind;
  assetId: string;
  quantity: number;
  price: number;
  fees: number;
  note: string;
  /** Code of the market source the price came from. Absent for prices people type themselves. */
  sourceCode?: string;
}

export interface PortfolioPrice {
  portfolio: string;
  assetId: string;
  price: number;
  asOf: string;
  sourceCode?: string;
}

export interface PortfolioHoldingValue {
  marketValue: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isTransactionKind(value: unknown): value is TransactionKind {
  return value === "BUY" || value === "SELL" || value === "DIVIDEND";
}

function normalizeTransaction(value: unknown): PortfolioTransaction {
  if (!isRecord(value)) {
    throw new Error("Saved transaction is not an object.");
  }

  const { symbol, ...transaction } = value;
  const assetId = transaction.assetId ?? symbol;
  if (
    typeof transaction.id !== "string" ||
    typeof transaction.portfolio !== "string" ||
    typeof transaction.date !== "string" ||
    !isTransactionKind(transaction.kind) ||
    typeof assetId !== "string" ||
    typeof transaction.quantity !== "number" ||
    !Number.isFinite(transaction.quantity) ||
    typeof transaction.price !== "number" ||
    !Number.isFinite(transaction.price) ||
    typeof transaction.fees !== "number" ||
    !Number.isFinite(transaction.fees) ||
    typeof transaction.note !== "string"
  ) {
    throw new Error("Saved transaction has invalid or incomplete fields.");
  }

  return {
    id: transaction.id,
    portfolio: transaction.portfolio,
    date: transaction.date,
    kind: transaction.kind,
    assetId,
    quantity: transaction.quantity,
    price: transaction.price,
    fees: transaction.fees,
    note: transaction.note,
    ...(typeof transaction.sourceCode === "string" ? { sourceCode: transaction.sourceCode } : {}),
  };
}

function normalizePrice(value: unknown): PortfolioPrice {
  if (!isRecord(value)) {
    throw new Error("Saved valuation is not an object.");
  }

  const { symbol, ...price } = value;
  const assetId = price.assetId ?? symbol;
  if (
    typeof price.portfolio !== "string" ||
    typeof assetId !== "string" ||
    typeof price.price !== "number" ||
    !Number.isFinite(price.price) ||
    typeof price.asOf !== "string"
  ) {
    throw new Error("Saved valuation has invalid or incomplete fields.");
  }

  return { portfolio: price.portfolio, assetId, price: price.price, asOf: price.asOf, sourceCode: typeof price.sourceCode === "string" ? price.sourceCode : undefined };
}

export function normalizeSavedPortfolio(value: unknown): {
  transactions: PortfolioTransaction[];
  prices: PortfolioPrice[];
} | null {
  if (!isRecord(value)) return null;

  if (!Array.isArray(value.transactions) || !Array.isArray(value.prices)) return null;

  return {
    transactions: value.transactions.map(normalizeTransaction),
    prices: value.prices.map(normalizePrice),
  };
}

export function calculateAssetWeights<T extends PortfolioHoldingValue>(
  holdings: readonly T[],
): { totalMarketValue: number | null; holdings: Array<T & { weightPercent: number | null }> } {
  if (holdings.length === 0) {
    return { totalMarketValue: 0, holdings: [] };
  }

  const allValued = holdings.every((holding) => holding.marketValue !== null);
  const totalMarketValue = allValued
    ? holdings.reduce((total, holding) => total + (holding.marketValue ?? 0), 0)
    : null;
  const canCalculateWeights = totalMarketValue !== null && totalMarketValue > 0;

  return {
    totalMarketValue,
    holdings: holdings.map((holding) => ({
      ...holding,
      weightPercent:
        canCalculateWeights && holding.marketValue !== null
          ? (holding.marketValue / totalMarketValue) * 100
          : null,
    })),
  };
}
