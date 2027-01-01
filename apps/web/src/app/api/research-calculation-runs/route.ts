import { NextRequest, NextResponse } from "next/server";
import {
  getResearchSession,
  supabaseRequestHeaders,
  supabaseRestUrl,
} from "@/lib/research-session";
import { UUID_PATTERN, validateCalculationRunPayload } from "@/lib/calculation-run-validation";
import { engineAgrees, markedMetadata, readVerification } from "@/lib/calculation-verification";
import { refuseIfTooMany } from "@/lib/rate-limit";
import { dataFailure, readRows } from "@/lib/supabase-data";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  try {
    const session = await getResearchSession();
    if (!session) return NextResponse.json({ detail: "Sign in to access calculation history." }, { status: 401 });
    const projectId = request.nextUrl.searchParams.get("projectId");
    if (!projectId) return NextResponse.json({ detail: "A research project ID is required." }, { status: 400 });
    if (!UUID_PATTERN.test(projectId)) return NextResponse.json({ detail: "Project not found." }, { status: 404 });

    const query = new URLSearchParams({
      select: "id,calculation_key,method_version,engine_version,input_payload,assumptions,result_payload,source_references,metadata,input_sha256,result_sha256,created_at",
      project_id: `eq.${projectId}`,
      owner_id: `eq.${session.user.id}`,
      order: "created_at.desc",
      limit: "100",
    });
    const response = await fetch(`${supabaseRestUrl("research_calculation_runs")}?${query}`, {
      headers: supabaseRequestHeaders(session.accessToken),
      cache: "no-store",
    });
    const rows = await readRows(response) as Array<Record<string, unknown>>;
    const runs = rows.map((row) => ({ ...row, verification: readVerification(row, session.user.id, projectId) }));
    return NextResponse.json({ runs });
  } catch (error) {
    return dataFailure(error, { failed: "Could not load calculation history." });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getResearchSession();
    if (!session) return NextResponse.json({ detail: "Sign in before saving a calculation snapshot." }, { status: 401 });

    let body: unknown;
    try { body = await request.json(); } catch {
      return NextResponse.json({ detail: "The calculation-run payload must be valid JSON." }, { status: 400 });
    }
    const validated = validateCalculationRunPayload(body);
    if (!validated.ok) return NextResponse.json({ detail: validated.detail }, { status: 400 });

    const refused = await refuseIfTooMany([["calculation-save-user", session.user.id]]);
    if (refused) return refused;

    const { value, inputSha256, resultSha256 } = validated;
    // The fingerprints show a record has not changed. They do not show who worked out the result,
    // so TEI calculates it again and records whether it agrees.
    const agreed = await engineAgrees(value);
    const metadata = markedMetadata(value.metadata, agreed
      ? { ownerId: session.user.id, projectId: value.projectId, inputSha256, resultSha256 }
      : null);
    const headers = supabaseRequestHeaders(session.accessToken);
    const response = await fetch(supabaseRestUrl("research_calculation_runs"), {
      method: "POST",
      headers: { ...headers, prefer: "return=representation" },
      body: JSON.stringify({
        project_id: value.projectId,
        owner_id: session.user.id,
        calculation_key: value.calculationKey,
        method_version: value.methodVersion,
        engine_version: value.engineVersion,
        input_payload: value.input,
        assumptions: value.assumptions,
        result_payload: value.result,
        source_references: value.sourceReferences,
        metadata,
        input_sha256: inputSha256,
        result_sha256: resultSha256,
        idempotency_key: value.idempotencyKey ?? null,
      }),
      cache: "no-store",
    });
    const saved = await readRows(response) as Array<{ id: string; created_at: string }>;
    if (!saved[0]?.id) throw new Error("The calculation snapshot was not returned after saving.");
    return NextResponse.json({ id: saved[0].id, createdAt: saved[0].created_at, inputSha256, resultSha256, verification: agreed ? "server_verified" : "user_submitted" }, { status: 201 });
  } catch (error) {
    return dataFailure(error, {
      failed: "Could not save the calculation snapshot.",
      duplicate: "This calculation snapshot has already been saved.",
    });
  }
}
