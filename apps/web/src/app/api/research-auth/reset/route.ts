import { NextRequest, NextResponse } from "next/server";
import { refuseIfTooMany, visitor } from "@/lib/rate-limit";
import { supabaseConfig } from "@/lib/research-session";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  let body: { accessToken?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "The recovery link is invalid or expired." }, { status: 400 });
  }
  const accessToken = typeof body.accessToken === "string" ? body.accessToken : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!accessToken || accessToken.length > 8192 || password.length < 12 || password.length > 256) {
    return NextResponse.json(
      { detail: "Use a valid recovery link and a password between 12 and 256 characters." },
      { status: 400 },
    );
  }

  let config: ReturnType<typeof supabaseConfig>;
  try {
    config = supabaseConfig();
  } catch {
    return NextResponse.json({ detail: "Password reset is not configured on this deployment." }, { status: 503 });
  }
  const refused = await refuseIfTooMany([["reset-address", visitor(request)]]);
  if (refused) return refused;

  try {
    const response = await fetch(`${config.url}/auth/v1/user`, {
      method: "PUT",
      headers: {
        apikey: config.key,
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ password }),
      cache: "no-store",
    });
    if (!response.ok) {
      return NextResponse.json(
        { detail: response.status === 401
          ? "The recovery link is invalid or expired."
          : "The password could not be updated." },
        { status: response.status === 401 ? 401 : 502 },
      );
    }
    return NextResponse.json({ updated: true });
  } catch {
    return NextResponse.json({ detail: "The password service could not be reached." }, { status: 502 });
  }
}
