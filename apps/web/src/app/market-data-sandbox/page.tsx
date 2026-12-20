import type { Metadata } from "next";
import MarketDataSandboxPage from "@/features/market-data-sandbox/market-data-sandbox-page";

export const metadata: Metadata = {
  title: "DSE Data Sandbox",
  description: "Synthetic market-data exploration and interface testing workspace.",
};

export default function Page() {
  return <MarketDataSandboxPage />;
}
