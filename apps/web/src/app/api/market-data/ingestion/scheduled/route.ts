import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * Vercel Cron calls this route with GET and `Authorization: Bearer <CRON_SECRET>`.
 * The caller must prove it holds the secret before the server spends it upstream.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const apiUrl = process.env.NEXT_PUBLIC_TEI_API_URL?.replace(/\/$/, "");
  if (!cronSecret || !apiUrl) {
    return NextResponse.json({ detail: "Scheduled ingestion is not configured." }, { status: 503 });
  }
  const supplied = request.headers.get("authorization") ?? "";
  if (!timingSafeEqual(digest(supplied), digest(`Bearer ${cronSecret}`))) {
    return NextResponse.json({ detail: "A valid scheduler credential is required." }, { status: 401 });
  }

  try {
    const response = await fetch(`${apiUrl}/api/v1/market-data/ingestion/scheduled`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cronSecret}` },
      cache: "no-store",
      signal: AbortSignal.timeout(280_000),
    });
    return NextResponse.json(await response.json(), { status: response.status });
  } catch {
    return NextResponse.json({ detail: "The TEI API could not be reached or timed out." }, { status: 502 });
  }
}
