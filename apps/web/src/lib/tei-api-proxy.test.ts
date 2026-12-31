import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/market-data/ingestion/scheduled/route";
import { safeApiPath } from "./tei-api-proxy";

describe("safeApiPath", () => {
  it("joins and encodes ordinary segments", () => {
    expect(safeApiPath(["reports", "a b"])).toBe("reports/a%20b");
    expect(safeApiPath([])).toBe("");
  });

  it.each([[["..", "calculations"]], [["."]], [["../ready"]], [["a\\b"]], [[""]]])("refuses %j", (path) => {
    expect(safeApiPath(path)).toBeNull();
  });
});

describe("scheduled ingestion route", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  const call = (authorization?: string) =>
    GET(new Request("https://tei.test/api/market-data/ingestion/scheduled", { headers: authorization ? { authorization } : {} }));

  it("never contacts the API for a caller without the secret", async () => {
    const upstream = vi.fn();
    vi.stubGlobal("fetch", upstream);
    vi.stubEnv("CRON_SECRET", "expected");
    vi.stubEnv("NEXT_PUBLIC_TEI_API_URL", "https://api.tei.test");
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("forwards an authorised cron call", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ count: 1 }, { status: 202 })));
    vi.stubEnv("CRON_SECRET", "expected");
    vi.stubEnv("NEXT_PUBLIC_TEI_API_URL", "https://api.tei.test");
    expect((await call("Bearer expected")).status).toBe(202);
  });
});
