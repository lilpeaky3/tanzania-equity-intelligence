import { NextRequest, NextResponse } from "next/server";
import { serviceHeaders, tooManyRequests } from "../../../../lib/rate-limit";
import { normalizePortfolioStressInput } from "../../../../lib/portfolio-stress-proxy";

export const runtime = "nodejs";

const MAX_REQUEST_BYTES = 1_048_576;

export async function POST(request: NextRequest) {
  const apiBase = process.env.TEI_API_BASE_URL;
  const serviceSecret = process.env.TEI_API_SHARED_SECRET;
  if (!serviceSecret) {
    return NextResponse.json(
      { detail: "The calculation service credential is not configured on the web deployment." },
      { status: 503 },
    );
  }
  if (!apiBase) {
    return NextResponse.json(
      { detail: "The calculation service is not configured. Set TEI_API_BASE_URL on the web deployment." },
      { status: 503 },
    );
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return NextResponse.json({ detail: "Calculation requests must use application/json." }, { status: 415 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ detail: "Calculation request exceeds the 1 MB limit." }, { status: 413 });
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ detail: "Request body could not be read." }, { status: 400 });
  }
  if (new TextEncoder().encode(rawBody).byteLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ detail: "Calculation request exceeds the 1 MB limit." }, { status: 413 });
  }

  let input: unknown;
  try {
    input = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ detail: "Request body must be valid JSON." }, { status: 400 });
  }

  const payload = normalizePortfolioStressInput(input);
  if (!payload) {
    return NextResponse.json({ detail: "Portfolio stress input is incomplete or malformed." }, { status: 422 });
  }

  let target: URL;
  try {
    target = new URL("/api/v1/calculations/portfolio/stress", apiBase);
    if (target.protocol !== "https:" && target.hostname !== "localhost" && target.hostname !== "127.0.0.1") {
      return NextResponse.json({ detail: "Calculation API must use HTTPS outside local development." }, { status: 500 });
    }
  } catch {
    return NextResponse.json({ detail: "TEI_API_BASE_URL is invalid." }, { status: 500 });
  }

  try {
    const upstream = await fetch(target, {
      method: "POST",
      headers: serviceHeaders(request, serviceSecret),
      cache: "no-store",
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    if (upstream.status === 429) return tooManyRequests(upstream.headers.get("retry-after") ?? 60);
    const responseBody = await upstream.text();
    let responsePayload: unknown;
    try {
      responsePayload = JSON.parse(responseBody);
    } catch {
      return NextResponse.json(
        { detail: "Calculation service returned an invalid response." },
        { status: 502 },
      );
    }
    return NextResponse.json(responsePayload, { status: upstream.status });
  } catch {
    return NextResponse.json(
      { detail: "The calculation service could not be reached or timed out." },
      { status: 502 },
    );
  }
}
