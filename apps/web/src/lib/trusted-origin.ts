/** Addresses this site is served from. Another website is never on this list. */
const PRODUCTION_ORIGINS = [
  "https://tanzania-equity-intelligence.vercel.app",
  "https://tanzania-equity-intelligence-peaky7.vercel.app",
  "https://tanzania-equity-intelligence-git-main-peaky7.vercel.app",
];

const LOOPBACK = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * Trusted origins come from this list, from TEI_TRUSTED_ORIGINS, and from the addresses Vercel
 * gives a deployment. The Host and forwarded headers are never used, because a caller sets them.
 */
function trustedOrigins(): Set<string> {
  const { TEI_TRUSTED_ORIGINS, VERCEL_URL, VERCEL_BRANCH_URL, VERCEL_PROJECT_PRODUCTION_URL } = process.env;
  const configured = (TEI_TRUSTED_ORIGINS ?? "").split(",").map((item) => item.trim());
  const deployed = [VERCEL_URL, VERCEL_BRANCH_URL, VERCEL_PROJECT_PRODUCTION_URL].map((host) => host && `https://${host}`);
  const origins = new Set(PRODUCTION_ORIGINS);
  for (const value of [...configured, ...deployed]) {
    if (!value) continue;
    try {
      const { origin } = new URL(value);
      if (origin !== "null") origins.add(origin);
    } catch { /* A malformed setting adds no trust. */ }
  }
  return origins;
}

export function isTrustedOrigin(origin: string): boolean {
  return trustedOrigins().has(origin) || (!process.env.VERCEL && LOOPBACK.test(origin));
}

/**
 * True when a state-changing request may proceed.
 *
 * Browsers attach Origin to every cross-site POST, PUT, PATCH and DELETE, and a page cannot
 * forge it. A request with neither Origin nor Sec-Fetch-Site does not come from a current
 * browser. It is allowed only without a session cookie, since there is then nothing to abuse.
 */
export function isSameSiteWrite(headers: Headers): boolean {
  const origin = headers.get("origin");
  if (origin !== null) return isTrustedOrigin(origin);
  const fetchSite = headers.get("sec-fetch-site");
  if (fetchSite !== null) return fetchSite === "same-origin";
  return !/(?:^|;\s*)tei_research_(?:access|refresh)=/.test(headers.get("cookie") ?? "");
}

/** The address to put in emailed links. Never taken from a header the caller controls. */
export function linkOrigin(headers: Headers): string {
  const origin = headers.get("origin");
  return origin !== null && isTrustedOrigin(origin) ? origin : PRODUCTION_ORIGINS[0];
}
