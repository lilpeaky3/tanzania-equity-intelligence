export type FinancialChartDirection = "positive" | "negative" | "neutral";
export type FinancialChartColourMode = "movement" | "value";

export const FINANCIAL_CHART_COLOURS = {
  positive: "#16845b",
  negative: "#b42318",
  neutral: "#6b7f7b",
} as const;

export function finiteChartValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function financialChartDirection(
  value: number,
  previousValue?: number,
  mode: FinancialChartColourMode = "movement",
): FinancialChartDirection {
  const finiteValue = finiteChartValue(value);
  if (finiteValue === null) return "neutral";

  if (mode === "value") {
    if (finiteValue > 0) return "positive";
    if (finiteValue < 0) return "negative";
    return "neutral";
  }

  const finitePrevious = finiteChartValue(previousValue);
  if (finitePrevious === null) return "neutral";
  if (finiteValue > finitePrevious) return "positive";
  if (finiteValue < finitePrevious) return "negative";
  return "neutral";
}

export function financialChartColour(
  value: number,
  previousValue?: number,
  mode: FinancialChartColourMode = "movement",
): string {
  return FINANCIAL_CHART_COLOURS[financialChartDirection(value, previousValue, mode)];
}
