import type { StressScenario } from "./types";

/** A shock that applies to the largest holding only. */
export const LARGEST_HOLDING = "largest-holding";

const equity = (banking: string, consumer: string, industrial: string, telecom: string, other = "0") => ({
  Banking: banking, "Financial services": banking, Consumer: consumer, Industrial: industrial, Telecom: telecom, Services: other, Energy: other,
});

/**
 * Starting points for stress tests. Shocks are set by sector and become one editable number for
 * each holding. They are assumptions, not estimates or reconstructions of a past crisis.
 */
export const SCENARIO_PRESETS: readonly StressScenario[] = [
  {
    id: "broad-equity-selloff", name: "Broad equity sell-off", kind: "market_decline",
    assumption: "Hypothetical broad risk-off move that hits every share equally.",
    assetShockPercent: equity("-20", "-20", "-20", "-20", "-20"),
  },
  {
    id: "rates-higher", name: "Interest rates rise", kind: "rates_up",
    assumption: "Parallel yield increase of 200 basis points. Enter security-level price impacts; no duration or rate sensitivity is inferred.",
    assetShockPercent: equity("-3", "-2", "-4", "-3", "-3"),
  },
  {
    id: "rates-lower", name: "Interest rates fall", kind: "rates_down",
    assumption: "Parallel yield decrease of 150 basis points. Enter security-level price impacts; no duration or rate sensitivity is inferred.",
    assetShockPercent: equity("3", "2", "3", "2", "2"),
  },
  {
    id: "inflation-shock", name: "Inflation shock", kind: "inflation",
    assumption: "Hypothetical inflation surprise of 3 percentage points. Impacts shown are editable assumptions, not estimated sensitivities.",
    assetShockPercent: equity("-5", "-9", "-6", "-3", "-5"),
  },
  {
    id: "currency-depreciation", name: "TZS depreciation", kind: "currency",
    assumption: "Hypothetical 15% TZS depreciation. No foreign-currency revenues, liabilities or translation exposures are assumed.",
    assetShockPercent: equity("-4", "-7", "-10", "-5", "-6"),
  },
  {
    id: "materials-sector-shock", name: "Industrial sector shock", kind: "sector",
    assumption: "Hypothetical 25% price fall for industrial shares. This is a direct scenario input, not a sector beta estimate.",
    assetShockPercent: { Industrial: "-25" },
  },
  {
    id: "single-name-shock", name: "Single-instrument shock", kind: "instrument",
    assumption: "Hypothetical 35% fall in the largest holding. Change any holding's shock below.",
    assetShockPercent: { [LARGEST_HOLDING]: "-35" },
  },
  {
    id: "combined-shock", name: "Combined downside", kind: "combined",
    assumption: "Combined hypothetical equity, rate and currency pressures. Each holding impact is entered directly and applied once.",
    assetShockPercent: equity("-22", "-25", "-30", "-20", "-25"),
  },
];
