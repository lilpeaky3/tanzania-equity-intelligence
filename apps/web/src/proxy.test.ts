import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { linkOrigin } from "@/lib/trusted-origin";
import { config, proxy } from "./proxy";

const LIVE = "https://tanzania-equity-intelligence.vercel.app";
const SESSION = { cookie: "theme=dark; tei_research_access=token" };
const send = (method: string, headers: Record<string, string> = {}) =>
  proxy(new NextRequest(`${LIVE}/api/research-projects`, { method, headers })).status;

beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  for (const name of ["VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL", "TEI_TRUSTED_ORIGINS"]) vi.stubEnv(name, "");
});
afterEach(() => vi.unstubAllEnvs());

describe("cross-site request protection", () => {
  it.each(["POST", "PUT", "PATCH", "DELETE"])("accepts %s from TEI itself", (method) => {
    expect(send(method, { ...SESSION, origin: LIVE })).toBe(200);
  });

  it.each([
    "https://evil.example", "null", "", `${LIVE}.evil.example`, `${LIVE}:8443`,
    "http://tanzania-equity-intelligence.vercel.app",
    "https://tanzania-equity-intelligence-evil-peaky7.vercel.app", "http://localhost:3000",
  ])("refuses a write from %j, signed in or not", (origin) => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(send(method, { ...SESSION, origin })).toBe(403);
      expect(send(method, { origin })).toBe(403);
    }
  });

  it("is not fooled by headers a caller can set", () => {
    const origin = "https://evil.example";
    expect(send("POST", { ...SESSION, origin, host: "evil.example", "x-forwarded-host": "evil.example" })).toBe(403);
    expect(send("POST", { ...SESSION, origin, "sec-fetch-site": "same-origin" })).toBe(403);
    expect(send("POST", { ...SESSION, origin, referer: `${LIVE}/` })).toBe(403);
  });

  it("decides a missing Origin by Sec-Fetch-Site, then by whether there is a session to abuse", () => {
    expect(send("POST", { ...SESSION, "sec-fetch-site": "same-origin" })).toBe(200);
    for (const site of ["cross-site", "same-site", "none"]) expect(send("POST", { "sec-fetch-site": site })).toBe(403);
    expect(send("POST", SESSION)).toBe(403);
    expect(send("POST", { cookie: "tei_research_refresh=token" })).toBe(403);
    expect(send("POST")).toBe(200);
  });

  it("leaves reading alone", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) expect(send(method, { ...SESSION, origin: "https://evil.example" })).toBe(200);
  });

  it("trusts a preview's own address, a configured domain, and localhost only off Vercel", () => {
    vi.stubEnv("VERCEL_URL", "preview-abc.vercel.app");
    vi.stubEnv("TEI_TRUSTED_ORIGINS", "https://tei.co.tz/, not a url, *");
    expect(send("POST", { origin: "https://preview-abc.vercel.app" })).toBe(200);
    expect(send("POST", { origin: "https://tei.co.tz" })).toBe(200);
    expect(send("POST", { origin: "https://other.co.tz" })).toBe(403);
    vi.stubEnv("VERCEL", "");
    expect(send("POST", { origin: "http://localhost:3000" })).toBe(200);
    expect(send("POST", { origin: "http://localhost.evil.example" })).toBe(403);
  });

  it("covers every API route, and no route changes data on GET", () => {
    expect(config.matcher).toBe("/api/:path*");
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : name === "route.ts" ? [path] : [];
    });
    const all = files(fileURLToPath(new URL("./app", import.meta.url)));
    expect(all.length).toBeGreaterThan(15);
    // Three routes outside /api publish the market data and the menu. They can only be read.
    const published = all.filter((path) => !path.includes(join("app", "api")));
    expect(published.map((path) => path.split(join("app", "/")).at(-1)).sort()).toEqual(["market-feed.json/route.ts", "tei-market-data.js/route.ts", "tei-menu.js/route.ts"]);
    for (const path of published) expect(readFileSync(path, "utf8")).not.toMatch(/export (async )?function (POST|PUT|PATCH|DELETE)/);
    for (const path of all) {
      // The scheduled import runs on GET because Vercel Cron does. It needs its own secret, not a cookie.
      if (path.includes("scheduled")) expect(readFileSync(path, "utf8")).toContain("timingSafeEqual");
    }
  });

  it("builds emailed links only from a trusted address", () => {
    expect(linkOrigin(new Headers({ host: "evil.example", origin: "https://evil.example" }))).toBe(LIVE);
    expect(linkOrigin(new Headers({ host: "evil.example" }))).toBe(LIVE);
  });
});
