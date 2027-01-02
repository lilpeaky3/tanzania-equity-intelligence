import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "../app/api/market-data/ingestion/scheduled/route";
import { bodyLimit, readBody, safeApiPath } from "./tei-api-proxy";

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

  it("only delivers the market engine's days while there is no scheduler secret", async () => {
    const upstream = vi.fn(async () => Response.json({ days_added: 0, latest: "2026-12-31" }));
    vi.stubGlobal("fetch", upstream);
    vi.stubEnv("CRON_SECRET", "");
    expect((await call()).status).toBe(503);
    vi.stubEnv("TEI_API_BASE_URL", "https://api.tei.test");
    vi.stubEnv("TEI_API_SHARED_SECRET", "shared");
    expect((await call("Bearer anything")).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(String((upstream.mock.calls as unknown[][])[0][0])).toBe("https://api.tei.test/api/v1/service/market-engine/deliver");
  });

  it("forwards an authorised cron call", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ count: 1 }, { status: 202 })));
    vi.stubEnv("CRON_SECRET", "expected");
    vi.stubEnv("NEXT_PUBLIC_TEI_API_URL", "https://api.tei.test");
    expect((await call("Bearer expected")).status).toBe(202);
  });
});

describe("upload size", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("fits the hosting limit by default and ignores a broken setting", () => {
    const evidence = () => bodyLimit("issuer-reports", ["id", "evidence", "upload"]);
    expect(evidence()).toBeLessThan(4_500_000);
    const standard = evidence();
    for (const value of ["", "0", "-1", "lots"]) { vi.stubEnv("TEI_MAX_EVIDENCE_BYTES", value); expect(evidence()).toBe(standard); }
    vi.stubEnv("TEI_MAX_EVIDENCE_BYTES", "9999999999");
    expect(evidence()).toBeLessThan(71 * 1024 * 1024);
    expect(bodyLimit("issuer-reports", ["id", "extraction-runs"])).toBe(2 * 1024 * 1024);
  });

  it("returns the exact bytes within the limit and stops reading past it", async () => {
    const send = (body: BodyInit, headers = {}) => new Request("https://tei.test/", { method: "POST", body, headers, duplex: "half" } as RequestInit);
    expect(new Uint8Array((await readBody(send(new Uint8Array([1, 2, 3])), 3))!)).toEqual(new Uint8Array([1, 2, 3]));
    expect((await readBody(send(""), 3))!.byteLength).toBe(0);
    expect(await readBody(send("1234"), 3)).toBeNull();
    expect(await readBody(send("1", { "content-length": "999" }), 3)).toBeNull();
    let pulled = 0;
    const endless = new ReadableStream({ pull(controller) { pulled += 1; controller.enqueue(new Uint8Array(1000)); } });
    expect(await readBody(send(endless), 5000)).toBeNull();
    expect(pulled).toBeLessThan(10);
  });
});
