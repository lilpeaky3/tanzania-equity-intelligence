export type Scale = { min: number; max: number; ticks: number[] };

/** Round-number axis ticks that always cover [min, max]. */
export function niceScale(min: number, max: number, targetTicks = 5): Scale {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 1, ticks: [0, 1] };
  if (min === max) {
    const pad = Math.abs(min) * 0.05 || 1;
    min -= pad;
    max += pad;
  }
  const rawStep = (max - min) / Math.max(targetTicks - 1, 1);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const residual = rawStep / magnitude;
  const step = (residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10) * magnitude;
  const lo = Math.floor(min / step + 1e-9) * step;
  const hi = Math.ceil(max / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let value = lo; value <= hi + step / 2; value += step) {
    ticks.push(Number(value.toPrecision(12)));
  }
  return { min: lo, max: hi, ticks };
}

export type Frame = { width: number; height: number; left: number; right: number; top: number; bottom: number };

export function project(value: number, scale: Scale, from: number, to: number): number {
  const span = scale.max - scale.min || 1;
  return from + ((value - scale.min) / span) * (to - from);
}

export function linePath(points: ReadonlyArray<{ x: number; y: number }>): string {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(" ");
}

export function mean(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0) / (values.length || 1);
}

export function sampleStdDev(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((total, value) => total + (value - m) ** 2, 0) / (values.length - 1));
}

/** Evenly spaced feasible targets across the assets' mean returns, used when none are typed. */
export function defaultTargetReturns(assetMeans: readonly number[], count = 8): number[] {
  const finite = assetMeans.filter(Number.isFinite);
  if (finite.length === 0 || count < 2) return [];
  const lo = Math.min(...finite);
  const hi = Math.max(...finite);
  if (lo === hi) return [];
  const pad = (hi - lo) * 0.1;
  const start = lo - pad;
  const end = hi + pad;
  return Array.from({ length: count }, (_, index) =>
    Number((start + ((end - start) * index) / (count - 1)).toPrecision(8)),
  );
}

export type FrontierPlotPoint = { volatility: number; expectedReturn: number };

/** Splits points into the efficient branch (at or above minimum variance) and the inefficient one. */
export function splitFrontier(points: readonly FrontierPlotPoint[]) {
  const sorted = [...points].sort((a, b) => a.expectedReturn - b.expectedReturn);
  if (sorted.length === 0) return { minVariance: null, efficient: [], inefficient: [] };
  let minIndex = 0;
  sorted.forEach((point, index) => {
    if (point.volatility < sorted[minIndex].volatility) minIndex = index;
  });
  return {
    minVariance: sorted[minIndex],
    inefficient: sorted.slice(0, minIndex + 1),
    efficient: sorted.slice(minIndex),
  };
}
