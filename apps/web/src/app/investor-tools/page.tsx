import type { Metadata } from "next";
import { MarketGate } from "@/components/market-gate";
import { InvestorTools } from "@/features/investor-tools/investor-tools";

export const metadata: Metadata = {
  title: "Investor tools",
  description: "Market map, company check, watchlist, backtest and forecast.",
};

export default function Page() {
  return <MarketGate><InvestorTools /></MarketGate>;
}
