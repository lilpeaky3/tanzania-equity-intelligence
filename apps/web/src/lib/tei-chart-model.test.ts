import { describe, expect, it } from "vitest";
import { nearestIndex, percentChange, placeTooltip, toOhlcv } from "./tei-chart-model";

describe("placeTooltip", () => {
  const base = { boxWidth: 100, boxHeight: 50, containerWidth: 400, containerHeight: 200 };
  it("sits above and to the right of the pointer when there is room", () => {
    expect(placeTooltip({ ...base, pointX: 100, pointY: 120 })).toEqual({ left: 114, top: 56 });
  });
  it("flips left near the right edge and below near the top", () => {
    const p = placeTooltip({ ...base, pointX: 380, pointY: 10 });
    expect(p.left).toBe(266);
    expect(p.top).toBe(24);
  });
  it("never leaves the container", () => {
    const p = placeTooltip({ ...base, pointX: 0, pointY: 400 });
    expect(p.left).toBeGreaterThanOrEqual(0);
    expect(p.top).toBeLessThanOrEqual(150);
  });
});

describe("nearestIndex", () => {
  it("finds the closest value", () => {
    expect(nearestIndex([0, 10, 20, 30], 14)).toBe(1);
    expect(nearestIndex([0, 10, 20, 30], 16)).toBe(2);
    expect(nearestIndex([0, 10, 20, 30], -5)).toBe(0);
    expect(nearestIndex([0, 10, 20, 30], 99)).toBe(3);
    expect(nearestIndex([5], 1)).toBe(0);
    expect(nearestIndex([], 1)).toBe(-1);
  });
});

describe("toOhlcv", () => {
  const good = { trade_date: "2026-01-02", open_price: "10", high_price: "12", low_price: "9", close_price: "11", volume: "500" };
  it("converts numeric strings and sorts by date", () => {
    const out = toOhlcv([{ ...good, trade_date: "2026-01-05" }, good]);
    expect(out.map(p => p.time)).toEqual(["2026-01-02", "2026-01-05"]);
    expect(out[0]).toMatchObject({ open: 10, high: 12, low: 9, close: 11, volume: 500 });
  });
  it("drops missing or inconsistent bars instead of repairing them", () => {
    expect(toOhlcv([{ ...good, open_price: null }])).toEqual([]);
    expect(toOhlcv([{ ...good, high_price: "8" }])).toEqual([]);
    expect(toOhlcv([{ ...good, close_price: "13" }])).toEqual([]);
  });
  it("keeps one bar per date and treats a missing volume as zero", () => {
    const out = toOhlcv([good, { ...good, close_price: "10", volume: undefined }]);
    expect(out).toHaveLength(1);
    expect(out[0].close).toBe(10);
    expect(out[0].volume).toBe(0);
  });
});

describe("percentChange", () => {
  it("computes and guards zero", () => {
    expect(percentChange(100, 110)).toBeCloseTo(10);
    expect(percentChange(0, 5)).toBeNull();
  });
});
