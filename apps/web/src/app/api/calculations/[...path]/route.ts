import { NextRequest, NextResponse } from "next/server";
import { serviceHeaders, tooManyRequests } from "@/lib/rate-limit";

export const runtime = "nodejs";

const ALLOWED_CALCULATIONS = new Set([
  "capm","wacc","dcf","dcf/reproducible","dcf/sensitivity","dcf/scenarios",
  "ddm/gordon-growth","ddm/gordon-growth/reproducible","ddm/multistage","ddm/multistage/reproducible",
  "ddm/gordon-growth/sensitivity","ddm/multistage/sensitivity","ddm/gordon-growth/scenarios","ddm/multistage/scenarios",
  "fixed-income/bond-price","fixed-income/ytm","fixed-income/risk-measures","fixed-income/credit-spread-risk",
  "portfolio/stress","capital-budgeting/npv","capital-budgeting/mirr","capital-budgeting/payback","capital-budgeting/discounted-payback",
  "academic/descriptive-statistics","academic/correlation","academic/regression",
  "equity/trading-multiples","equity/peer-multiple","equity/implied-share-price","equity/asset-based","equity/liquidity",
  "fx/translate","financial-statements/analyze","financial-statements/compare","earnings-quality/analyze","earnings-quality/compare",
  "portfolio/return-statistics","portfolio/xirr","portfolio/covariance","portfolio/risk","portfolio/efficient-frontier","portfolio/annualize",
  "benchmark/performance","recommendation",
]);

const MAX_REQUEST_BYTES = 1_048_576;

export async function POST(request: NextRequest) {
  const path = request.nextUrl.pathname.replace(/^\/api\/calculations\//, "");
  if (!ALLOWED_CALCULATIONS.has(path)) {
    return NextResponse.json({ detail: "Calculation endpoint is not available through this proxy." }, { status: 404 });
  }

  const apiBase = process.env.TEI_API_BASE_URL;
  const serviceSecret = process.env.TEI_API_SHARED_SECRET;
  if (!apiBase || !serviceSecret) {
    return NextResponse.json({ detail: "The calculation service is not fully configured on the web deployment." }, { status: 503 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ detail: "Calculation request exceeds the 1 MB limit." }, { status: 413 });
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return NextResponse.json({ detail: "Calculation requests must use application/json." }, { status: 415 });
  }

  let body: string;
  try { body = await request.text(); } catch { return NextResponse.json({ detail: "Calculation request body could not be read." }, { status: 400 }); }
  if (new TextEncoder().encode(body).byteLength > MAX_REQUEST_BYTES) {
    return NextResponse.json({ detail: "Calculation request exceeds the 1 MB limit." }, { status: 413 });
  }
  try { JSON.parse(body); } catch { return NextResponse.json({ detail: "Calculation request body must be valid JSON." }, { status: 400 }); }

  let target: URL;
  try {
    target = new URL(`/api/v1/calculations/${path}`, apiBase);
    if (target.protocol !== "https:" && target.hostname !== "localhost" && target.hostname !== "127.0.0.1") {
      return NextResponse.json({ detail: "Calculation API must use HTTPS outside local development." }, { status: 500 });
    }
  } catch { return NextResponse.json({ detail: "TEI_API_BASE_URL is invalid." }, { status: 500 }); }

  try {
    const upstream = await fetch(target, {
      method: "POST",
      headers: serviceHeaders(request, serviceSecret),
      body,
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return NextResponse.json({ detail: "Calculation service returned an unexpected redirect." }, { status: 502 });
    }
    if (upstream.status === 429) return tooManyRequests(upstream.headers.get("retry-after") ?? 60);
    const responseBody = await upstream.text();
    let payload: unknown;
    try { payload = JSON.parse(responseBody); } catch {
      return NextResponse.json({ detail: "Calculation service returned an invalid response." }, { status: 502 });
    }
    return NextResponse.json(payload, { status: upstream.status });
  } catch {
    return NextResponse.json({ detail: "The calculation service could not be reached or timed out." }, { status: 502 });
  }
}
