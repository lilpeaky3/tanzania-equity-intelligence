import type { Metadata } from "next";
import { MarketGate } from "@/components/market-gate";
import { CompanyResearchWorkspace } from "@/features/company-research/company-research-workspace";

export const metadata: Metadata = {
  title: "Fundamental observation screener",
  description: "Filter approved, source-linked issuer financial observations.",
};

export default function EquityScreenerPage() {
  return <MarketGate><CompanyResearchWorkspace mode="screener" /></MarketGate>;
}
