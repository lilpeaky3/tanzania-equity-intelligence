import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as login } from "../app/api/research-auth/login/route";
import { POST as recover } from "../app/api/research-auth/recover/route";
import { POST as register } from "../app/api/research-auth/register/route";
import { POST as reset } from "../app/api/research-auth/reset/route";
import { POST as calculate } from "../app/api/calculations/[...path]/route";
import { NextRequest } from "next/server";
import { refuseIfTooMany, serviceHeaders, visitor } from "./rate-limit";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const SECRET = "service-secret";
const from = (address: string) => new Request("https://tei.test/", { headers: { "x-real-ip": address } });
const post = (path: string, body: object) => new NextRequest(`https://tei.test${path}`, {
  method: "POST", headers: { "content-type": "application/json", "x-real-ip": "41.59.1.2" }, body: JSON.stringify(body),
});

beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("TEI_API_BASE_URL", "https://api.tei.test");
  vi.stubEnv("TEI_API_SHARED_SECRET", SECRET);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("visitor", () => {
  it("counts one IPv6 network as one visitor and keeps IPv4 addresses apart", () => {
    expect(visitor(from("2c0f:fe38:2000:10::1"))).toBe(visitor(from("2c0f:fe38:2000:0010:aaaa:bbbb:cccc:dddd")));
    expect(visitor(from("2c0f:fe38:2000:11::1"))).not.toBe(visitor(from("2c0f:fe38:2000:10::1")));
    expect(visitor(from("::1"))).toBe("0:0:0:0");
    expect(visitor(from("41.59.1.2"))).toBe("41.59.1.2");
  });

  it("does not believe an address header off Vercel", () => {
    vi.stubEnv("VERCEL", "");
    expect(visitor(from("41.59.1.2"))).toBe("local");
  });

  it("sends the calculation service a keyed hash, not an address", () => {
    const headers = serviceHeaders(from("41.59.1.2"), SECRET);
    expect(headers["x-tei-client"]).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(headers)).not.toContain("41.59");
    expect(serviceHeaders(from("41.59.1.2"), "other")["x-tei-client"]).not.toBe(headers["x-tei-client"]);
  });
});

describe("account limits", () => {
  const cases = [
    ["sign-in", login, "/api/research-auth/login", { email: "a@b.tz", password: "secret" }, ["login-address", "login-account"]],
    ["registration", register, "/api/research-auth/register", { email: "a@b.tz", password: "a long password" }, ["register-address"]],
    ["recovery", recover, "/api/research-auth/recover", { email: "a@b.tz" }, ["recover-address", "recover-account"]],
    ["reset", reset, "/api/research-auth/reset", { accessToken: "t", password: "a long password" }, ["reset-address"]],
  ] as const;

  it.each(cases)("refuses %s with 429 before Supabase is asked", async (_name, handler, path, body, limits) => {
    const upstream = vi.fn(async (url: string | URL, init?: RequestInit) => {
      expect(String(url)).toBe("https://api.tei.test/api/v1/service/rate-limit");
      const sent = JSON.parse(String(init?.body));
      expect(sent.checks.map((check: { limit: string }) => check.limit)).toEqual(limits);
      expect(String(init?.body)).not.toContain("a@b.tz");
      return Response.json({ retry_after: 42 });
    });
    vi.stubGlobal("fetch", upstream);
    const response = await handler(post(path, body));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it.each([["an outage", async () => { throw new Error("offline"); }], ["an older API", async () => new Response("", { status: 404 })]])(
    "lets people sign in during %s", async (_name, answer) => {
      vi.stubGlobal("fetch", vi.fn(answer));
      expect(await refuseIfTooMany([["login-address", "x"]])).toBeNull();
    });

  it("sends recovery links only to TEI, whatever Host the caller sends", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL) => { urls.push(String(url)); return Response.json({ retry_after: 0 }); }));
    await recover(new NextRequest("https://evil.example/api/research-auth/recover", { method: "POST", body: JSON.stringify({ email: "a@b.tz" }) }));
    expect(decodeURIComponent(urls[1])).toContain("redirect_to=https://tanzania-equity-intelligence.vercel.app/reset-password");
  });
});

it("passes on the calculation service's 429 with its waiting time", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ detail: "x" }, { status: 429, headers: { "retry-after": "7" } })));
  const response = await calculate(post("/api/calculations/capm", {}));
  expect([response.status, response.headers.get("retry-after")]).toEqual([429, "7"]);
});
