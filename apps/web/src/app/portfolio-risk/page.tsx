import type { Metadata } from "next";
import { MarketGate } from "@/components/market-gate";
import { PortfolioRiskWorkspace } from "@/features/portfolio-risk/portfolio-risk-workspace";

export const metadata: Metadata = {
  title: "Portfolio risk workspace",
  description:
    "Explore portfolio exposures, drawdown analysis and transparent hypothetical stress scenarios for Tanzanian financial research.",
};

export default function PortfolioRiskPage() {
  return <MarketGate><PortfolioRiskWorkspace /></MarketGate>;
}
