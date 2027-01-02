import type { Metadata } from "next";
import { ENGINE_SOURCE } from "@/features/market-data/market-data";
import { Evidence } from "@/features/evidence/evidence";
import { marketFeed } from "@/lib/market-feed";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Evidence and readiness",
  description: "How TEI's models were checked, how they compare with real Bank of Tanzania auctions, and what is still missing.",
};

export default async function Page() {
  // If the feed cannot be read, the page describes what TEI shows without a DSE agreement.
  const source = await marketFeed().then((feed) => feed.source, () => ENGINE_SOURCE);
  return <Evidence engine={source === ENGINE_SOURCE} />;
}
