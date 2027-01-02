import type { Metadata } from "next";
import { MarketGate } from "@/components/market-gate";
import { PortfolioStudioWorkspace } from "@/features/portfolio-studio/portfolio-studio-workspace";
import "@/features/portfolio-studio/portfolio-studio.css";

export const metadata: Metadata = {
  title: "Portfolio Management Studio",
  description: "Track multiple asset IDs, calculate portfolio allocation weights and review manual valuations.",
};

export default function PortfolioStudioPage() {
  return <MarketGate><PortfolioStudioWorkspace /></MarketGate>;
}
