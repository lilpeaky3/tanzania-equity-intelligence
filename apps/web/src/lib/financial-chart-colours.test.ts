import { describe, expect, it } from "vitest";

import {
  FINANCIAL_CHART_COLOURS,
  finiteChartValue,
  financialChartColour,
  financialChartDirection,
} from "./financial-chart-colours";

describe("financial chart colours", () => {
  it("classifies rising, falling and unchanged consecutive movements", () => {
    expect(financialChartDirection(101, 100)).toBe("positive");
    expect(financialChartDirection(99, 100)).toBe("negative");
    expect(financialChartDirection(100, 100)).toBe("neutral");
  });

  it("supports positive, negative and zero values for returns and cash flows", () => {
    expect(financialChartDirection(0.05, undefined, "value")).toBe("positive");
    expect(financialChartDirection(-0.05, undefined, "value")).toBe("negative");
    expect(financialChartDirection(0, undefined, "value")).toBe("neutral");
  });

  it("uses neutral for missing, unavailable and invalid values", () => {
    expect(financialChartDirection(Number.NaN)).toBe("neutral");
    expect(finiteChartValue(Number.POSITIVE_INFINITY)).toBeNull();
    expect(financialChartColour(Number.NaN)).toBe(FINANCIAL_CHART_COLOURS.neutral);
  });

  it("returns mixed segment colours without applying one chart-wide value", () => {
    expect([
      financialChartColour(110, 100),
      financialChartColour(105, 110),
      financialChartColour(105, 105),
    ]).toEqual([
      FINANCIAL_CHART_COLOURS.positive,
      FINANCIAL_CHART_COLOURS.negative,
      FINANCIAL_CHART_COLOURS.neutral,
    ]);
  });
});
