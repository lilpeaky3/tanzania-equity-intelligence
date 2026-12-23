import { describe, expect, it } from "vitest";

import { buildSyntheticDashboardSnapshot } from "./synthetic-dashboard-data";

describe("synthetic dashboard snapshot", () => {
  it("builds a labelled, aligned sample-market overview", () => {
    const snapshot = buildSyntheticDashboardSnapshot();

    expect(snapshot.sourceCode).toBe("TEI_SYNTHETIC_DEMO");
    expect(snapshot.instrumentCount).toBe(40);
    expect(snapshot.observationCount).toBe(10_000);
    expect(snapshot.tradingDays).toBe(250);
    expect(snapshot.chart).toHaveLength(250);
    expect(snapshot.chart[0].value).toBeCloseTo(100, 8);
    expect(snapshot.movers).toHaveLength(40);
    expect(snapshot.movers[0].changePct).toBeGreaterThanOrEqual(snapshot.movers.at(-1)!.changePct);
    expect(snapshot.turnover).toBeGreaterThan(0);
    expect(snapshot.volume).toBeGreaterThan(0);
  });
});
