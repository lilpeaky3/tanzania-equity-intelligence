import { homeDataset } from "@/features/market-data/home-dataset";
import { FEED_CACHE, marketFeed } from "@/lib/market-feed";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const script = (body: string, cache: string) => new Response(body, { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": cache } });

/** The home dashboard is a plain HTML page, so it reads its share of the market data as a script. */
export async function GET() {
  try {
    // "<" is escaped so that no name in the data could ever end the script early.
    return script(`window.TEI_MARKET = ${JSON.stringify(homeDataset(await marketFeed())).replaceAll("<", "\\u003c")};\n`, FEED_CACHE);
  } catch (error) {
    console.error("Market feed unavailable:", error instanceof Error ? error.message : "unknown");
    return script("window.TEI_MARKET = null;\n", "no-store");
  }
}
