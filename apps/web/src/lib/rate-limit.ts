import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";

type Limit =
  | "login-address" | "login-account" | "register-address" | "recover-address"
  | "recover-account" | "reset-address" | "calculation-save-user";

/** One home or office usually holds a whole IPv6 /64, so its addresses count as one. */
function network(address: string): string {
  if (!address.includes(":")) return address;
  const [head, tail] = address.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":");
}

/** Vercel overwrites x-real-ip, so a visitor cannot choose it there. Elsewhere all visitors share one count. */
export function visitor(request: Request): string {
  return network((process.env.VERCEL && request.headers.get("x-real-ip")) || "local");
}

function keyedHash(value: string, secret: string) {
  return createHmac("sha256", secret).update(`tei-rate-limit:${value}`).digest("hex");
}

/** Headers for the calculation service, including a keyed hash it uses to limit each visitor. */
export function serviceHeaders(request: Request, secret: string): Record<string, string> {
  return { "content-type": "application/json", "x-tei-api-key": secret, "x-tei-client": keyedHash(visitor(request), secret) };
}

export function tooManyRequests(seconds: string | number) {
  return NextResponse.json(
    { detail: "Too many requests. Wait a little and try again." },
    { status: 429, headers: { "Retry-After": String(seconds) } },
  );
}

/**
 * Counts this request in the limits the API keeps in the database. Returns a 429 response to send,
 * or null to carry on.
 *
 * If the API cannot be reached the request carries on, because an outage must not lock everyone
 * out of their accounts. Supabase Auth still applies its own limits to sign-in and email.
 */
export async function refuseIfTooMany(checks: [Limit, string][]): Promise<NextResponse | null> {
  const base = process.env.TEI_API_BASE_URL;
  const secret = process.env.TEI_API_SHARED_SECRET;
  if (!base || !secret) return null;
  try {
    const response = await fetch(new URL("/api/v1/service/rate-limit", base), {
      method: "POST",
      headers: { "content-type": "application/json", "x-tei-api-key": secret },
      body: JSON.stringify({ checks: checks.map(([limit, identity]) => ({ limit, client: keyedHash(identity, secret) })) }),
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`status ${response.status}`);
    const { retry_after: seconds } = await response.json() as { retry_after?: unknown };
    return typeof seconds === "number" && seconds > 0 ? tooManyRequests(seconds) : null;
  } catch (error) {
    console.error("Rate limit check unavailable:", error instanceof Error ? error.message : "unknown");
    return null;
  }
}
