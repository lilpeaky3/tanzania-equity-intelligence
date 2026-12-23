"use client";

export type TeiResearchUser = {
  id: string;
  email: string | null;
  displayName?: string | null;
};

type SessionPayload = { user: TeiResearchUser | null };

const CACHE_WINDOW_MS = 8_000;
let cached: { payload: SessionPayload; expiresAt: number } | null = null;
let pending: Promise<SessionPayload> | null = null;
let generation = 0;
let listening = false;

function watchAuthChanges() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("tei-auth-change", () => {
    generation += 1;
    cached = null;
    pending = null;
  });
}

/**
 * Deduplicates simultaneous workspace checks and briefly reuses the verified
 * user response during client-side navigation. Protected API routes continue
 * to verify their own HttpOnly-cookie session on the server.
 */
export async function getTeiResearchSession(): Promise<SessionPayload> {
  watchAuthChanges();
  if (cached && cached.expiresAt > Date.now()) return cached.payload;
  if (pending) return pending;

  const requestGeneration = generation;
  const request = fetch("/api/research-auth/session", {
    cache: "no-store",
    credentials: "same-origin",
  }).then(async response => {
    if (response.status === 401) return { user: null };
    if (!response.ok) {
      let detail = "Could not verify the current sign-in session.";
      try {
        const body = await response.json() as { detail?: unknown };
        if (typeof body.detail === "string") detail = body.detail;
      } catch { /* Keep the safe fallback. */ }
      throw new Error(detail);
    }
    const payload = await response.json() as SessionPayload;
    return { user: payload.user ?? null };
  }).then(payload => {
    if (generation === requestGeneration) {
      cached = { payload, expiresAt: Date.now() + CACHE_WINDOW_MS };
    }
    return payload;
  }).finally(() => {
    if (pending === request) pending = null;
  });

  pending = request;
  return request;
}
