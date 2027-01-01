import { NextResponse, type NextRequest } from "next/server";
import { isSameSiteWrite } from "@/lib/trusted-origin";

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

/** Refuses writes that another website caused. One check here covers every present and future API route. */
export function proxy(request: NextRequest) {
  if (READS.has(request.method) || isSameSiteWrite(request.headers)) return NextResponse.next();
  return NextResponse.json({ detail: "This request did not come from the TEI website." }, { status: 403 });
}

export const config = { matcher: "/api/:path*" };
