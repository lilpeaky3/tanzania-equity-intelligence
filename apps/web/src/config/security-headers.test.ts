import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { API_POLICY, DASHBOARD_POLICY, PAGE_POLICY, SECURITY_HEADERS } from "./security-headers";

const parse = (policy: string) => new Map(policy.split("; ").map((part) => {
  const [name, ...values] = part.trim().split(/\s+/);
  return [name, values.join(" ")];
}));

describe("security headers", () => {
  it("blocks scripts, calls and plug-ins from other sites on every page", () => {
    const page = parse(PAGE_POLICY);
    for (const name of ["default-src", "script-src", "style-src", "img-src", "font-src", "connect-src", "form-action", "base-uri", "frame-ancestors"]) {
      expect(page.get(name), name).toMatch(/^'self'/);
    }
    expect(page.get("object-src")).toBe("'none'");
    for (const policy of [PAGE_POLICY, DASHBOARD_POLICY, API_POLICY]) expect(policy).not.toMatch(/unsafe-eval|(^|\s)(\*|https?:)(\s|;|$)/);
  });

  it("allows the dashboard exactly what its own policy allows", () => {
    const html = readFileSync(new URL("../../public/dashboard-v65-5.html", import.meta.url), "utf8");
    const own = parse(/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)![1]);
    const header = parse(DASHBOARD_POLICY);
    for (const name of ["default-src", "script-src", "style-src", "font-src", "img-src", "connect-src"]) {
      expect(header.get(name), name).toBe(own.get(name));
    }
  });

  it("never lets a browser or proxy keep an API answer", () => {
    const api = SECURITY_HEADERS.find((entry) => entry.source === "/api/:path*")!;
    expect(api.headers).toContainEqual({ key: "Cache-Control", value: "private, no-store" });
  });
});
