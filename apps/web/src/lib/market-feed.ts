import type { MarketFeed } from "@/features/market-data/market-data";

/** How long a page may reuse the feed. New figures come once a day, so this only limits the delay. */
export const FEED_SECONDS = 600;
export const FEED_CACHE = `public, max-age=60, s-maxage=${FEED_SECONDS}, stale-while-revalidate=3600`;

/**
 * The market feed from the TEI API, which chooses between DSE and the market engine.
 *
 * Without an API (local work, tests and previews) the snapshot made by scripts/market-snapshot.py
 * is used. A configured API that fails is an error, never a silent switch to the snapshot.
 */
export async function marketFeed(): Promise<MarketFeed> {
  const base = process.env.TEI_API_BASE_URL;
  const secret = process.env.TEI_API_SHARED_SECRET;
  if (!base || !secret) {
    return (await import("@/data/market-snapshot.json")).default as unknown as MarketFeed;
  }
  const response = await fetch(new URL("/api/v1/service/market-feed", base), {
    headers: { "x-tei-api-key": secret },
    next: { revalidate: FEED_SECONDS, tags: ["market-feed"] },
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`Market feed answered ${response.status}`);
  return await response.json() as MarketFeed;
}
