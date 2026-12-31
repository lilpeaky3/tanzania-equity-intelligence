import { forwardWithSession } from "@/lib/tei-api-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ path: string[] }> };

async function forward(request: Request, context: Context) {
  return forwardWithSession(request, {
    prefix: "market-data",
    path: (await context.params).path,
    signInMessage: "Sign in to access market data.",
  });
}

export async function GET(request: Request, context: Context) {
  return forward(request, context);
}

export async function POST(request: Request, context: Context) {
  return forward(request, context);
}
