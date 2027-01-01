import { NextRequest, NextResponse } from "next/server";
import {
  getResearchSession,
  supabaseRequestHeaders,
  supabaseRestUrl,
} from "@/lib/research-session";
import { resultFingerprint } from "@/lib/calculation-run-validation";
import { refuseIfTooMany } from "@/lib/rate-limit";

export const runtime = "nodejs";

const REPLAY_METHODS: Record<string, { path: string; methodVersion: string; engineVersion: string }> = {
  descriptive_statistics: {
    path: "academic/descriptive-statistics",
    methodVersion: "1.0.0",
    engineVersion: "0.1.0",
  },
  pearson_correlation: {
    path: "academic/correlation",
    methodVersion: "1.0.0",
    engineVersion: "0.1.0",
  },
  simple_linear_regression: {
    path: "academic/regression",
    methodVersion: "1.0.0",
    engineVersion: "0.1.0",
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: NextRequest) {
  try {
    const session = await getResearchSession();
    if (!session) {
      return NextResponse.json({ detail: "Sign in to replay a saved calculation." }, { status: 401 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ detail: "A valid JSON replay request is required." }, { status: 400 });
    }
    if (!isRecord(body) || typeof body.runId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.runId)) {
      return NextResponse.json({ detail: "A valid saved calculation run ID is required." }, { status: 400 });
    }

    const query = new URLSearchParams({
      select: "id,owner_id,calculation_key,method_version,engine_version,input_payload,result_payload,input_sha256,result_sha256,source_references",
      id: `eq.${body.runId}`,
      owner_id: `eq.${session.user.id}`,
      limit: "1",
    });
    const savedResponse = await fetch(`${supabaseRestUrl("research_calculation_runs")}?${query}`, {
      headers: supabaseRequestHeaders(session.accessToken),
      cache: "no-store",
    });
    const savedText = await savedResponse.text();
    let savedPayload: unknown;
    try { savedPayload = savedText ? JSON.parse(savedText) : null; } catch { savedPayload = null; }
    if (!savedResponse.ok) {
      return NextResponse.json({ detail: "Saved calculation could not be retrieved." }, { status: 502 });
    }
    const saved = Array.isArray(savedPayload) ? savedPayload[0] : null;
    if (!isRecord(saved) || saved.owner_id !== session.user.id) {
      return NextResponse.json({ detail: "Saved calculation was not found for this account." }, { status: 404 });
    }

    const method = REPLAY_METHODS[String(saved.calculation_key)];
    if (!method || saved.method_version !== method.methodVersion || saved.engine_version !== method.engineVersion) {
      return NextResponse.json({
        status: "non_replayable",
        reason: "This calculation method or engine version is not registered for exact replay. The original snapshot remains unchanged.",
        originalMethodVersion: saved.method_version,
        originalEngineVersion: saved.engine_version,
      }, { status: 409 });
    }
    if (!isRecord(saved.input_payload) || !isRecord(saved.result_payload)) {
      return NextResponse.json({
        status: "non_replayable",
        reason: "The saved input or result is not a supported calculation object.",
      }, { status: 409 });
    }

    const apiBase = process.env.TEI_API_BASE_URL;
    const serviceSecret = process.env.TEI_API_SHARED_SECRET;
    if (!apiBase || !serviceSecret) {
      return NextResponse.json({ detail: "The calculation service is not configured for replay." }, { status: 503 });
    }

    let target: URL;
    try {
      target = new URL(`/api/v1/calculations/${method.path}`, apiBase);
      if (target.protocol !== "https:" && target.hostname !== "localhost" && target.hostname !== "127.0.0.1") {
        return NextResponse.json({ detail: "Calculation API must use HTTPS outside local development." }, { status: 500 });
      }
    } catch {
      return NextResponse.json({ detail: "TEI_API_BASE_URL is invalid." }, { status: 500 });
    }

    const refused = await refuseIfTooMany([["calculation-save-user", session.user.id]]);
    if (refused) return refused;

    const replayResponse = await fetch(target, {
      method: "POST",
      headers: { "content-type": "application/json", "x-tei-api-key": serviceSecret },
      body: JSON.stringify(saved.input_payload),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const replayText = await replayResponse.text();
    let replayPayload: unknown;
    try { replayPayload = replayText ? JSON.parse(replayText) : null; } catch { replayPayload = null; }
    if (!replayResponse.ok || !isRecord(replayPayload) || !isRecord(replayPayload.result)) {
      return NextResponse.json({
        status: "replay_failed",
        detail: "The registered calculation engine could not reproduce this run.",
        upstreamStatus: replayResponse.status,
      }, { status: 502 });
    }

    const replayedResultHash = resultFingerprint(replayPayload.result);
    // Compare with the stored result as well as its stored fingerprint, so an altered result
    // beside a genuine fingerprint is not reported as a match.
    const matches = replayedResultHash === saved.result_sha256 &&
      replayedResultHash === resultFingerprint(saved.result_payload);
    return NextResponse.json({
      status: matches ? "matched" : "mismatch",
      runId: saved.id,
      calculationKey: saved.calculation_key,
      methodVersion: saved.method_version,
      engineVersion: saved.engine_version,
      originalResultSha256: saved.result_sha256,
      replayedResultSha256: replayedResultHash,
      result: replayPayload.result,
      sourceReferences: saved.source_references,
      detail: matches
        ? "The registered calculation engine reproduced the saved result fingerprint."
        : "The replay result differs from the saved fingerprint. The original snapshot was not changed.",
    });
  } catch {
    return NextResponse.json({ detail: "The calculation replay could not be completed." }, { status: 503 });
  }
}
