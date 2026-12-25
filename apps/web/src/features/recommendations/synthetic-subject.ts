import type { IssuerReportRecord } from "@/features/issuer-reports/issuer-report-api";

/** Codes of the synthetic simulation instruments (NMB-SIM to TEI-SIM-40). */
export function isSyntheticInstrumentCode(code: string): boolean {
  return /^(?:SYNTH\\d{2}|[A-Z0-9]+-SIM(?:-\\d{2})?)$/.test(code);
}

/**
 * Stand-in for an issuer report, so a synthetic simulation instrument can be
 * selected in the Recommendation Center. It is clearly not a filed report and is
 * only offered when a simulation package was handed over for that instrument.
 */
export function syntheticSubjectReport(code: string, firstDate: string, lastDate: string): IssuerReportRecord {
  return {
    id: `synthetic:${code}`,
    issuer_code: code,
    title: "Synthetic simulation instrument (not a filed report)",
    period_type: "annual",
    period_start: firstDate,
    period_end: lastDate,
    consolidation_scope: "unknown",
    reporting_currency: "TZS",
    registered_by: "TEI synthetic simulation",
    registered_at: `${lastDate}T00:00:00.000Z`,
  };
}
