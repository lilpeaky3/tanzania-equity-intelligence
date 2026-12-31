/**
 * Shared issuer-first identities for deterministic TEI simulation observations.
 * The first 28 codes are a dated DSE ticker reference snapshot; the final 12
 * remain TEI-only synthetic instruments and are not issuer/security identities.
 * All observations retain TEI_SYNTHETIC_DEMO provenance.
 */

export const SANDBOX_SOURCE_CODE = "TEI_SYNTHETIC_DEMO";
export const SANDBOX_INSTRUMENT_COUNT = 40;
export const SANDBOX_TRADING_DAYS = 250;
/** A Monday. */
export const SANDBOX_START_DATE = "2026-01-05";

export const SANDBOX_TICKERS: readonly string[] = [
  "NMB-SIM",
  "CRDB-SIM",
  "TBL-SIM",
  "VODA-SIM",
  "DSE-SIM",
  "DCB-SIM",
  "EABL-SIM",
  "JHL-SIM",
  "KA-SIM",
  "KCB-SIM",
  "MBP-SIM",
  "NICO-SIM",
  "NMG-SIM",
  "PAL-SIM",
  "SWIS-SIM",
  "TCPLC-SIM",
  "TOL-SIM",
  "TTP-SIM",
  "SWALA-SIM",
  "USL-SIM",
  "MKCB-SIM",
  "MCB-SIM",
  "YETU-SIM",
  "MUCOBA-SIM",
  "AFRIPRISE-SIM",
  "JATU-SIM",
  "TCC-SIM",
  "TPCC-SIM",
  "TEI-SIM-29",
  "TEI-SIM-30",
  "TEI-SIM-31",
  "TEI-SIM-32",
  "TEI-SIM-33",
  "TEI-SIM-34",
  "TEI-SIM-35",
  "TEI-SIM-36",
  "TEI-SIM-37",
  "TEI-SIM-38",
  "TEI-SIM-39",
  "TEI-SIM-40"
];
export const SANDBOX_LEGACY_TICKERS: readonly string[] = Array.from(
  { length: SANDBOX_INSTRUMENT_COUNT },
  (_, index) => `SYNTH${String(index + 1).padStart(2, "0")}`,
);

export function tickerFor(index: number): string {
  return SANDBOX_TICKERS[index] ?? `TEI-SIM-${String(index + 1).padStart(2, "0")}`;
}

/** Resolve old persisted sandbox IDs to their new display-safe identities. */
export function canonicalTickerFor(code: string): string {
  const legacyIndex = SANDBOX_LEGACY_TICKERS.indexOf(code.toUpperCase());
  if (legacyIndex >= 0) return tickerFor(legacyIndex);
  return code.toUpperCase();
}

export function isSandboxTicker(code: string): boolean {
  return SANDBOX_TICKERS.includes(canonicalTickerFor(code));
}

function tradingDates(count: number): string[] {
  const dates: string[] = [];
  const cursor = new Date(`${SANDBOX_START_DATE}T00:00:00Z`);
  while (dates.length < count) {
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export const SANDBOX_DATES: readonly string[] = tradingDates(SANDBOX_TRADING_DAYS);
export const SANDBOX_FIRST_DATE = SANDBOX_DATES[0];
export const SANDBOX_LAST_DATE = SANDBOX_DATES[SANDBOX_DATES.length - 1];
