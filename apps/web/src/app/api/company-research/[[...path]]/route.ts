import { forwardWithSession } from "@/lib/tei-api-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ path?: string[] }> };

async function forward(request: Request, context: Context) {
  return forwardWithSession(request, {
    prefix: "issuer-reports",
    path: (await context.params).path ?? [],
    signInMessage: "Sign in to access approved issuer research.",
  });
}

export async function GET(request: Request, context: Context) {
  return forward(request, context);
}
