import { NextRequest, NextResponse } from "next/server";
import { supabaseConfig } from "@/lib/research-session";
import { isEmail } from "@/lib/email";
import { refuseIfTooMany, visitor } from "@/lib/rate-limit";
import { linkOrigin } from "@/lib/trusted-origin";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  let body: { email?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ detail: "Enter a valid email address." }, { status: 400 });
  }
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!isEmail(email)) {
    return NextResponse.json({ detail: "Enter a valid email address." }, { status: 400 });
  }

  let config: ReturnType<typeof supabaseConfig>;
  try {
    config = supabaseConfig();
  } catch {
    return NextResponse.json({ detail: "Password recovery is not configured on this deployment." }, { status: 503 });
  }

  // The account limit applies whether or not the account exists, so it reveals nothing.
  const refused = await refuseIfTooMany([["recover-address", visitor(request)], ["recover-account", email]]);
  if (refused) return refused;

  try {
    const redirectTo = new URL("/reset-password", linkOrigin(request.headers)).toString();
    const response = await fetch(
      `${config.url}/auth/v1/recover?redirect_to=${encodeURIComponent(redirectTo)}`,
      {
        method: "POST",
        headers: { apikey: config.key, "content-type": "application/json" },
        body: JSON.stringify({ email }),
        cache: "no-store",
      },
    );
    if (response.status === 429) {
      return NextResponse.json(
        { detail: "Too many recovery requests. Wait a few minutes before trying again." },
        { status: 429 },
      );
    }
    if (!response.ok && response.status >= 500) {
      return NextResponse.json({ detail: "The password recovery service is temporarily unavailable." }, { status: 502 });
    }
    return NextResponse.json({
      sent: true,
      message: "If an account exists for that email, a password recovery link will arrive shortly.",
    });
  } catch {
    return NextResponse.json({ detail: "The password recovery service could not be reached." }, { status: 502 });
  }
}
