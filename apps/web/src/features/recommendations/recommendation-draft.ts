import { usesMarketFigures } from "./listed-share-subject";
import type { BuyHoldSellRecommendationRequest } from "@/lib/calculation-api";
import type { IssuerReportRecord } from "@/features/issuer-reports/issuer-report-api";
import type { RecommendationHandoff } from "./recommendation-handoff";

/** Form state of the Recommendation Center. Every value is a string so it can live in sessionStorage. */
export type Draft = {
  asOf: string;
  valuationMethod: "DCF" | "DDM" | "MODEL" | "";
  valuationIssuerCode: string;
  valuationSecurityCode: string;
  valuationUpside: string;
  valuationDate: string;
  valuationSource: string;
  fairValue: string;
  /** Currency of the valuation output; also posted as the request's single currency. */
  currencyCode: string;
  currentSharePrice: string;
  priceCurrencyCode: string;
  priceInstrumentCode: string;
  priceObservedAt: string;
  priceSourceReference: string;
  roe: string;
  debtToEquity: string;
  qualityIssuerCode: string;
  qualityDate: string;
  qualitySource: string;
  dividendYield: string;
  dividendsIssuerCode: string;
  dividendsDate: string;
  dividendsSource: string;
  trend: string;
  trendInstrumentCode: string;
  trendDate: string;
  trendSource: string;
  zeroTradingRatio: string;
  amihud: string;
  liquidityInstrumentCode: string;
  liquidityDate: string;
  liquiditySource: string;
  /** The issuer this draft's evidence was prepared for; evidence is cleared if another issuer is chosen. */
  evidenceIssuerCode: string;
  /** "yes" once the user confirms inputs that carry no recorded subject belong to the selected issuer. */
  confirmUnlabelled: string;
};

export const emptyDraft: Draft = {
  asOf: "",
  valuationMethod: "",
  valuationIssuerCode: "",
  valuationSecurityCode: "",
  valuationUpside: "",
  valuationDate: "",
  valuationSource: "",
  fairValue: "",
  currencyCode: "",
  currentSharePrice: "",
  priceCurrencyCode: "",
  priceInstrumentCode: "",
  priceObservedAt: "",
  priceSourceReference: "",
  roe: "",
  debtToEquity: "",
  qualityIssuerCode: "",
  qualityDate: "",
  qualitySource: "",
  dividendYield: "",
  dividendsIssuerCode: "",
  dividendsDate: "",
  dividendsSource: "",
  trend: "",
  trendInstrumentCode: "",
  trendDate: "",
  trendSource: "",
  zeroTradingRatio: "",
  amihud: "",
  liquidityInstrumentCode: "",
  liquidityDate: "",
  liquiditySource: "",
  evidenceIssuerCode: "",
  confirmUnlabelled: "",
};

/** Fields holding evidence, as opposed to the as-of timestamp the user chooses. */
const EVIDENCE_FIELDS = (Object.keys(emptyDraft) as Array<keyof Draft>).filter(key => key !== "asOf");

export function clearEvidence(draft: Draft): Draft {
  const next: Draft = { ...draft };
  for (const key of EVIDENCE_FIELDS) (next as Record<keyof Draft, string>)[key] = emptyDraft[key];
  return next;
}

export function hasEvidence(draft: Draft): boolean {
  return EVIDENCE_FIELDS.some(key => key !== "confirmUnlabelled" && Boolean(draft[key]));
}

/** The issuer the draft's evidence was prepared for, if it records one. */
export function draftIssuerCode(draft: Draft): string {
  return draft.evidenceIssuerCode || draft.valuationIssuerCode || draft.qualityIssuerCode || draft.dividendsIssuerCode;
}

export function timestamp(value: string, label: string) {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw new Error(`${label} must be a valid date and time.`);
  return parsed.toISOString();
}

export function localDateTime(value: string) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Applies a handoff to a draft. Each evidence block is replaced whole, never half-merged. */
export function draftFromHandoff(base: Draft, handoff: RecommendationHandoff): Draft {
  const next: Draft = { ...base };
  if (handoff.fairValue) {
    Object.assign(next, {
      valuationMethod: handoff.valuationMethod ?? "",
      valuationIssuerCode: handoff.valuationIssuerCode ?? "",
      valuationSecurityCode: handoff.valuationSecurityCode ?? "",
      fairValue: handoff.fairValue,
      currencyCode: handoff.valuationCurrencyCode ?? "",
      valuationSource: handoff.valuationSource ?? "",
      valuationDate: localDateTime(handoff.valuationObservedAt ?? ""),
      evidenceIssuerCode: handoff.valuationIssuerCode ?? next.evidenceIssuerCode,
    });
  }
  if (handoff.currentSharePrice) {
    Object.assign(next, {
      currentSharePrice: handoff.currentSharePrice,
      priceCurrencyCode: handoff.priceCurrencyCode ?? "",
      priceInstrumentCode: handoff.priceInstrumentCode ?? "",
      priceObservedAt: localDateTime(handoff.priceObservedAt ?? ""),
      priceSourceReference: handoff.priceSourceReference ?? "",
    });
  }
  if (handoff.priceTrendPct) {
    Object.assign(next, {
      trend: handoff.priceTrendPct,
      trendInstrumentCode: handoff.trendInstrumentCode ?? "",
      trendDate: localDateTime(handoff.trendObservedAt ?? ""),
      trendSource: handoff.trendSource ?? "",
    });
  }
  if (handoff.liquidityZeroTradingRatio) {
    Object.assign(next, {
      zeroTradingRatio: handoff.liquidityZeroTradingRatio,
      amihud: handoff.liquidityAmihud ?? "",
      liquidityInstrumentCode: handoff.liquidityInstrumentCode ?? "",
      liquidityDate: localDateTime(handoff.liquidityObservedAt ?? ""),
      liquiditySource: handoff.liquiditySource ?? "",
    });
  }
  if (handoff.qualityRoePct) {
    Object.assign(next, {
      roe: handoff.qualityRoePct,
      debtToEquity: handoff.qualityDebtToEquity ?? "",
      qualityIssuerCode: handoff.qualityIssuerCode ?? "",
      qualityDate: localDateTime(handoff.qualityObservedAt ?? ""),
      qualitySource: handoff.qualitySource ?? "",
    });
  }
  if (handoff.dividendYieldPct) {
    Object.assign(next, {
      dividendYield: handoff.dividendYieldPct,
      dividendsIssuerCode: handoff.dividendsIssuerCode ?? "",
      dividendsDate: localDateTime(handoff.dividendsObservedAt ?? ""),
      dividendsSource: handoff.dividendsSource ?? "",
    });
  }
  // New evidence invalidates any earlier confirmation of unlabelled inputs.
  if (Object.keys(handoff).length) next.confirmUnlabelled = "";
  return next;
}

function sourceFields(
  draft: Draft,
  metricFields: Array<[string, keyof Draft]>,
  date: string,
  source: string,
  observedAtField: string,
  sourceReferenceField: string,
  label: string,
): Record<string, string> {
  const entries = metricFields.map(([, field]) => draft[field]);
  const hasMetrics = entries.some(Boolean);
  if (!hasMetrics) return {};
  if (entries.some(value => !value)) {
    throw new Error(`Complete every ${label} metric or leave the category blank.`);
  }
  if (!date || !source.trim()) {
    throw new Error(`Add an observation timestamp and source reference for ${label}.`);
  }
  const result: Record<string, string> = {
    [observedAtField]: timestamp(date, `${label} timestamp`),
    [sourceReferenceField]: source.trim(),
  };
  for (const [inputField, draftField] of metricFields) {
    const value = draft[draftField];
    if (typeof value !== "string") {
      throw new Error(`${label} metric ${inputField} must be a text value.`);
    }
    result[inputField] = value;
  }
  return result;
}

export function toRequest(report: IssuerReportRecord, draft: Draft): BuyHoldSellRecommendationRequest {
  if (!draft.asOf) throw new Error("Choose the recommendation as-of timestamp.");
  let valuationInputs: Partial<BuyHoldSellRecommendationRequest>;
  if (draft.fairValue) {
    if (draft.valuationIssuerCode !== report.issuer_code) {
      throw new Error("The valuation issuer does not match the selected issuer report.");
    }
    if (!draft.currentSharePrice || !Number.isFinite(Number(draft.currentSharePrice)) || Number(draft.currentSharePrice) <= 0) {
      throw new Error("Enter a positive current share price in the DCF output currency.");
    }
    if (!draft.valuationDate || !draft.valuationSource) {
      throw new Error("Add the DCF output timestamp and provenance reference.");
    }
    if (!draft.priceObservedAt || !draft.priceSourceReference.trim()) {
      throw new Error("Add the current share-price timestamp and source reference.");
    }
    valuationInputs = {
      valuation_fair_value_per_share: draft.fairValue,
      valuation_current_share_price: draft.currentSharePrice,
      valuation_currency_code: draft.currencyCode,
      valuation_observed_at: timestamp(draft.valuationDate, "DCF output timestamp"),
      valuation_source_reference: draft.valuationSource,
      valuation_price_observed_at: timestamp(draft.priceObservedAt, "Current share-price timestamp"),
      valuation_price_source_reference: draft.priceSourceReference.trim(),
    };
  } else {
    valuationInputs = sourceFields(
      draft,
      [["valuation_upside_pct", "valuationUpside"]],
      draft.valuationDate,
      draft.valuationSource,
      "valuation_observed_at",
      "valuation_source_reference",
      "valuation",
    );
  }
  return {
    issuer_code: report.issuer_code,
    company_name: usesMarketFigures(report) ? report.title : report.issuer_code,
    as_of: timestamp(draft.asOf, "As-of timestamp"),
    ...valuationInputs,
    ...sourceFields(draft, [["return_on_equity_pct", "roe"], ["debt_to_equity", "debtToEquity"]], draft.qualityDate, draft.qualitySource, "financial_quality_observed_at", "financial_quality_source_reference", "financial quality"),
    ...sourceFields(draft, [["dividend_yield_pct", "dividendYield"]], draft.dividendsDate, draft.dividendsSource, "dividends_observed_at", "dividends_source_reference", "dividends"),
    ...sourceFields(draft, [["price_trend_pct", "trend"]], draft.trendDate, draft.trendSource, "market_trend_observed_at", "market_trend_source_reference", "market trend"),
    ...sourceFields(draft, [["zero_trading_day_ratio", "zeroTradingRatio"], ["amihud_illiquidity_per_tzs_million", "amihud"]], draft.liquidityDate, draft.liquiditySource, "liquidity_observed_at", "liquidity_source_reference", "liquidity / risk"),
  };
}
