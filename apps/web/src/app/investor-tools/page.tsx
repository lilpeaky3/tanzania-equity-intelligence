import type { Metadata } from "next";
import { InvestorTools } from "@/features/investor-tools/investor-tools";

export const metadata: Metadata = {
  title: "Investor tools",
  description: "Market map, company check, watchlist, backtest and forecast on labelled synthetic market data.",
};

export default function Page() {
  return <InvestorTools />;
}
