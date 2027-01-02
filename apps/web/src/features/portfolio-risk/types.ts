export type ScenarioKind =
  | "market_decline"
  | "rates_up"
  | "rates_down"
  | "inflation"
  | "currency"
  | "sector"
  | "instrument"
  | "combined";

export interface StressScenario {
  id: string;
  name: string;
  kind: ScenarioKind;
  assumption: string;
  assetShockPercent: Record<string, string>;
}

export interface StressScenarioResult {
  scenarioId: string;
  initialValueTzs: number;
  stressedValueTzs: number;
  absoluteChangeTzs: number;
  impactPercent: number;
  assetContributions: Array<{
    assetId: string;
    estimatedImpactTzs: number;
  }>;
  methodVersion: string;
  source: "engine";
}

export interface PortfolioRiskDataset {
  portfolioReturns: number[];
}
