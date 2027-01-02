import type { IssuerReportRecord } from "@/features/issuer-reports/issuer-report-api";
import { FIRST_TRADE_DATE, LAST_TRADE_DATE, MARKET_SOURCE, canonicalTickerFor, shareProfile, sourceName } from "@/features/market-data/market-data";

const PREFIX = "market:";

/** Lets a listed share be scored from the market feed when no issuer report is registered for it. */
export function listedShareSubject(ticker: string): IssuerReportRecord {
  const code = canonicalTickerFor(ticker);
  return {
    id: `${PREFIX}${code}`,
    issuer_code: code,
    title: shareProfile(code).name,
    period_type: "annual",
    period_start: FIRST_TRADE_DATE,
    period_end: LAST_TRADE_DATE,
    consolidation_scope: "unknown",
    reporting_currency: "TZS",
    registered_by: sourceName(MARKET_SOURCE),
    registered_at: `${LAST_TRADE_DATE}T00:00:00.000Z`,
  };
}

/** True when the choice stands for the market feed, not for a registered issuer report. */
export const usesMarketFigures = (report: IssuerReportRecord) => report.id.startsWith(PREFIX);
