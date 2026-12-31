export type ResearchProjectPayload = {
  id?: string;
  title: string;
  content: Record<string, unknown>;
  changeSummary: string;
};

export type ResearchProjectPayloadResult =
  | { ok: true; value: ResearchProjectPayload }
  | { ok: false; detail: string };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_CONTENT_BYTES = 1_000_000;

export function validateResearchProjectPayload(body: unknown): ResearchProjectPayloadResult {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, detail: "The project payload must be a JSON object." };
  }

  const candidate = body as Record<string, unknown>;
  const title = typeof candidate.title === "string" ? candidate.title.trim() : "";
  if (!title || title.length > 200) {
    return { ok: false, detail: "Project title must contain between 1 and 200 characters." };
  }

  if (candidate.id !== undefined && (typeof candidate.id !== "string" || !UUID_PATTERN.test(candidate.id))) {
    return { ok: false, detail: "Project ID must be a valid UUID." };
  }

  const content = candidate.content;
  if (typeof content !== "object" || content === null || Array.isArray(content)) {
    return { ok: false, detail: "Project content must be a JSON object no larger than 1 MB." };
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(content);
  } catch {
    return { ok: false, detail: "Project content must be valid JSON." };
  }
  if (new TextEncoder().encode(serialized).byteLength > MAX_CONTENT_BYTES) {
    return { ok: false, detail: "Project content must be a JSON object no larger than 1 MB." };
  }

  const changeSummary = typeof candidate.changeSummary === "string"
    ? candidate.changeSummary.trim().slice(0, 500)
    : "Saved research workspace";

  return {
    ok: true,
    value: {
      ...(typeof candidate.id === "string" ? { id: candidate.id } : {}),
      title,
      content: content as Record<string, unknown>,
      changeSummary,
    },
  };
}
