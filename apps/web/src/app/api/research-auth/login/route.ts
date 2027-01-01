import { NextRequest, NextResponse } from "next/server";
import { storeResearchSession } from "@/lib/research-session";
import { isEmail } from "@/lib/email";
import { refuseIfTooMany, visitor } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.json({ detail: "Sign-in is not configured on this deployment." }, { status: 503 });

  let body: { email?: unknown; password?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ detail: "Enter a valid email and password." }, { status: 400 }); }
  if (
    typeof body.email !== "string" ||
    !isEmail(body.email.trim()) ||
    typeof body.password !== "string" ||
    body.password.length < 1 || body.password.length > 256
  ) {
    return NextResponse.json({ detail: "Use a valid email and a password between 1 and 256 characters." }, { status: 400 });
  }

  const from = visitor(request);
  const refused = await refuseIfTooMany([["login-address", from], ["login-account", `${from} ${body.email.trim().toLowerCase()}`]]);
  if (refused) return refused;

  try {
    const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST", headers: { apikey: key, "content-type": "application/json" },
      body: JSON.stringify({ email: body.email.trim(), password: body.password }), cache: "no-store",
    });
    const payload = await response.json() as { access_token?: string; refresh_token?: string; expires_in?: number; user?: { id?: unknown; email?: unknown; user_metadata?: { display_name?: unknown } } };
    if (!response.ok || !payload.access_token || !payload.refresh_token || typeof payload.user?.id !== "string") {
      return NextResponse.json({ detail: "Sign-in failed. Check your credentials and try again." }, { status: response.status === 400 || response.status === 401 ? 401 : 502 });
    }
    await storeResearchSession({ access_token: payload.access_token, refresh_token: payload.refresh_token, expires_in: payload.expires_in });
    return NextResponse.json({ user: { id: payload.user.id, email: typeof payload.user.email === "string" ? payload.user.email : null, displayName: typeof payload.user.user_metadata?.display_name === "string" ? payload.user.user_metadata.display_name : null } });
  } catch { return NextResponse.json({ detail: "The sign-in service could not be reached." }, { status: 502 }); }
}
