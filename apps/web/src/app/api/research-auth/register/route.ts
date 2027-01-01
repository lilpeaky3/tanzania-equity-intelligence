import { NextRequest, NextResponse } from "next/server";
import { storeResearchSession, supabaseConfig } from "@/lib/research-session";
import { isEmail } from "@/lib/email";
import { refuseIfTooMany, visitor } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  let body: { email?: unknown; password?: unknown; displayName?: unknown };
  try { body = await request.json(); } catch { return NextResponse.json({ detail: "Enter a valid email address and password." }, { status: 400 }); }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
  if (!isEmail(email) || password.length < 12 || password.length > 256) {
    return NextResponse.json({ detail: "Use a valid email and a password between 12 and 256 characters." }, { status: 400 });
  }
  if (displayName.length > 120) return NextResponse.json({ detail: "Display name must be 120 characters or fewer." }, { status: 400 });

  let config: ReturnType<typeof supabaseConfig>;
  try { config = supabaseConfig(); } catch { return NextResponse.json({ detail: "Account registration is not configured on this deployment." }, { status: 503 }); }

  const refused = await refuseIfTooMany([["register-address", visitor(request)]]);
  if (refused) return refused;

  try {
    const response = await fetch(`${config.url}/auth/v1/signup`, {
      method: "POST", headers: { apikey: config.key, "content-type": "application/json" },
      body: JSON.stringify({ email, password, data: displayName ? { display_name: displayName } : {} }), cache: "no-store",
    });
    const payload = await response.json() as { access_token?: string; refresh_token?: string; expires_in?: number; user?: { id?: unknown; email?: unknown } };
    if (!response.ok) return NextResponse.json({ detail: "Account registration failed." }, { status: response.status === 400 || response.status === 422 ? 400 : 502 });

    if (payload.access_token && payload.refresh_token && typeof payload.user?.id === "string") {
      await storeResearchSession({ access_token: payload.access_token, refresh_token: payload.refresh_token, expires_in: payload.expires_in });
    }
    return NextResponse.json({ registered: true, confirmationRequired: !payload.access_token, user: payload.user && typeof payload.user.id === "string" ? { id: payload.user.id, email: typeof payload.user.email === "string" ? payload.user.email : email } : null }, { status: 201 });
  } catch { return NextResponse.json({ detail: "The account service could not be reached." }, { status: 502 }); }
}
