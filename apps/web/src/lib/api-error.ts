/**
 * Turns an API error body into one readable sentence. FastAPI reports request validation
 * failures as `detail: [{ loc, msg }]`, which would otherwise be shown to people as raw JSON.
 */
export function readableApiError(raw: string, status?: number): string {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && "detail" in parsed) {
      const detail = (parsed as { detail: unknown }).detail;
      if (typeof detail === "string" && detail.trim()) return detail;
      if (Array.isArray(detail)) {
        const lines = detail.flatMap(item => {
          if (typeof item !== "object" || item === null) return [];
          const { loc, msg } = item as { loc?: unknown; msg?: unknown };
          if (typeof msg !== "string") return [];
          const field = Array.isArray(loc)
            ? loc.filter(part => part !== "body" && part !== "query").join(".")
            : "";
          return [field ? `${field}: ${msg}` : msg];
        });
        if (lines.length) return lines.join("; ");
      }
    }
  } catch {
    // Not JSON: fall through to the plain-text handling below.
  }
  const text = raw.trim();
  if (text && !text.startsWith("{") && !text.startsWith("<")) return text;
  return `The calculation service could not complete the request${status ? ` (${status})` : ""}.`;
}
