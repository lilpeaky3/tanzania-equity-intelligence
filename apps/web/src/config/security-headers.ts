/**
 * Content Security Policies. src/config/security-headers.test.ts checks them.
 *
 * 'unsafe-inline' stays for scripts because Next.js puts inline scripts in every page it builds
 * ahead of time. A nonce would need each page built again for each visitor. Scripts from other
 * sites, eval, plug-ins and calls to other sites are all blocked.
 */
const development = process.env.NODE_ENV === "development";

const join = (directives: Record<string, string>) =>
  Object.entries(directives).map(([name, value]) => `${name} ${value}`).join("; ");

const LOCKED = { "object-src": "'none'", "base-uri": "'self'", "form-action": "'self'", "frame-ancestors": "'self'" };

export const PAGE_POLICY = join({
  "default-src": "'self'",
  // React's development tools need eval. Production never does.
  "script-src": `'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ""}`,
  "style-src": "'self' 'unsafe-inline'",
  "img-src": "'self' data: blob:",
  "font-src": "'self'",
  "connect-src": `'self'${development ? " ws:" : ""}`,
  "frame-src": "'self'",
  ...LOCKED,
});

/** The sample dashboard is a page of its own. It loads two pinned chart libraries and one font. */
export const DASHBOARD_POLICY = join({
  "default-src": "'none'",
  "script-src": "'self' 'unsafe-inline' https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js https://cdn.jsdelivr.net/npm/three@0.149.0/build/three.min.js",
  "style-src": "'unsafe-inline' https://fonts.googleapis.com",
  "img-src": "'self' data: blob:",
  "font-src": "https://fonts.gstatic.com",
  "connect-src": "'none'",
  ...LOCKED,
});

export const API_POLICY = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const policy = (value: string) => ({ key: "Content-Security-Policy", value });

/** Later entries replace earlier ones. Vercel adds Strict-Transport-Security to every HTTPS answer. */
export const SECURITY_HEADERS = [
  {
    source: "/:path*",
    headers: [
      policy(PAGE_POLICY),
      // The home page frames its own dashboard, so same-origin framing stays allowed.
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ],
  },
  { source: "/dashboard-v65-5.html", headers: [policy(DASHBOARD_POLICY)] },
  { source: "/api/:path*", headers: [policy(API_POLICY), { key: "Cache-Control", value: "private, no-store" }] },
  {
    // Visitors who are not signed in get "user: null" here, and pages ignore that body. A browser
    // would hold an unread no-store answer open, so this one may be kept and checked again.
    source: "/api/research-auth/session",
    missing: [{ type: "cookie" as const, key: "tei_research_access" }, { type: "cookie" as const, key: "tei_research_refresh" }],
    headers: [{ key: "Cache-Control", value: "private, no-cache" }],
  },
];
