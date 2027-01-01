import { NextResponse } from "next/server";

/** A failed Supabase Data API call. Carries PostgreSQL's error code, never its message. */
export class DataError extends Error {
  constructor(readonly code: string) {
    super(`Supabase Data API error ${code}`);
  }
}

export async function readRows(response: Response): Promise<unknown> {
  const raw = await response.text();
  let payload: unknown = null;
  try { payload = raw ? JSON.parse(raw) : null; } catch { /* handled below */ }
  if (response.ok) return payload;
  const code = typeof payload === "object" && payload !== null && "code" in payload ? String(payload.code) : "";
  throw new DataError(/^[A-Z0-9]{3,12}$/.test(code) ? code : `HTTP ${response.status}`);
}

/** Logs what failed for the operator and gives the visitor a message with no database detail. */
export function dataFailure(error: unknown, messages: { failed: string; duplicate?: string }) {
  const code = error instanceof DataError ? error.code : "";
  if (code === "23505" && messages.duplicate) return NextResponse.json({ detail: messages.duplicate }, { status: 409 });
  // The row rules or the owner link refused: the project is missing or belongs to someone else.
  if (code === "42501" || code === "23503") return NextResponse.json({ detail: "Project not found." }, { status: 404 });
  console.error(messages.failed, error instanceof Error ? error.message : "unknown error");
  return NextResponse.json({ detail: messages.failed }, { status: 503 });
}
