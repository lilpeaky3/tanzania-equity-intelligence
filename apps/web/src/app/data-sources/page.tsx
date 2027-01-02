import type { Metadata } from "next";
import { ENGINE_SOURCE } from "@/features/market-data/market-data";
import { DataSources } from "@/features/data-sources/data-sources";
import { marketFeed } from "@/lib/market-feed";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Data sources",
  description: "Where every TEI figure comes from today, how real DSE prices go live, and a check for DSE files.",
};

export default async function Page() {
  // If the feed cannot be read, the page describes what TEI shows without a DSE agreement.
  const source = await marketFeed().then((feed) => feed.source, () => ENGINE_SOURCE);
  return <DataSources engine={source === ENGINE_SOURCE} />;
}
