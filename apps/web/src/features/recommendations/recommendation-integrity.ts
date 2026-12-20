import { draftIssuerCode, type Draft } from "./recommendation-draft";

export type EvidenceCategory = "valuation" | "price" | "quality" | "dividends" | "trend" | "liquidity";
export type SubjectStatus = "match" | "mismatch" | "unlabelled" | "entered";
export type SyntheticMix = "none" | "all" | "mixed";

export interface IntegrityIssue {
  severity: "blocking" | "warning";
  code:
    | "valuation_issuer_mismatch"
    | "subject_mismatch"
    | "unconfirmed_subject"
    | "currency_mismatch"
    | "price_currency_missing"
    | "observed_after_as_of"
    | "synthetic_mixed"
    | "stale_evidence"
    | "evidence_for_other_issuer"
    | "sample_data";
  message: string;
  category?: EvidenceCategory;
}

export interface LineageRow {
  category: EvidenceCategory;
  label: string;
  present: boolean;
  subject: string;
  status: SubjectStatus;
  observedAt: string;
  source: string;
  synthetic: boolean;
}

export interface IntegrityAssessment {
  lineage: LineageRow[];
  issues: IntegrityIssue[];
  blocking: IntegrityIssue[];
  warnings: IntegrityIssue[];
  synthetic: SyntheticMix;
  needsConfirmation: boolean;
  canScore: boolean;
}

/** Evidence older than this, measured back from the as-of time, is flagged (not blocked). */
export const STALE_AFTER_DAYS: Record<EvidenceCategory, number> = {
  valuation: 180,
  price: 30,
  trend: 30,
  liquidity: 30,
  quality: 450,
  dividends: 450,
};

/** Markers the calculators put on illustrative inputs; they must never reach a recommendation. */
const SAMPLE_MARKER = /illustrative sample inputs|fictional (training )?values/i;
const SAMPLE_ISSUER = /^SAMPLE(_CO)?$/i;
const SYNTHETIC_SOURCE = /TEI[ _-]SYNTHETIC[ _-]DEMO/i;
const DAY_MS = 86_400_000;

const LABELS: Record<EvidenceCategory, string> = {
  valuation: "Valuation",
  price: "Current price",
  quality: "Financial quality",
  dividends: "Dividends",
  trend: "Market trend (90-day)",
  liquidity: "Liquidity / risk",
};

function classify(subject: string, issuerCode: string, securityCode: string): SubjectStatus {
  if (!subject) return "unlabelled";
  const code = subject.toUpperCase();
  return code === issuerCode || (securityCode !== "" && code === securityCode) ? "match" : "mismatch";
}

/** Provenance is judged from the source reference, never from an instrument's name. */
function isSynthetic(source: string): boolean {
  return SYNTHETIC_SOURCE.test(source);
}

/**
 * Decides whether the evidence in a draft may be combined into one recommendation
 * for `issuerCode`. The API cannot make this decision: it receives a single issuer
 * code and free-text source references, so subject, currency, timing and
 * synthetic-versus-real consistency are enforced here, before anything is sent.
 */
export function assessRecommendationIntegrity(draft: Draft, issuerCode: string): IntegrityAssessment {
  const issuer = issuerCode.toUpperCase();
  const valuationIssuer = draft.valuationIssuerCode.toUpperCase();
  // The valuation's security code only extends the match when the valuation is
  // itself for the selected issuer; otherwise it would let another company in.
  const security = valuationIssuer === issuer ? draft.valuationSecurityCode.toUpperCase() : "";
  const asOfMs = draft.asOf ? new Date(draft.asOf).getTime() : Number.NaN;
  const usesFairValue = Boolean(draft.fairValue);

  const valuationPresent = usesFairValue || Boolean(draft.valuationUpside);
  const rows: Array<Omit<LineageRow, "label" | "status" | "synthetic"> & { rawSubject: string; manual?: boolean }> = [
    { category: "valuation", present: valuationPresent, rawSubject: usesFairValue ? draft.valuationIssuerCode : "", subject: usesFairValue ? draft.valuationIssuerCode : "", observedAt: draft.valuationDate, source: draft.valuationSource, manual: !usesFairValue },
    { category: "price", present: usesFairValue && Boolean(draft.currentSharePrice), rawSubject: draft.priceInstrumentCode, subject: draft.priceInstrumentCode, observedAt: draft.priceObservedAt, source: draft.priceSourceReference },
    { category: "quality", present: Boolean(draft.roe || draft.debtToEquity), rawSubject: draft.qualityIssuerCode, subject: draft.qualityIssuerCode, observedAt: draft.qualityDate, source: draft.qualitySource, manual: !draft.qualityIssuerCode },
    { category: "dividends", present: draft.dividendYield !== "", rawSubject: draft.dividendsIssuerCode, subject: draft.dividendsIssuerCode, observedAt: draft.dividendsDate, source: draft.dividendsSource, manual: !draft.dividendsIssuerCode },
    { category: "trend", present: Boolean(draft.trend), rawSubject: draft.trendInstrumentCode, subject: draft.trendInstrumentCode, observedAt: draft.trendDate, source: draft.trendSource },
    { category: "liquidity", present: Boolean(draft.zeroTradingRatio || draft.amihud), rawSubject: draft.liquidityInstrumentCode, subject: draft.liquidityInstrumentCode, observedAt: draft.liquidityDate, source: draft.liquiditySource },
  ];

  const lineage: LineageRow[] = rows.map(row => {
    let status: SubjectStatus;
    if (row.manual && !row.rawSubject) {
      // Typed by the user for the selected issuer; kept honest by clearing on issuer change.
      status = "entered";
    } else if (row.category === "valuation") {
      // A valuation is about an issuer; its security code is irrelevant to that check.
      status = valuationIssuer === issuer ? "match" : "mismatch";
    } else {
      status = classify(row.rawSubject, issuer, security);
    }
    return {
      category: row.category,
      label: LABELS[row.category],
      present: row.present,
      subject: row.subject,
      status,
      observedAt: row.observedAt,
      source: row.source,
      synthetic: row.present && (isSynthetic(row.source) ||
        (row.category === "valuation" && draft.valuationMethod === "SIMULATED")),
    };
  });

  const issues: IntegrityIssue[] = [];
  const present = lineage.filter(row => row.present);

  // 1. Valuation must be about the selected issuer.
  const valuation = lineage[0];
  if (valuation.present && usesFairValue && valuation.status === "mismatch") {
    issues.push({
      severity: "blocking", code: "valuation_issuer_mismatch", category: "valuation",
      message: `Valuation was calculated for ${draft.valuationIssuerCode}, but ${issuer} is selected. Select ${draft.valuationIssuerCode} or recalculate for ${issuer}.`,
    });
  }

  // 2. Market evidence must be about the same security.
  for (const row of lineage) {
    if (!row.present || !["price", "trend", "liquidity"].includes(row.category)) continue;
    if (row.status === "mismatch") {
      issues.push({
        severity: "blocking", code: "subject_mismatch", category: row.category,
        message: `${row.label} was measured for ${row.subject}, not ${issuer}${security && security !== issuer ? ` (security ${security})` : ""}. Remove it or load ${issuer}'s data instead.`,
      });
    }
  }
  const unlabelled = lineage.filter(row => row.present && ["price", "trend", "liquidity"].includes(row.category) && row.status === "unlabelled");
  const needsConfirmation = unlabelled.length > 0;
  if (needsConfirmation) {
    const names = unlabelled.map(row => row.label.toLowerCase()).join(", ");
    issues.push({
      severity: draft.confirmUnlabelled === "yes" ? "warning" : "blocking",
      code: "unconfirmed_subject",
      message: draft.confirmUnlabelled === "yes"
        ? `Confirmed by you: ${names} carry no recorded instrument and were accepted as belonging to ${issuer}.`
        : `${names[0].toUpperCase()}${names.slice(1)} carry no recorded instrument. Confirm they belong to ${issuer} before scoring.`,
    });
  }

  // 3. One currency for valuation and price.
  if (usesFairValue && draft.currentSharePrice) {
    if (!draft.priceCurrencyCode) {
      issues.push({ severity: "warning", code: "price_currency_missing", category: "price", message: "The price's currency was not recorded; it is assumed to match the valuation currency." });
    } else if (draft.currencyCode && draft.priceCurrencyCode !== draft.currencyCode) {
      issues.push({
        severity: "blocking", code: "currency_mismatch", category: "price",
        message: `Valuation is in ${draft.currencyCode} but the price is in ${draft.priceCurrencyCode}. Convert one of them or load matching data.`,
      });
    }
  }

  // 4. Nothing may be observed after the as-of time; old evidence is flagged.
  for (const row of present) {
    const observed = row.observedAt ? new Date(row.observedAt).getTime() : Number.NaN;
    if (!Number.isFinite(observed) || !Number.isFinite(asOfMs)) continue;
    if (observed > asOfMs) {
      issues.push({ severity: "blocking", code: "observed_after_as_of", category: row.category, message: `${row.label} is dated after the recommendation as-of time. Move the as-of time later or use earlier evidence.` });
    } else if ((asOfMs - observed) / DAY_MS > STALE_AFTER_DAYS[row.category]) {
      const days = Math.floor((asOfMs - observed) / DAY_MS);
      issues.push({ severity: "warning", code: "stale_evidence", category: row.category, message: `${row.label} is ${days} days older than the as-of time (flagged after ${STALE_AFTER_DAYS[row.category]}).` });
    }
  }

  // 5. Synthetic data is allowed on its own (a simulation) but never mixed with real evidence.
  const syntheticCount = present.filter(row => lineage.find(item => item.category === row.category)?.synthetic).length;
  const synthetic: SyntheticMix = syntheticCount === 0 ? "none" : syntheticCount === present.length ? "all" : "mixed";
  if (synthetic === "mixed") {
    const real = present.filter(row => !row.synthetic).map(row => row.label.toLowerCase()).join(", ");
    const fake = present.filter(row => row.synthetic).map(row => row.label.toLowerCase()).join(", ");
    issues.push({
      severity: "blocking", code: "synthetic_mixed",
      message: `Synthetic simulation data (${fake}) cannot be combined with real evidence (${real}). Use all-synthetic inputs for a simulation, or all-real inputs for a research view.`,
    });
  }

  // 6. Sample (fictional) values are for learning the tools, never for a recommendation.
  for (const row of present) {
    if (SAMPLE_MARKER.test(row.source) || SAMPLE_ISSUER.test(row.subject)) {
      issues.push({
        severity: "blocking", code: "sample_data", category: row.category,
        message: `${row.label} is built from illustrative sample values, not real data. Replace it with a sourced calculation.`,
      });
    }
  }

  // 7. Evidence prepared for a different issuer.
  const boundTo = draftIssuerCode(draft);
  if (boundTo && boundTo.toUpperCase() !== issuer && !issues.some(item => item.code === "valuation_issuer_mismatch")) {
    issues.push({ severity: "blocking", code: "evidence_for_other_issuer", message: `The inputs on this form were prepared for ${boundTo}, not ${issuer}.` });
  }

  const blocking = issues.filter(item => item.severity === "blocking");
  return {
    lineage,
    issues,
    blocking,
    warnings: issues.filter(item => item.severity === "warning"),
    synthetic,
    needsConfirmation,
    canScore: blocking.length === 0,
  };
}
