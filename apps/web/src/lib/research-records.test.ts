import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as listProjects, POST as saveProject } from "../app/api/research-projects/route";
import { GET as listRuns, POST as saveRun } from "../app/api/research-calculation-runs/route";
import { POST as replay } from "../app/api/research-calculation-runs/replay/route";
import { resultFingerprint } from "./calculation-run-validation";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: async () => ({
  get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
  set: (name: string, value: string) => { if (value) jar.set(name, value); else jar.delete(name); },
}) }));

const ME = "11111111-1111-4111-8111-111111111111";
const PROJECT = "9a8b7c6d-5e4f-4a3b-8c7d-6e5f4a3b2c1d";
const RUN = "22222222-2222-4222-8222-222222222222";
const RESULT = { mean: "2", observations: 3 };
const run = (changes = {}) => ({
  projectId: PROJECT, calculationKey: "descriptive_statistics", methodVersion: "1.0.0", engineVersion: "0.1.0",
  input: { observations: ["1", "2", "3"] }, assumptions: {}, result: RESULT, sourceReferences: ["x"], metadata: { note: "mine" }, ...changes,
});

type Row = Record<string, unknown>;
let stored: Row[];
let requests: { method: string; url: URL; body: Row | null }[];
let engine: () => Promise<Response>;
let data: (url: URL, method: string) => Response | undefined;

beforeEach(() => {
  jar.clear(); jar.set("tei_research_access", "token");
  stored = []; requests = []; data = () => undefined;
  engine = async () => Response.json({ methodology_version: "1.0.0", result: RESULT });
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.stubEnv("TEI_API_BASE_URL", "https://api.tei.test");
  vi.stubEnv("TEI_API_SHARED_SECRET", "secret");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(input), method = init?.method ?? "GET";
    if (url.pathname === "/auth/v1/user") return jar.get("tei_research_access") === "token" ? Response.json({ id: ME }) : new Response("", { status: 401 });
    if (url.pathname === "/auth/v1/token") return new Response("", { status: 400 });
    if (url.pathname.endsWith("/rate-limit")) return Response.json({ retry_after: 0 });
    if (url.pathname.includes("/calculations/")) return engine();
    const body = init?.body ? JSON.parse(String(init.body)) as Row : null;
    requests.push({ method, url, body });
    if (url.pathname.endsWith("research_workspaces")) return Response.json([{ id: "workspace" }]);
    const special = data(url, method);
    if (special) return special;
    if (method === "POST" && url.pathname.endsWith("calculation_runs")) { stored.push({ id: RUN, created_at: "now", ...body }); return Response.json([stored.at(-1)]); }
    return Response.json(url.pathname.endsWith("calculation_runs") ? stored : []);
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const get = (path: string) => new NextRequest(`https://tei.test${path}`);
const post = (body: object) => new NextRequest("https://tei.test/", { method: "POST", body: JSON.stringify(body) });
const history = async () => (await (await listRuns(get(`/?projectId=${PROJECT}`))).json()).runs as Row[];

describe("who vouches for a saved calculation", () => {
  it("marks a result TEI worked out again and got the same", async () => {
    const saved = await (await saveRun(post(run()))).json();
    expect(saved).toMatchObject({ id: RUN, verification: "server_verified" });
    expect((await history())[0]).toMatchObject({ result_payload: RESULT, verification: { status: "server_verified" } });
  });

  it.each([
    ["a changed result", { result: { ...RESULT, mean: "999" } }],
    ["another method version", { methodVersion: "9.9.9" }],
    ["a method TEI cannot repeat", { calculationKey: "valuation-irr-xirr" }],
    ["a made-up method", { calculationKey: "constructor" }],
    ["a mark the browser wrote itself", { calculationKey: "made-up", metadata: { tei_verification: { checked_at: "now", signature: "a".repeat(64) } } }],
  ])("still saves %s, but only as submitted", async (_name, changes) => {
    const response = await saveRun(post(run(changes)));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ verification: "user_submitted" });
    expect(stored[0].metadata).not.toHaveProperty("tei_verification");
    expect((await history())[0].verification).toEqual({ status: "user_submitted" });
  });

  it("saves as submitted when the calculation service is down", async () => {
    engine = async () => { throw new Error("offline"); };
    expect(await (await saveRun(post(run()))).json()).toMatchObject({ verification: "user_submitted" });
  });

  it("sees through a genuine mark moved onto other content", async () => {
    await saveRun(post(run()));
    const genuine = stored[0];
    stored = [
      { ...genuine, result_payload: { mean: "999" } },
      { ...genuine, input_payload: { observations: ["9"] } },
      { ...genuine, calculation_key: "dcf-fcff" },
      { ...genuine, metadata: { tei_verification: { checked_at: "now", signature: "é" } } },
      { ...genuine, metadata: {} }, // Saved before marks existed.
    ];
    expect((await history()).map((row) => (row.verification as Row).status)).toEqual(Array(5).fill("user_submitted"));
  });

  it("does not report a match when the stored result was altered beside its fingerprint", async () => {
    const genuine = { id: RUN, owner_id: ME, calculation_key: "descriptive_statistics", method_version: "1.0.0", engine_version: "0.1.0",
      input_payload: { observations: ["1"] }, result_payload: RESULT, result_sha256: resultFingerprint(RESULT) };
    stored = [genuine];
    expect((await (await replay(post({ runId: RUN }))).json()).status).toBe("matched");
    stored = [{ ...genuine, result_payload: { mean: "999" } }];
    expect((await (await replay(post({ runId: RUN }))).json()).status).toBe("mismatch");
  });
});

describe("one person's records stay theirs", () => {
  it("asks only for the signed-in person's rows and ignores an owner in the request", async () => {
    await listRuns(get(`/?projectId=${PROJECT}&owner_id=eq.someone`));
    await listProjects(get(`/?id=${PROJECT}&owner_id=eq.someone`));
    await saveRun(post({ ...run(), ownerId: "someone", owner_id: "someone" }));
    for (const { url, method, body } of requests) {
      if (method === "GET") expect(url.searchParams.getAll("owner_id")).toEqual([`eq.${ME}`]);
      else expect(body).toMatchObject({ owner_id: ME });
    }
  });

  it("answers 404 for someone else's project, run or a malformed ID", async () => {
    expect((await listProjects(get(`/?id=${PROJECT}`))).status).toBe(404);
    expect((await listProjects(get("/?id=eq.1,or=(1)"))).status).toBe(404);
    expect((await listRuns(get("/?projectId=nope"))).status).toBe(404);
    expect((await replay(post({ runId: RUN }))).status).toBe(404);
    stored = [{ id: RUN, owner_id: "someone-else" }];
    expect((await replay(post({ runId: RUN }))).status).toBe(404);
    const update = await saveProject(post({ id: PROJECT, title: "Mine now", content: {}, changeSummary: "x" }));
    expect(update.status).toBe(404);
    expect(requests.some(({ method }) => method === "PATCH")).toBe(false);
  });

  it("keeps database messages out of answers", async () => {
    const refuse = (code: string, status: number) => { data = (_url, method) => method === "POST"
      ? Response.json({ code, message: 'new row violates policy for table "research_calculation_runs"' }, { status }) : undefined; };
    for (const [code, upstream, expected] of [["42501", 403, 404], ["23503", 409, 404], ["23505", 409, 409], ["XX000", 500, 503]] as const) {
      refuse(code, upstream);
      const response = await saveRun(post(run()));
      expect(response.status).toBe(expected);
      expect(await response.text()).not.toMatch(/violates|research_calculation_runs/);
    }
  });

  it("refuses expired and missing sessions, and clears the old cookie", async () => {
    jar.set("tei_research_access", "expired");
    for (const call of [() => listProjects(get("/")), () => listRuns(get(`/?projectId=${PROJECT}`)), () => saveRun(post(run())), () => saveProject(post({})), () => replay(post({ runId: RUN }))]) {
      expect((await call()).status).toBe(401);
    }
    expect(jar.size).toBe(0);
    expect(requests).toEqual([]);
  });
});
