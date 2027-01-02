import type { Metadata } from "next";
import { MarketGate } from "@/components/market-gate";
import MarketDataPage from "@/features/market-data/market-data-page";

export const metadata: Metadata = {
  title: "Market data",
  description: "Daily prices for every listed share, fund, bond and index.",
};

export default function Page() {
  return <MarketGate><MarketDataPage /></MarketGate>;
}
