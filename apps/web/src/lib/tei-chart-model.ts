/** Pure helpers shared by TEI's interactive charts (no DOM access at import time). */

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export interface TooltipPlacementInput {
  pointX: number;
  pointY: number;
  boxWidth: number;
  boxHeight: number;
  containerWidth: number;
  containerHeight: number;
  offset?: number;
}

/** Places a tooltip beside the pointer and keeps it fully inside the chart. */
export function placeTooltip({ pointX, pointY, boxWidth, boxHeight, containerWidth, containerHeight, offset = 14 }: TooltipPlacementInput) {
  let left = pointX + offset;
  if (left + boxWidth > containerWidth) left = pointX - offset - boxWidth;
  let top = pointY - boxHeight - offset;
  if (top < 0) top = pointY + offset;
  return {
    left: Math.max(0, Math.min(left, Math.max(0, containerWidth - boxWidth))),
    top: Math.max(0, Math.min(top, Math.max(0, containerHeight - boxHeight))),
  };
}

/** Index of the value in a sorted-ascending list closest to `target`; -1 for an empty list. */
export function nearestIndex(values: readonly number[], target: number): number {
  if (!values.length) return -1;
  let low = 0;
  let high = values.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (values[mid] < target) low = mid; else high = mid;
  }
  return Math.abs(values[low] - target) <= Math.abs(values[high] - target) ? low : high;
}

export interface OhlcvPoint {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

type Raw = string | number | null | undefined;
const numberOrNull = (value: Raw): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * Builds a clean OHLCV series from API bars: drops rows with a missing or inconsistent
 * price (high below low, open/close outside the range), sorts by date and removes duplicates.
 * Nothing is estimated: a bar that fails the checks is left out, never repaired.
 */
export function toOhlcv(
  bars: ReadonlyArray<{ trade_date: string; open_price?: Raw; high_price?: Raw; low_price?: Raw; close_price?: Raw; volume?: Raw }>,
): OhlcvPoint[] {
  const byDate = new Map<string, OhlcvPoint>();
  for (const bar of bars) {
    const open = numberOrNull(bar.open_price);
    const high = numberOrNull(bar.high_price);
    const low = numberOrNull(bar.low_price);
    const close = numberOrNull(bar.close_price);
    if (open === null || high === null || low === null || close === null) continue;
    if (high < low || open > high || open < low || close > high || close < low) continue;
    byDate.set(bar.trade_date, { time: bar.trade_date, open, high, low, close, volume: Math.max(0, numberOrNull(bar.volume) ?? 0) });
  }
  return [...byDate.values()].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}

export function percentChange(from: number, to: number): number | null {
  return from ? ((to / from) - 1) * 100 : null;
}
