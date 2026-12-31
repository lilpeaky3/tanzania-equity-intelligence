import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resultFingerprint } from "@/lib/calculation-run-validation";

vi.mock("@/lib/research-session", () => ({
  getResearchSession: vi.fn(async () => ({ accessToken: "token", user: { id: "user-1" } })),
  supabaseRequestHeaders: () => ({}),
  supabaseRestUrl: (table: string) => `https://db.test/rest/v1/${table}`,
}));

const runId = "9a8b7c6d-5e4f-4a3b-8c7d-6e5f4a3b2c1d";
const result = { mean: "2", count: 3 };
const saved = {
  id: runId, owner_id: "user-1", calculation_key: "descriptive_statistics", method_version: "1.0.0", engine_version: "0.1.0",
  input_payload: { observations: ["1", "2", "3"] }, result_payload: result, result_sha256: resultFingerprint(result), source_references: [],
};
const replies = (row: object, replayed: object) => vi.fn(async (url: string | URL) =>
  new Response(JSON.stringify(String(url).startsWith("https://db.test") ? [row] : { result: replayed }), { status: 200 }));
const replay = async (body: unknown = { runId }) => {
  const { POST } = await import("./route");
  return POST(new Request("https://tei.test", { method: "POST", body: JSON.stringify(body) }) as NextRequest);
};

beforeEach(() => { vi.stubEnv("TEI_API_BASE_URL", "https://api.test"); vi.stubEnv("TEI_API_SHARED_SECRET", "secret"); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("calculation replay", () => {
  it("confirms a result that the engine reproduces, whatever the key order", async () => {
    vi.stubGlobal("fetch", replies(saved, { count: 3, mean: "2" }));
    expect((await (await replay()).json()).status).toBe("matched");
  });

  it("reports a different result", async () => {
    vi.stubGlobal("fetch", replies(saved, { count: 3, mean: "2.1" }));
    expect((await (await replay()).json()).status).toBe("mismatch");
  });

  it("refuses another method version without calling the engine", async () => {
    const calls = replies({ ...saved, method_version: "2.0.0" }, result);
    vi.stubGlobal("fetch", calls);
    const response = await replay();
    expect(response.status).toBe(409);
    expect(calls).toHaveBeenCalledTimes(1);
  });

  it("rejects a malformed run ID", async () => {
    vi.stubGlobal("fetch", replies(saved, result));
    expect((await replay({ runId: "1" })).status).toBe(400);
  });
});
