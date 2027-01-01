import { createHash } from "node:crypto";

export type CalculationRunPayload = {
  projectId: string;
  calculationKey: string;
  methodVersion: string;
  engineVersion: string;
  input: Record<string, unknown>;
  assumptions: Record<string, unknown>;
  result: Record<string, unknown>;
  sourceReferences: unknown[];
  metadata: Record<string, unknown>;
  idempotencyKey?: string;
};

export type CalculationRunValidation =
  | { ok: true; value: CalculationRunPayload; inputSha256: string; resultSha256: string }
  | { ok: false; detail: string };

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (isObject(value)) {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(canonicalize(value))).digest("hex");
}

/** Fingerprint of what was calculated and from which inputs. */
export function inputFingerprint(run: {
  calculationKey: string; methodVersion: string; engineVersion: string; input: unknown; assumptions: unknown;
}): string {
  return hash(run);
}

/** Fingerprint of a saved or replayed result. Key order does not matter. */
export function resultFingerprint(result: unknown): string {
  return hash({ result });
}

export function validateCalculationRunPayload(body: unknown): CalculationRunValidation {
  if (!isObject(body)) return { ok: false, detail: "The calculation-run payload must be a JSON object." };

  const projectId = typeof body.projectId === "string" ? body.projectId : "";
  if (!UUID_PATTERN.test(projectId)) return { ok: false, detail: "A valid research project ID is required." };

  const calculationKey = typeof body.calculationKey === "string" ? body.calculationKey.trim() : "";
  const methodVersion = typeof body.methodVersion === "string" ? body.methodVersion.trim() : "";
  const engineVersion = typeof body.engineVersion === "string" ? body.engineVersion.trim() : "";
  if (!calculationKey || calculationKey.length > 120) return { ok: false, detail: "Calculation key must contain 1–120 characters." };
  if (!methodVersion || methodVersion.length > 80) return { ok: false, detail: "Method version must contain 1–80 characters." };
  if (!engineVersion || engineVersion.length > 80) return { ok: false, detail: "Engine version must contain 1–80 characters." };

  if (!isObject(body.input) || !isObject(body.assumptions) || !isObject(body.result) || !isObject(body.metadata)) {
    return { ok: false, detail: "Inputs, assumptions, results and metadata must each be JSON objects." };
  }
  if (!Array.isArray(body.sourceReferences)) return { ok: false, detail: "Source references must be a JSON array." };

  const idempotencyKey = body.idempotencyKey === undefined ? undefined : body.idempotencyKey;
  if (idempotencyKey !== undefined && (typeof idempotencyKey !== "string" || idempotencyKey.length < 1 || idempotencyKey.length > 160)) {
    return { ok: false, detail: "Idempotency key must contain 1–160 characters." };
  }

  const value: CalculationRunPayload = {
    projectId, calculationKey, methodVersion, engineVersion,
    input: body.input, assumptions: body.assumptions, result: body.result,
    sourceReferences: body.sourceReferences, metadata: body.metadata,
    ...(typeof idempotencyKey === "string" ? { idempotencyKey } : {}),
  };
  const serialized = JSON.stringify(value);
  if (new TextEncoder().encode(serialized).byteLength > 1_000_000) {
    return { ok: false, detail: "A calculation snapshot cannot exceed 1 MB." };
  }

  const inputSha256 = inputFingerprint({ calculationKey, methodVersion, engineVersion, input: value.input, assumptions: value.assumptions });
  const resultSha256 = resultFingerprint(value.result);
  if (!SHA256_PATTERN.test(inputSha256) || !SHA256_PATTERN.test(resultSha256)) {
    return { ok: false, detail: "The calculation snapshot could not be fingerprinted." };
  }
  return { ok: true, value, inputSha256, resultSha256 };
}
