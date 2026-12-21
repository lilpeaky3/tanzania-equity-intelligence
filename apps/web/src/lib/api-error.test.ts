import { describe, expect, it } from "vitest";

import { readableApiError } from "./api-error";

describe("readableApiError", () => {
  it("uses a string detail as is", () => {
    expect(readableApiError(JSON.stringify({ detail: "valuation_observed_at cannot be after as_of" }))).toBe(
      "valuation_observed_at cannot be after as_of",
    );
  });

  it("turns FastAPI validation arrays into field-level sentences", () => {
    const raw = JSON.stringify({
      detail: [
        { loc: ["body", "price_trend_pct"], msg: "Input should be a valid decimal", type: "decimal_parsing" },
        { loc: ["body", "zero_trading_day_ratio"], msg: "Input should be less than or equal to 1", type: "less_than_equal" },
      ],
    });
    expect(readableApiError(raw)).toBe(
      "price_trend_pct: Input should be a valid decimal; zero_trading_day_ratio: Input should be less than or equal to 1",
    );
  });

  it("passes plain-text bodies through and hides markup or raw JSON", () => {
    expect(readableApiError("Service temporarily unavailable", 503)).toBe("Service temporarily unavailable");
    expect(readableApiError("<html>502 Bad Gateway</html>", 502)).toBe("The calculation service could not complete the request (502).");
    expect(readableApiError('{"unexpected":true}', 500)).toBe("The calculation service could not complete the request (500).");
    expect(readableApiError("", 504)).toBe("The calculation service could not complete the request (504).");
  });
});
