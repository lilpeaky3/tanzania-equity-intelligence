import { createHmac, timingSafeEqual } from "node:crypto";
import { inputFingerprint, resultFingerprint, type CalculationRunPayload } from "./calculation-run-validation";
import repeatable from "./repeatable-calculations.json";

/** Who vouches for a saved result: TEI's own engine, or only the person who saved it. */
export type Verification = { status: "server_verified"; checkedAt: string } | { status: "user_submitted" };

/** The metadata key only this server may write. */
const MARK = "tei_verification";

/**
 * Methods whose saved input can be sent to the engine again, and the input fields it takes.
 * Relative valuation and IRR combine several calculations, so they stay marked as submitted.
 * apps/api/tests/test_repeatable_calculations_contract.py checks this list against the engine.
 */
const METHODS: Record<string, { path: string; fields: string[] }> = repeatable;

/** Runs the saved inputs through the calculation service and compares the whole result. */
export async function engineAgrees(run: CalculationRunPayload): Promise<boolean> {
  const method = Object.hasOwn(METHODS, run.calculationKey) ? METHODS[run.calculationKey] : undefined;
  const base = process.env.TEI_API_BASE_URL;
  const secret = process.env.TEI_API_SHARED_SECRET;
  if (!method || !base || !secret) return false;
  try {
    const input = Object.fromEntries(method.fields.filter((name) => name in run.input).map((name) => [name, run.input[name]]));
    const response = await fetch(new URL(`/api/v1/calculations/${method.path}`, base), {
      method: "POST",
      headers: { "content-type": "application/json", "x-tei-api-key": secret },
      body: JSON.stringify(input),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return false;
    const envelope = await response.json() as { methodology_version?: unknown; result?: unknown };
    const result = Array.isArray(envelope.result) ? { scenarios: envelope.result } : envelope.result;
    return envelope.methodology_version === run.methodVersion && resultFingerprint(result) === resultFingerprint(run.result);
  } catch {
    return false;
  }
}

function signature(ownerId: string, projectId: string, inputSha256: string, resultSha256: string, checkedAt: string) {
  return createHmac("sha256", process.env.TEI_API_SHARED_SECRET ?? "")
    .update(JSON.stringify(["tei-calculation-v1", ownerId, projectId, inputSha256, resultSha256, checkedAt]))
    .digest("hex");
}

/** Metadata to store: whatever the browser claimed is dropped, and a signed mark is added if TEI agrees. */
export function markedMetadata(
  metadata: Record<string, unknown>,
  verified: { ownerId: string; projectId: string; inputSha256: string; resultSha256: string } | null,
): Record<string, unknown> {
  const clean = Object.fromEntries(Object.entries(metadata).filter(([key]) => key !== MARK));
  if (!verified) return clean;
  const checkedAt = new Date().toISOString();
  return { ...clean, [MARK]: { checked_at: checkedAt, signature: signature(verified.ownerId, verified.projectId, verified.inputSha256, verified.resultSha256, checkedAt) } };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Reads the mark on a stored record. The fingerprints are worked out again from the stored inputs
 * and result, because a signed-in person can add rows to their own history without this server.
 */
export function readVerification(row: Record<string, unknown>, ownerId: string, projectId: string): Verification {
  const mark = isRecord(row.metadata) ? row.metadata[MARK] : undefined;
  if (!process.env.TEI_API_SHARED_SECRET || !isRecord(mark) ||
      typeof mark.checked_at !== "string" || typeof mark.signature !== "string") return { status: "user_submitted" };
  const input = inputFingerprint({
    calculationKey: String(row.calculation_key), methodVersion: String(row.method_version),
    engineVersion: String(row.engine_version), input: row.input_payload, assumptions: row.assumptions,
  });
  const expected = Buffer.from(signature(ownerId, projectId, input, resultFingerprint(row.result_payload), mark.checked_at));
  const supplied = Buffer.from(mark.signature);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied)
    ? { status: "server_verified", checkedAt: mark.checked_at }
    : { status: "user_submitted" };
}
