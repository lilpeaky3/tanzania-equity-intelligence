import type { EquityLiquidityResult, ReproducibleDcfEnvelope, ReproducibleDdmEnvelope } from "@/lib/calculation-api";
import type { MarketBar } from "@/features/market-intelligence/market-intelligence-api";

const STORAGE_KEY = "tei-recommendation-handoff-v1";

type DcfHandoffResult = {
  value_per_share: string;
};

/**
 * Evidence passed between workspaces and the Recommendation Center.
 *
 * Every block records the subject (issuer or instrument code) it was measured
 * for, and valuation and price carry their own currency. The Recommendation
 * Center uses these to refuse to combine evidence about different companies or
 * in different currencies.
 */
export interface RecommendationHandoff {
  fairValue?: string;
  valuationCurrencyCode?: string;
  valuationMethod?: "DCF" | "DDM" | "MODEL";
  valuationIssuerCode?: string;
  valuationSecurityCode?: string;
  valuationSource?: string;
  valuationObservedAt?: string;
  currentSharePrice?: string;
  priceCurrencyCode?: string;
  priceInstrumentCode?: string;
  priceObservedAt?: string;
  priceSourceReference?: string;
  priceTrendPct?: string;
  trendInstrumentCode?: string;
  trendObservedAt?: string;
  trendSource?: string;
  liquidityZeroTradingRatio?: string;
  liquidityAmihud?: string;
  liquidityInstrumentCode?: string;
  liquidityObservedAt?: string;
  liquiditySource?: string;
  qualityRoePct?: string;
  qualityDebtToEquity?: string;
  qualityIssuerCode?: string;
  qualityObservedAt?: string;
  qualitySource?: string;
  dividendYieldPct?: string;
  dividendsIssuerCode?: string;
  dividendsObservedAt?: string;
  dividendsSource?: string;
}

/** When a session's closing figures are known: 16:30 in Dar es Salaam, after trading ends. */
export const sessionEnd = (tradeDate: string) => `${tradeDate}T13:30:00.000Z`;

/** Appended to the source of any evidence calculated from a worked example. */
export const EXAMPLE_NOTE = "Worked example, not any company’s figures";

const CODE_PATTERN = /^[A-Z0-9._-]{1,32}$/;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

function codeOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && CODE_PATTERN.test(value) ? value : undefined;
}

function isFiniteNumber(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value));
}

export function dcfRecommendationHandoff(
  result: ReproducibleDcfEnvelope<DcfHandoffResult>,
  issuerCode: string,
  securityCode?: string,
): RecommendationHandoff {
  return {
    fairValue: result.result.value_per_share,
    valuationCurrencyCode: result.provenance.currency_code,
    valuationMethod: "DCF",
    valuationIssuerCode: issuerCode,
    ...(securityCode ? { valuationSecurityCode: securityCode } : {}),
    valuationObservedAt: result.calculated_at,
    valuationSource: [
      `TEI FCFF DCF ${result.methodology_version}`,
      `valuation date ${result.provenance.valuation_date}`,
      `input SHA-256 ${result.provenance.input_sha256}`,
      `result SHA-256 ${result.provenance.result_sha256}`,
      ...result.source_references,
    ].join("; "),
  };
}

export function ddmRecommendationHandoff(
  result: ReproducibleDdmEnvelope<DcfHandoffResult>,
  issuerCode: string,
  securityCode?: string,
): RecommendationHandoff {
  return {
    fairValue: result.result.value_per_share,
    valuationCurrencyCode: result.provenance.currency_code,
    valuationMethod: "DDM",
    valuationIssuerCode: issuerCode,
    ...(securityCode ? { valuationSecurityCode: securityCode } : {}),
    valuationObservedAt: result.calculated_at,
    valuationSource: [
      `TEI ${result.calculation === "ddm_multistage" ? "Multistage" : "Gordon Growth"} DDM ${result.methodology_version}`,
      `valuation date ${result.provenance.valuation_date}`,
      `input SHA-256 ${result.provenance.input_sha256}`,
      `result SHA-256 ${result.provenance.result_sha256}`,
      ...result.source_references,
    ].join("; "),
  };
}

export function marketTrendRecommendationHandoff(
  instrument: string,
  bars: MarketBar[],
): RecommendationHandoff | null {
  const observations = bars
    .map(bar => ({
      ...bar,
      close: Number(bar.close_price),
      date: Date.parse(`${bar.trade_date}T00:00:00Z`),
    }))
    .filter(bar => Number.isFinite(bar.close) && bar.close > 0 && Number.isFinite(bar.date))
    .sort((a, b) => a.date - b.date);
  if (observations.length < 2) return null;

  const latest = observations[observations.length - 1];
  const cutoff = new Date(latest.date);
  cutoff.setUTCDate(cutoff.getUTCDate() - 90);
  const baseline = [...observations].reverse().find(bar => bar.date <= cutoff.getTime());
  if (!baseline || baseline.close <= 0) return null;
  const sourceCodes = [...new Set(observations.map(bar => bar.source_code).filter(Boolean))];
  const currencyCode = latest.currency_code;
  if (!currencyCode || !/^[A-Z]{3}$/.test(currencyCode)) return null;
  const observedAt = latest.captured_at && Number.isFinite(Date.parse(latest.captured_at))
    ? new Date(latest.captured_at).toISOString()
    : sessionEnd(latest.trade_date);
  return {
    priceTrendPct: (((latest.close / baseline.close) - 1) * 100).toFixed(6),
    trendInstrumentCode: instrument.toUpperCase(),
    trendObservedAt: observedAt,
    trendSource: `TEI rights-filtered daily bars; ${instrument.toUpperCase()}; ${baseline.trade_date} to ${latest.trade_date}; sources ${sourceCodes.join(", ") || "not identified"}`,
    currentSharePrice: String(latest.close),
    priceInstrumentCode: instrument.toUpperCase(),
    priceObservedAt: observedAt,
    priceSourceReference: `TEI rights-filtered close; ${instrument.toUpperCase()}; ${latest.trade_date}; ${latest.source_code ?? "source not identified"}; ${latest.source_record_reference ?? "record reference unavailable"}`,
    priceCurrencyCode: currencyCode,
  };
}

export function liquidityRecommendationHandoff(
  result: EquityLiquidityResult,
  observations: Array<{ session_date: string }>,
  calculatedAt: string,
  instrumentCode?: string,
  usesExample = false,
  sourceNote?: string,
): RecommendationHandoff | null {
  if (result.average_amihud_illiquidity_per_tzs_million === null || !observations.length) {
    return null;
  }
  const sessionDates = observations.map(item => item.session_date).sort();
  return {
    liquidityZeroTradingRatio: result.zero_trading_day_ratio,
    liquidityAmihud: result.average_amihud_illiquidity_per_tzs_million,
    ...(codeOrUndefined(instrumentCode?.trim().toUpperCase()) ? { liquidityInstrumentCode: instrumentCode!.trim().toUpperCase() } : {}),
    liquidityObservedAt: calculatedAt,
    liquiditySource: [
      `TEI equity-liquidity ${result.method_version}`,
      `${result.observation_count} observed sessions`,
      `session dates ${sessionDates[0]} to ${sessionDates[sessionDates.length - 1]}`,
      ...(sourceNote ? [sourceNote] : []),
      ...(usesExample ? [EXAMPLE_NOTE] : []),
    ].join("; "),
  };
}

export function saveRecommendationHandoff(handoff: RecommendationHandoff): void {
  const serialized = window.sessionStorage.getItem(STORAGE_KEY);
  let existing: Record<string, unknown> = {};
  if (serialized) {
    try {
      const parsed: unknown = JSON.parse(serialized);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        existing = parsed as Record<string, unknown>;
      }
    } catch {
      existing = {};
    }
  }
  window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...existing, ...handoff }));
}

function validTimestamp(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

export function consumeRecommendationHandoff(): RecommendationHandoff {
  const serialized = window.sessionStorage.getItem(STORAGE_KEY);
  window.sessionStorage.removeItem(STORAGE_KEY);
  if (!serialized) return {};
  try {
    const value: unknown = JSON.parse(serialized);
    if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
    const candidate = value as Record<string, unknown>;
    const prefill: RecommendationHandoff = {};

    if (
      isFiniteNumber(candidate.fairValue) &&
      Number(candidate.fairValue) > 0 &&
      typeof candidate.valuationCurrencyCode === "string" &&
      CURRENCY_PATTERN.test(candidate.valuationCurrencyCode) &&
      (candidate.valuationMethod === "DCF" || candidate.valuationMethod === "DDM" || candidate.valuationMethod === "MODEL") &&
      codeOrUndefined(candidate.valuationIssuerCode) &&
      (candidate.valuationSecurityCode === undefined || codeOrUndefined(candidate.valuationSecurityCode)) &&
      nonEmpty(candidate.valuationSource)
    ) {
      prefill.fairValue = candidate.fairValue;
      prefill.valuationCurrencyCode = candidate.valuationCurrencyCode;
      prefill.valuationMethod = candidate.valuationMethod;
      prefill.valuationIssuerCode = candidate.valuationIssuerCode as string;
      if (typeof candidate.valuationSecurityCode === "string") prefill.valuationSecurityCode = candidate.valuationSecurityCode;
      prefill.valuationSource = candidate.valuationSource;
      if (validTimestamp(candidate.valuationObservedAt)) prefill.valuationObservedAt = candidate.valuationObservedAt;
    }

    if (
      isFiniteNumber(candidate.liquidityZeroTradingRatio) &&
      Number(candidate.liquidityZeroTradingRatio) >= 0 &&
      Number(candidate.liquidityZeroTradingRatio) <= 1 &&
      isFiniteNumber(candidate.liquidityAmihud) &&
      Number(candidate.liquidityAmihud) >= 0 &&
      validTimestamp(candidate.liquidityObservedAt) &&
      nonEmpty(candidate.liquiditySource)
    ) {
      prefill.liquidityZeroTradingRatio = candidate.liquidityZeroTradingRatio;
      prefill.liquidityAmihud = candidate.liquidityAmihud;
      prefill.liquidityObservedAt = candidate.liquidityObservedAt;
      prefill.liquiditySource = candidate.liquiditySource;
      const subject = codeOrUndefined(candidate.liquidityInstrumentCode);
      if (subject) prefill.liquidityInstrumentCode = subject;
    }

    if (
      isFiniteNumber(candidate.priceTrendPct) &&
      validTimestamp(candidate.trendObservedAt) &&
      nonEmpty(candidate.trendSource)
    ) {
      prefill.priceTrendPct = candidate.priceTrendPct;
      prefill.trendObservedAt = candidate.trendObservedAt;
      prefill.trendSource = candidate.trendSource;
      const subject = codeOrUndefined(candidate.trendInstrumentCode);
      if (subject) prefill.trendInstrumentCode = subject;
    }

    if (
      isFiniteNumber(candidate.currentSharePrice) &&
      Number(candidate.currentSharePrice) > 0 &&
      validTimestamp(candidate.priceObservedAt) &&
      nonEmpty(candidate.priceSourceReference)
    ) {
      prefill.currentSharePrice = candidate.currentSharePrice;
      prefill.priceObservedAt = candidate.priceObservedAt;
      prefill.priceSourceReference = candidate.priceSourceReference;
      if (typeof candidate.priceCurrencyCode === "string" && CURRENCY_PATTERN.test(candidate.priceCurrencyCode)) {
        prefill.priceCurrencyCode = candidate.priceCurrencyCode;
      }
      const subject = codeOrUndefined(candidate.priceInstrumentCode);
      if (subject) prefill.priceInstrumentCode = subject;
    }

    if (
      isFiniteNumber(candidate.qualityRoePct) &&
      isFiniteNumber(candidate.qualityDebtToEquity) &&
      Number(candidate.qualityDebtToEquity) >= 0 &&
      validTimestamp(candidate.qualityObservedAt) &&
      nonEmpty(candidate.qualitySource)
    ) {
      prefill.qualityRoePct = candidate.qualityRoePct;
      prefill.qualityDebtToEquity = candidate.qualityDebtToEquity;
      prefill.qualityObservedAt = candidate.qualityObservedAt;
      prefill.qualitySource = candidate.qualitySource;
      const subject = codeOrUndefined(candidate.qualityIssuerCode);
      if (subject) prefill.qualityIssuerCode = subject;
    }

    if (
      isFiniteNumber(candidate.dividendYieldPct) &&
      Number(candidate.dividendYieldPct) >= 0 &&
      validTimestamp(candidate.dividendsObservedAt) &&
      nonEmpty(candidate.dividendsSource)
    ) {
      prefill.dividendYieldPct = candidate.dividendYieldPct;
      prefill.dividendsObservedAt = candidate.dividendsObservedAt;
      prefill.dividendsSource = candidate.dividendsSource;
      const subject = codeOrUndefined(candidate.dividendsIssuerCode);
      if (subject) prefill.dividendsIssuerCode = subject;
    }
    return prefill;
  } catch {
    return {};
  }
}
