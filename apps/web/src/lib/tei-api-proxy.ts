import { NextResponse } from "next/server";
import { getResearchSession } from "./research-session";

/** Joins route segments, refusing any that could escape the intended API prefix. */
export function safeApiPath(path: string[]): string | null {
  if (path.some((part) => !part || part === "." || part === ".." || /[/\\]/.test(part))) return null;
  return path.map(encodeURIComponent).join("/");
}

const MEGABYTE = 1024 * 1024;

/** The largest body each area accepts. The API applies the same limits. Vercel stops any body above 4.5 MB. */
export function bodyLimit(prefix: string, path: string[]): number {
  if (prefix === "market-data" && path.join("/") === "imports/csv") return 25 * MEGABYTE;
  if (prefix === "issuer-reports" && path[1] === "evidence") {
    const configured = Number(process.env.TEI_MAX_EVIDENCE_BYTES);
    const file = Number.isInteger(configured) && configured > 0 ? Math.min(configured, 50 * MEGABYTE) : 3 * MEGABYTE;
    return Math.ceil(file / 3) * 4 + 64 * 1024;
  }
  return 2 * MEGABYTE;
}

/** Reads a body, giving up as soon as it passes the limit. Returns null if it does. */
export async function readBody(request: Request, limit: number): Promise<ArrayBuffer | null> {
  if (Number(request.headers.get("content-length")) > limit) return null;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let part = await reader?.read(); part && !part.done; part = await reader?.read()) {
    size += part.value.byteLength;
    if (size > limit) { await reader?.cancel(); return null; }
    chunks.push(new Uint8Array(part.value));
  }
  return new Blob(chunks).arrayBuffer();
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

  let body: ArrayBuffer | undefined;
  if (request.method !== "GET") {
    try {
      const read = await readBody(request, bodyLimit(prefix, path));
      if (read === null) return NextResponse.json({ detail: "This file or request is too large to upload." }, { status: 413 });
      body = read;
    } catch {
      return NextResponse.json({ detail: "The request could not be read." }, { status: 400 });
    }
  }

  try {
    const target = new URL(`${apiUrl}/api/v1/${prefix}${suffix ? `/${suffix}` : ""}`);
    target.search = new URL(request.url).search;
    const headers = new Headers({ Authorization: `Bearer ${session.accessToken}` });
    const contentType = request.headers.get("content-type");
    if (contentType) headers.set("Content-Type", contentType);
    const response = await fetch(target, {
      method: request.method,
      headers,
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    return new NextResponse(await response.arrayBuffer(), {
      status: response.status,
      headers: {
        "Content-Type": response.headers.get("content-type") ?? "application/json",
        ...(response.headers.has("retry-after") ? { "Retry-After": response.headers.get("retry-after")! } : {}),
      },
    });
  } catch {
    return NextResponse.json({ detail: "The TEI API could not be reached or timed out. Try again." }, { status: 502 });
  }
}
