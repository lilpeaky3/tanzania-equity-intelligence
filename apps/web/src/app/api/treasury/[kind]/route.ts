import { NextResponse } from "next/server";
import { serviceHeaders, tooManyRequests } from "@/lib/rate-limit";

const PATHS = new Map([
  ["bond", "/api/v1/calculations/fixed-income/treasury-bond"],
  ["bill", "/api/v1/calculations/fixed-income/treasury-bill"],
]);

export async function POST(
  request: Request,
  { params }: { params: Promise<{ kind: string }> },
) {
  const { kind } = await params;
  const path = PATHS.get(kind);
  if (!path) return NextResponse.json({ detail: "Not found." }, { status: 404 });

  const base = process.env.TEI_API_BASE_URL;
  const secret = process.env.TEI_API_SHARED_SECRET;
  if (!base || !secret) {
    return NextResponse.json({ detail: "Not configured." }, { status: 503 });
  }

  const body = await request.text();
  if (body.length > 2_000) {
    return NextResponse.json({ detail: "Request is too large." }, { status: 413 });
  }

  try {
    const response = await fetch(new URL(path, base), {
      method: "POST",
      headers: serviceHeaders(request, secret),
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 429) return tooManyRequests(response.headers.get("retry-after") ?? 60);
    return NextResponse.json(await response.json(), { status: response.status });
  } catch {
    return NextResponse.json({ detail: "Service unavailable." }, { status: 502 });
  }
}
