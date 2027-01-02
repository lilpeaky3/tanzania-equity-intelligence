import type { Metadata } from "next";
import { MarketGate } from "@/components/market-gate";
import { PortfolioAnalyticsView } from "@/features/portfolio-analytics/portfolio-analytics";

export const metadata: Metadata = {
  title: "Portfolio analytics",
  description: "Test portfolio construction, efficient frontier, concentration, correlation and through-cycle performance.",
};

export default function PortfolioAnalyticsViewPage() {
  return <MarketGate><PortfolioAnalyticsView /></MarketGate>;
}
