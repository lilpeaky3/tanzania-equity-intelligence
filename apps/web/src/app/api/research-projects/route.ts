import { NextRequest, NextResponse } from "next/server";
import { validateResearchProjectPayload } from "@/lib/research-project-validation";
import {
  getResearchSession,
  supabaseRequestHeaders,
  supabaseRestUrl,
} from "@/lib/research-session";

export const runtime = "nodejs";


async function readPayload(response: Response) {
  const raw = await response.text();
  let payload: unknown = null;
  try { payload = raw ? JSON.parse(raw) : null; } catch { /* handled below */ }
  if (!response.ok) {
    const detail = typeof payload === "object" && payload !== null && "message" in payload
      ? String((payload as { message: unknown }).message)
      : typeof payload === "object" && payload !== null && "details" in payload
        ? String((payload as { details: unknown }).details)
        : "The research project could not be saved.";
    throw new Error(detail);
  }
  return payload;
}

async function getWorkspaceId(userId: string, headers: Record<string, string>) {
  const query = new URLSearchParams({
    select: "id",
    owner_id: `eq.${userId}`,
    limit: "1",
  });
  const existing = await fetch(`${supabaseRestUrl("research_workspaces")}?${query}`, {
    headers,
    cache: "no-store",
  });
  const rows = await readPayload(existing) as Array<{ id: string }>;
  if (rows[0]?.id) return rows[0].id;

  const created = await fetch(supabaseRestUrl("research_workspaces"), {
    method: "POST",
    headers: { ...headers, prefer: "return=representation" },
    body: JSON.stringify({
      owner_id: userId,
      name: "Academic research",
      slug: "academic-research",
      description: "Personal workspace for reproducible academic and quantitative research.",
    }),
    cache: "no-store",
  });
  const workspaces = await readPayload(created) as Array<{ id: string }>;
  if (!workspaces[0]?.id) throw new Error("Could not create your research workspace.");
  return workspaces[0].id;
}

export async function GET(request: NextRequest) {
  try {
    const session = await getResearchSession();
    if (!session) return NextResponse.json({ detail: "Sign in to access saved research projects." }, { status: 401 });
    const headers = supabaseRequestHeaders(session.accessToken);
    const projectId = request.nextUrl.searchParams.get("id");

    if (projectId) {
      const query = new URLSearchParams({
        select: "id,title,project_type,status,description,workspace_id,created_at,updated_at",
        id: `eq.${projectId}`,
        owner_id: `eq.${session.user.id}`,
        limit: "1",
      });
      const projectResponse = await fetch(`${supabaseRestUrl("research_projects")}?${query}`, {
        headers,
        cache: "no-store",
      });
      const projects = await readPayload(projectResponse) as Array<Record<string, unknown>>;
      if (!projects[0]) return NextResponse.json({ detail: "Project not found." }, { status: 404 });

      const revisionQuery = new URLSearchParams({
        select: "revision_number,content,created_at",
        project_id: `eq.${projectId}`,
        owner_id: `eq.${session.user.id}`,
        order: "revision_number.desc",
        limit: "1",
      });
      const revisionResponse = await fetch(`${supabaseRestUrl("research_project_revisions")}?${revisionQuery}`, {
        headers,
        cache: "no-store",
      });
      const revisions = await readPayload(revisionResponse) as Array<Record<string, unknown>>;
      return NextResponse.json({ project: projects[0], revision: revisions[0] ?? null });
    }

    const workspaceId = await getWorkspaceId(session.user.id, headers);
    const query = new URLSearchParams({
      select: "id,title,project_type,status,description,created_at,updated_at",
      owner_id: `eq.${session.user.id}`,
      workspace_id: `eq.${workspaceId}`,
      order: "updated_at.desc",
      limit: "100",
    });
    const response = await fetch(`${supabaseRestUrl("research_projects")}?${query}`, {
      headers,
      cache: "no-store",
    });
    const projects = await readPayload(response);
    return NextResponse.json({ workspaceId, projects });
  } catch (error) {
    return NextResponse.json(
      { detail: error instanceof Error ? error.message : "Could not load research projects." },
      { status: 503 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getResearchSession();
    if (!session) return NextResponse.json({ detail: "Sign in before saving a research project." }, { status: 401 });

    let body: unknown;
    try { body = await request.json(); } catch {
      return NextResponse.json({ detail: "The project payload must be valid JSON." }, { status: 400 });
    }

    const validated = validateResearchProjectPayload(body);
    if (!validated.ok) {
      return NextResponse.json({ detail: validated.detail }, { status: 400 });
    }
    const payload = validated.value;

    const headers = supabaseRequestHeaders(session.accessToken);
    const workspaceId = await getWorkspaceId(session.user.id, headers);
    const projectId = payload.id ?? null;
    let savedId = projectId;
    let revisionNumber = 1;

    if (projectId) {
      const lookup = new URLSearchParams({
        select: "id",
        id: `eq.${projectId}`,
        owner_id: `eq.${session.user.id}`,
        limit: "1",
      });
      const existingResponse = await fetch(`${supabaseRestUrl("research_projects")}?${lookup}`, {
        headers,
        cache: "no-store",
      });
      const existing = await readPayload(existingResponse) as Array<{ id: string }>;
      if (!existing[0]) return NextResponse.json({ detail: "Project not found or access denied." }, { status: 404 });

      const revisionQuery = new URLSearchParams({
        select: "revision_number",
        project_id: `eq.${projectId}`,
        owner_id: `eq.${session.user.id}`,
        order: "revision_number.desc",
        limit: "1",
      });
      const revisionsResponse = await fetch(`${supabaseRestUrl("research_project_revisions")}?${revisionQuery}`, {
        headers,
        cache: "no-store",
      });
      const revisions = await readPayload(revisionsResponse) as Array<{ revision_number: number }>;
      revisionNumber = (revisions[0]?.revision_number ?? 0) + 1;

      const updateQuery = new URLSearchParams({ id: `eq.${projectId}`, owner_id: `eq.${session.user.id}` });
      const updateResponse = await fetch(`${supabaseRestUrl("research_projects")}?${updateQuery}`, {
        method: "PATCH",
        headers: { ...headers, prefer: "return=minimal" },
        body: JSON.stringify({ title: payload.title, updated_at: new Date().toISOString() }),
        cache: "no-store",
      });
      await readPayload(updateResponse);
    } else {
      const createResponse = await fetch(supabaseRestUrl("research_projects"), {
        method: "POST",
        headers: { ...headers, prefer: "return=representation" },
        body: JSON.stringify({
          workspace_id: workspaceId,
          owner_id: session.user.id,
          title: payload.title,
          project_type: "academic_research",
          status: "draft",
          description: "Saved from the TEI Academic Research Lab.",
        }),
        cache: "no-store",
      });
      const created = await readPayload(createResponse) as Array<{ id: string }>;
      if (!created[0]?.id) throw new Error("The research project was not created.");
      savedId = created[0].id;
    }

    const revisionResponse = await fetch(supabaseRestUrl("research_project_revisions"), {
      method: "POST",
      headers: { ...headers, prefer: "return=minimal" },
      body: JSON.stringify({
        project_id: savedId,
        owner_id: session.user.id,
        revision_number: revisionNumber,
        content: payload.content,
        change_summary: payload.changeSummary,
      }),
      cache: "no-store",
    });
    await readPayload(revisionResponse);
    return NextResponse.json({ id: savedId, revisionNumber });
  } catch (error) {
    return NextResponse.json(
      { detail: error instanceof Error ? error.message : "Could not save the research project." },
      { status: 503 },
    );
  }
}
