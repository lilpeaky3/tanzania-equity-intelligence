import { describe, expect, it } from "vitest";
import { defaultTargetReturns, niceScale, sampleStdDev, splitFrontier } from "./chart-model";

describe("chart-model", () => {
  it("builds round ticks covering the data", () => {
    const scale = niceScale(97.3, 112.8);
    expect(scale.min).toBeLessThanOrEqual(97.3);
    expect(scale.max).toBeGreaterThanOrEqual(112.8);
    expect(scale.ticks.length).toBeGreaterThanOrEqual(3);
  });
  it("handles a flat series", () => {
    const scale = niceScale(100, 100);
    expect(scale.min).toBeLessThan(100);
    expect(scale.max).toBeGreaterThan(100);
  });
  it("generates targets spanning the asset means", () => {
    const targets = defaultTargetReturns([0.01, 0.03]);
    expect(targets).toHaveLength(8);
    expect(targets[0]).toBeLessThan(0.01);
    expect(targets[7]).toBeGreaterThan(0.03);
    expect(defaultTargetReturns([0.02, 0.02])).toEqual([]);
  });
  it("splits at the minimum variance point", () => {
    const split = splitFrontier([
      { volatility: 0.05, expectedReturn: 0.01 },
      { volatility: 0.03, expectedReturn: 0.02 },
      { volatility: 0.06, expectedReturn: 0.03 },
    ]);
    expect(split.minVariance?.volatility).toBe(0.03);
    expect(split.efficient).toHaveLength(2);
    expect(split.inefficient).toHaveLength(2);
  });
  it("computes sample standard deviation", () => {
    expect(sampleStdDev([1, 2, 3])).toBeCloseTo(1, 10);
  });
});
