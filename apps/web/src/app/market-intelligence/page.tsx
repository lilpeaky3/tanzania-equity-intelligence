import type { Metadata } from "next";
import { MarketGate } from "@/components/market-gate";
import { MarketIntelligenceWorkspace } from "@/features/market-intelligence/market-intelligence-workspace";
import "@/features/market-intelligence/market-intelligence.css";

export const metadata: Metadata = {
  title: "DSE market intelligence",
  description: "Authenticated, rights-filtered market-data coverage and historical DSE equity observations.",
};

export default function MarketIntelligencePage() {
  return <MarketGate><MarketIntelligenceWorkspace /></MarketGate>;
}
