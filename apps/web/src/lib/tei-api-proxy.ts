import { NextResponse } from "next/server";
import { getResearchSession } from "./research-session";

/** Joins route segments, refusing any that could escape the intended API prefix. */
export function safeApiPath(path: string[]): string | null {
  if (path.some((part) => !part || part === "." || part === ".." || /[/\\]/.test(part))) return null;
  return path.map(encodeURIComponent).join("/");
}

/** Forwards a signed-in request to one TEI API area and always answers with JSON on failure. */
export async function forwardWithSession(
  request: Request,
  { prefix, path, signInMessage, timeoutMs = 30_000 }: {
    prefix: string;
    path: string[];
    signInMessage: string;
    timeoutMs?: number;
  },
) {
  const suffix = safeApiPath(path);
  if (suffix === null) return NextResponse.json({ detail: "Not found." }, { status: 404 });

  let session;
  try {
    session = await getResearchSession();
  } catch {
    return NextResponse.json({ detail: "Could not verify the current sign-in session." }, { status: 503 });
  }
  if (!session) return NextResponse.json({ detail: signInMessage }, { status: 401 });

  const apiUrl = process.env.NEXT_PUBLIC_TEI_API_URL?.replace(/\/$/, "");
  if (!apiUrl) return NextResponse.json({ detail: "The TEI API is not configured for this deployment." }, { status: 503 });

  try {
    const target = new URL(`${apiUrl}/api/v1/${prefix}${suffix ? `/${suffix}` : ""}`);
    target.search = new URL(request.url).search;
    const headers = new Headers({ Authorization: `Bearer ${session.accessToken}` });
    const contentType = request.headers.get("content-type");
    if (contentType) headers.set("Content-Type", contentType);
    const response = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === "GET" ? undefined : await request.arrayBuffer(),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    return new NextResponse(await response.arrayBuffer(), {
      status: response.status,
      headers: { "Content-Type": response.headers.get("content-type") ?? "application/json" },
    });
  } catch {
    return NextResponse.json({ detail: "The TEI API could not be reached or timed out. Try again." }, { status: 502 });
  }
}
