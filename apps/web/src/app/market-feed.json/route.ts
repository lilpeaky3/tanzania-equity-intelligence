import { NextResponse } from "next/server";
import { FEED_CACHE, marketFeed } from "@/lib/market-feed";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Market data for the pages. It holds no personal information, so browsers and Vercel may keep it. */
export async function GET() {
  try {
    return NextResponse.json(await marketFeed(), { headers: { "Cache-Control": FEED_CACHE } });
  } catch (error) {
    console.error("Market feed unavailable:", error instanceof Error ? error.message : "unknown");
    return NextResponse.json({ detail: "Market data is not available right now." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
