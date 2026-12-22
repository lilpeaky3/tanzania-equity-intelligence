/** Signed-in sessions end after this many seconds without activity. */
export const IDLE_TIMEOUT_SECONDS = 10 * 60;
/** While the user is active, the server cookie is renewed at most this often. */
export const KEEP_ALIVE_INTERVAL_MS = 2 * 60 * 1000;

export function isIdle(nowMs: number, lastActivityMs: number, limitSeconds = IDLE_TIMEOUT_SECONDS): boolean {
  return nowMs - lastActivityMs >= limitSeconds * 1000;
}

/** Cookie lifetime: never longer than the access token's own life, never longer than the idle limit. */
export function sessionCookieSeconds(accessTokenSeconds?: number): number {
  const token = typeof accessTokenSeconds === "number" && accessTokenSeconds > 0 ? accessTokenSeconds : IDLE_TIMEOUT_SECONDS;
  return Math.min(token, IDLE_TIMEOUT_SECONDS);
}

export function shouldKeepAlive(nowMs: number, lastPingMs: number, lastActivityMs: number): boolean {
  return lastActivityMs > lastPingMs && nowMs - lastPingMs >= KEEP_ALIVE_INTERVAL_MS;
}
