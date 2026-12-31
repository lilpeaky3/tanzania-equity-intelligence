import { describe, expect, it } from "vitest";
import { validateResearchProjectPayload } from "./research-project-validation";

const validId = "9a8b7c6d-5e4f-4a3b-8c7d-6e5f4a3b2c1d";

describe("validateResearchProjectPayload", () => {
  it("accepts a valid new project and applies safe defaults", () => {
    expect(validateResearchProjectPayload({ title: "  DSE research  ", content: { analysis: "dcf" } })).toEqual({
      ok: true,
      value: { title: "DSE research", content: { analysis: "dcf" }, changeSummary: "Saved research workspace" },
    });
  });

  it("accepts a valid existing project UUID and bounded change summary", () => {
    const result = validateResearchProjectPayload({
      id: validId, title: "Research", content: { values: [1, 2] }, changeSummary: "  Updated assumptions  ",
    });
    expect(result).toEqual({
      ok: true,
      value: { id: validId, title: "Research", content: { values: [1, 2] }, changeSummary: "Updated assumptions" },
    });
  });

  it.each([null, [], "project", 42])("rejects non-object payloads: %s", (payload) => {
    expect(validateResearchProjectPayload(payload).ok).toBe(false);
  });

  it.each(["", "   ", "x".repeat(201), null, 12])("rejects invalid titles: %s", (title) => {
    expect(validateResearchProjectPayload({ title, content: {} }).ok).toBe(false);
  });

  it("rejects malformed project IDs", () => {
    expect(validateResearchProjectPayload({ id: "not-a-uuid", title: "Research", content: {} })).toEqual({
      ok: false, detail: "Project ID must be a valid UUID.",
    });
  });

  it.each([null, [], "text", 7])("rejects non-object project content: %s", (content) => {
    expect(validateResearchProjectPayload({ title: "Research", content }).ok).toBe(false);
  });

  it("rejects project content larger than one megabyte", () => {
    const result = validateResearchProjectPayload({ title: "Research", content: { text: "x".repeat(1_000_001) } });
    expect(result).toEqual({
      ok: false, detail: "Project content must be a JSON object no larger than 1 MB.",
    });
  });

  it("truncates change summaries to 500 characters", () => {
    const result = validateResearchProjectPayload({
      title: "Research", content: {}, changeSummary: "x".repeat(600),
    });
    expect(result.ok && result.value.changeSummary).toHaveLength(500);
  });
});
