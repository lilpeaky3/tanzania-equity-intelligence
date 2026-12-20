"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  postBuyHoldSellRecommendation,
  type BuyHoldSellRecommendationRequest,
  type BuyHoldSellRecommendationResult,
} from "@/lib/calculation-api";
import {
  issuerReportApi,
  type IssuerReportRecord,
} from "@/features/issuer-reports/issuer-report-api";
import { consumeRecommendationHandoff } from "./recommendation-handoff";
import { SANDBOX_SOURCE_CODE } from "@/features/market-data-sandbox/synthetic-market-constants";
import { seriesFor } from "@/features/market-data-sandbox/synthetic-market-data";

type User = { id: string; email: string | null };
type Draft = {
  asOf: string;
  valuationMethod: "DCF" | "DDM" | "";
  valuationIssuerCode: string;
  valuationSecurityCode: string;
  valuationUpside: string;
  valuationDate: string;
  valuationSource: string;
  fairValue: string;
  currencyCode: string;
  currentSharePrice: string;
  priceObservedAt: string;
  priceSourceReference: string;
  roe: string;
  debtToEquity: string;
  qualityDate: string;
  qualitySource: string;
  dividendYield: string;
  dividendsDate: string;
  dividendsSource: string;
  trend: string;
  trendDate: string;
  trendSource: string;
  zeroTradingRatio: string;
  amihud: string;
  liquidityDate: string;
  liquiditySource: string;
};
type SavedRecommendation = {
  report: IssuerReportRecord;
  result: BuyHoldSellRecommendationResult;
};

const emptyDraft: Draft = {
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
  priceObservedAt: "",
  priceSourceReference: "",
  roe: "",
  debtToEquity: "",
  qualityDate: "",
  qualitySource: "",
  dividendYield: "",
  dividendsDate: "",
  dividendsSource: "",
  trend: "",
  trendDate: "",
  trendSource: "",
  zeroTradingRatio: "",
  amihud: "",
  liquidityDate: "",
  liquiditySource: "",
};

const DRAFT_STORAGE_KEY = "tei-recommendation-draft-v1";

function timestamp(value: string, label: string) {
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw new Error(`${label} must be a valid date and time.`);
  return parsed.toISOString();
}

function localDateTime(value: string) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T12:00:00`)
    : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function currentLocalDateTime() {
  const now = new Date();
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

function storedDraft(): Partial<Draft> {
  const parsed: unknown = JSON.parse(window.sessionStorage.getItem(DRAFT_STORAGE_KEY) ?? "null");
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
  const restored: Partial<Draft> = {};
  for (const key of Object.keys(emptyDraft) as Array<keyof Draft>) {
    const value = (parsed as Record<string, unknown>)[key];
    if (key === "valuationMethod") {
      if (value === "DCF" || value === "DDM") restored.valuationMethod = value;
    } else if (typeof value === "string") {
      restored[key] = value;
    }
  }
  return restored;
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

function toRequest(report: IssuerReportRecord, draft: Draft): BuyHoldSellRecommendationRequest {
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
    company_name: report.issuer_code,
    as_of: timestamp(draft.asOf, "As-of timestamp"),
    ...valuationInputs,
    ...sourceFields(draft, [["return_on_equity_pct", "roe"], ["debt_to_equity", "debtToEquity"]], draft.qualityDate, draft.qualitySource, "financial_quality_observed_at", "financial_quality_source_reference", "financial quality"),
    ...sourceFields(draft, [["dividend_yield_pct", "dividendYield"]], draft.dividendsDate, draft.dividendsSource, "dividends_observed_at", "dividends_source_reference", "dividends"),
    ...sourceFields(draft, [["price_trend_pct", "trend"]], draft.trendDate, draft.trendSource, "market_trend_observed_at", "market_trend_source_reference", "market trend"),
    ...sourceFields(draft, [["zero_trading_day_ratio", "zeroTradingRatio"], ["amihud_illiquidity_per_tzs_million", "amihud"]], draft.liquidityDate, draft.liquiditySource, "liquidity_observed_at", "liquidity_source_reference", "liquidity / risk"),
  };
}

function readableName(value: string) {
  return value.replace(/_/g, " ");
}

function validScore(value: string | null): number | null {
  if (value === null) return null;
  const score = Number(value);
  return Number.isFinite(score) && score >= 0 && score <= 100 ? score : null;
}

function utc(value: string) {
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? `${parsed.toISOString().replace("T", " ").replace(".000Z", " UTC")}` : value;
}

function syntheticRecommendationDraft(instrumentCode: string): Partial<Draft> {
  const observations = seriesFor(instrumentCode);
  const latest = observations.at(-1);
  if (!latest) throw new Error("No synthetic observations are available for " + instrumentCode + ".");
  const targetDate = Date.parse(latest.tradeDate + "T00:00:00Z") - 90 * 86_400_000;
  const baseline = observations.find(row => Date.parse(row.tradeDate + "T00:00:00Z") >= targetDate) ?? observations[0];
  const trendPct = (latest.close / baseline.close - 1) * 100;
  const amihudValues = observations.slice(1).map((row, index) => {
    const prior = observations[index];
    return row.turnover > 0 ? Math.abs(row.close / prior.close - 1) / (row.turnover / 1_000_000) : 0;
  });
  const amihud = amihudValues.reduce((sum, value) => sum + value, 0) / Math.max(1, amihudValues.length);
  const n = Number(instrumentCode.replace(/^SYNTH/, "")) || 1;
  const asOf = currentLocalDateTime();
  const reference = SANDBOX_SOURCE_CODE + "; generated assumptions for " + instrumentCode + "; not DSE or issuer-reported data";
  return {
    asOf, valuationUpside: (5 + ((n * 17) % 300) / 10).toFixed(1), valuationDate: asOf,
    valuationSource: "Synthetic valuation scenario; " + reference,
    roe: (9 + ((n * 7) % 100) / 10).toFixed(1), debtToEquity: (0.45 + ((n * 13) % 80) / 100).toFixed(2),
    qualityDate: asOf, qualitySource: "Synthetic financial-quality assumptions; " + reference,
    dividendYield: (1.5 + ((n * 11) % 50) / 10).toFixed(1), dividendsDate: asOf,
    dividendsSource: "Synthetic dividend-yield assumption; " + reference,
    trend: trendPct.toFixed(4), trendDate: asOf,
    trendSource: "Generated 90-calendar-day close-to-close return; " + instrumentCode + "; " + baseline.tradeDate + " to " + latest.tradeDate + "; " + reference,
    zeroTradingRatio: "0", amihud: amihud.toFixed(8), liquidityDate: asOf,
    liquiditySource: "Calculated from generated daily returns and turnover; " + reference,
  };
}

function syntheticDemoReport(instrumentCode: string): IssuerReportRecord {
  const observations = seriesFor(instrumentCode);
  const first = observations[0]; const latest = observations.at(-1);
  if (!first || !latest) throw new Error("No synthetic observations are available for " + instrumentCode + ".");
  return { id: "synthetic-demo-" + instrumentCode, issuer_code: instrumentCode,
    title: "Synthetic demonstration instrument — not a DSE-listed issuer", period_type: "annual",
    period_start: first.tradeDate, period_end: latest.tradeDate, consolidation_scope: "unknown",
    reporting_currency: "TZS", registered_by: "TEI synthetic demonstration", registered_at: new Date().toISOString() };
}
export function RecommendationCenter() {
  const [user, setUser] = useState<User | null>(null);
  const [syntheticDemo, setSyntheticDemo] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [reports, setReports] = useState<IssuerReportRecord[]>([]);
  const [selectedReportId, setSelectedReportId] = useState("");
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [recommendations, setRecommendations] = useState<SavedRecommendation[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      let handoffIssuerCode = "";
      const demoInstrument = new URLSearchParams(window.location.search).get("demo") === "synthetic" ? "SYNTH01" : "";
      if (demoInstrument) setSyntheticDemo(true);
      try {
        const sessionResponse = await fetch("/api/research-auth/session", { cache: "no-store" });
        if (!sessionResponse.ok) return;
        const session = await sessionResponse.json() as { user?: User | null };
        if (!session.user) return;
        if (!active) return;
        setUser(session.user);
        try {
          const restored = storedDraft();
          const handoff = consumeRecommendationHandoff();
          handoffIssuerCode = handoff.valuationIssuerCode ?? "";
          const restoredDraft: Draft = {
            ...emptyDraft,
            ...restored,
            asOf: restored.asOf || currentLocalDateTime(),
            ...(handoff.fairValue ? {
                valuationMethod: handoff.valuationMethod ?? "",
                valuationIssuerCode: handoff.valuationIssuerCode ?? "",
                valuationSecurityCode: handoff.valuationSecurityCode ?? "",
                fairValue: handoff.fairValue,
                currencyCode: handoff.currencyCode ?? "",
                valuationSource: handoff.valuationSource ?? "",
                valuationDate: localDateTime(handoff.valuationObservedAt ?? ""),
              } : {}),
            ...(handoff.currentSharePrice ? {
              currentSharePrice: handoff.currentSharePrice,
              currencyCode: handoff.currencyCode ?? "",
              priceObservedAt: localDateTime(handoff.priceObservedAt ?? ""),
              priceSourceReference: handoff.priceSourceReference ?? "",
            } : {}),
            ...(handoff.priceTrendPct ? {
              trend: handoff.priceTrendPct,
              trendDate: localDateTime(handoff.trendObservedAt ?? ""),
              trendSource: handoff.trendSource ?? "",
            } : {}),
            ...(handoff.liquidityZeroTradingRatio ? {
                zeroTradingRatio: handoff.liquidityZeroTradingRatio,
                amihud: handoff.liquidityAmihud ?? "",
                liquidityDate: localDateTime(handoff.liquidityObservedAt ?? ""),
                liquiditySource: handoff.liquiditySource ?? "",
              } : {}),
            ...(demoInstrument ? syntheticRecommendationDraft(demoInstrument) : {}),
          };
          setDraft(restoredDraft);
          window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(restoredDraft));
        } catch {
          if (active) setError("Could not restore recommendation data from this browser session.");
        }
        const availableReports = await issuerReportApi.listReports();
        const latestByIssuer = new Map<string, IssuerReportRecord>();
        for (const report of availableReports) {
          const current = latestByIssuer.get(report.issuer_code);
          if (!current || report.period_end > current.period_end) {
            latestByIssuer.set(report.issuer_code, report);
          }
        }
        if (active) {
          const choices = [...latestByIssuer.values()].sort((a, b) => a.issuer_code.localeCompare(b.issuer_code));
          if (demoInstrument) choices.unshift(syntheticDemoReport(demoInstrument));
          setReports(choices);
          setSelectedReportId(
            demoInstrument ? "synthetic-demo-" + demoInstrument :
              choices.find(report => report.issuer_code === handoffIssuerCode)?.id ?? choices[0]?.id ?? "",
          );
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load authorized issuer reports.");
      } finally {
        if (active) setAuthLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  const selectedReport = useMemo(
    () => reports.find(report => report.id === selectedReportId),
    [reports, selectedReportId],
  );

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    const next = { ...draft, [key]: value };
    setDraft(next);
    try {
      window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      setError("Could not preserve recommendation inputs in this browser session.");
    }
  }

  const readiness = useMemo(() => {
    const valuationComplete = Boolean(
      (draft.fairValue && draft.currentSharePrice && draft.valuationDate && draft.valuationSource &&
        draft.priceObservedAt && draft.priceSourceReference) ||
      (!draft.fairValue && draft.valuationUpside && draft.valuationDate && draft.valuationSource),
    );
    const qualityComplete = Boolean(
      draft.roe && draft.debtToEquity && draft.qualityDate && draft.qualitySource.trim(),
    );
    const dividendComplete = Boolean(
      draft.dividendYield !== "" && draft.dividendsDate && draft.dividendsSource.trim(),
    );
    const trendComplete = Boolean(draft.trend && draft.trendDate && draft.trendSource.trim());
    const liquidityComplete = Boolean(
      draft.zeroTradingRatio && draft.amihud && draft.liquidityDate && draft.liquiditySource.trim(),
    );
    const coverage = (valuationComplete ? 35 : 0) +
      (qualityComplete ? 25 : 0) +
      (dividendComplete ? 15 : 0) +
      (trendComplete ? 10 : 0) +
      (liquidityComplete ? 15 : 0);
    const missing = [
      ...(draft.fairValue && selectedReport && draft.valuationIssuerCode !== selectedReport.issuer_code
        ? ["Valuation: DCF/DDM issuer does not match the selected issuer report."]
        : []),
      ...(!valuationComplete ? ["Valuation: sourced DCF/DDM fair value and market price, or sourced upside."] : []),
      ...(!qualityComplete ? ["Financial quality: ROE and debt-to-equity with timestamp and source."] : []),
      ...(!dividendComplete ? ["Dividends: sourced yield (enter 0 only when verified)."] : []),
      ...(!trendComplete ? ["Market trend: sourced 90-day price return."] : []),
      ...(!liquidityComplete ? ["Liquidity/risk: zero-trading ratio and Amihud result."] : []),
      ...(!draft.asOf ? ["Choose the recommendation as-of timestamp."] : []),
      ...(!selectedReport ? ["Select an authorized issuer report."] : []),
    ];
    return {
      coverage,
      missing,
      canScore: valuationComplete && qualityComplete && coverage >= 70 &&
        (!draft.fairValue || draft.valuationIssuerCode === selectedReport?.issuer_code) &&
        Boolean(draft.asOf && selectedReport),
    };
  }, [draft, selectedReport]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedReport) return;
    setBusy(true);
    setError("");
    try {
      const { result } = await postBuyHoldSellRecommendation(toRequest(selectedReport, draft));
      setRecommendations(current => [
        { report: selectedReport, result },
        ...current.filter(item => item.report.issuer_code !== selectedReport.issuer_code),
      ]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not calculate this recommendation.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="recommendation-center">
      <header className="recommendation-heading">
        <div>
          <div className="recommendation-kicker">TEI · RULE-BASED EQUITY VIEW</div>
          <h1>Recommendation Center</h1>
          <p>Translate dated outputs from TEI research calculations into an explainable BUY, HOLD or SELL view.</p>
        </div>
        <span className="recommendation-version">METHODOLOGY · 1.0.0</span>
      </header>

      <section className="recommendation-integrity">
        <strong>{syntheticDemo ? "SYNTHETIC DEMONSTRATION MODE — generated inputs, not real issuer evidence." : "Evidence first; no market data is inferred."}</strong>
        <span>{syntheticDemo ? "SYNTH01 is scored by the same Recommendation Engine using Sandbox price history and generated financial assumptions. This demonstrates the workflow; it is not a DSE recommendation." : "Use source-backed outputs from TEI valuation, financial quality, dividend, market-trend and equity-liquidity calculations. DCF/DDM and liquidity handoffs can prefill completed outputs in this tab. The engine is stateless: recommendations are not saved or published."}</span>
      </section>

      {error ? <p className="recommendation-error" role="alert">{error}</p> : null}
      {authLoading ? <p className="recommendation-empty" role="status">Checking your TEI sign-in session…</p> : !user ? (
        <section className="recommendation-panel recommendation-signin">
          <div className="recommendation-kicker">SECURE ACCESS</div>
          <h2>Sign in to issuer research</h2>
          <p>Company selection is limited to issuer reports available to your TEI account.</p>
          <Link href={syntheticDemo ? "/login?next=%2Frecommendations%3Fdemo%3Dsynthetic" : "/login?next=%2Frecommendations"}>Continue to TEI sign in</Link>
        </section>
      ) : (
        <>
          <section className="recommendation-method">
            <div className="recommendation-method-title">
              <div><div className="recommendation-kicker">SCORING FRAMEWORK</div><h2>Five weighted evidence categories</h2></div>
              <span>BUY ≥ 75 · HOLD 45–74.99 · SELL &lt; 45</span>
            </div>
            <div className="recommendation-weight-grid">
              {[
                ["Valuation", "35%", "Intrinsic value upside"],
                ["Financial quality", "25%", "ROE and debt / equity"],
                ["Dividends", "15%", "Observed dividend yield"],
                ["Market trend", "10%", "90-day price return"],
                ["Liquidity / risk", "15%", "Zero-trading ratio and Amihud"],
              ].map(([label, weight, detail]) => (
                <article key={label}><span>{weight}</span><strong>{label}</strong><small>{detail}</small></article>
              ))}
            </div>
            <p className="recommendation-method-note">Confidence is the share of total factor weight with complete, dated and sourced inputs—not a probability of investment return. Valuation and financial quality are required, with at least 70% total weight coverage.</p>
          </section>

          {!reports.length ? (
            <section className="recommendation-panel">
              <p className="recommendation-empty">No issuer reports are available to this account. Create or request access to a report in <Link href="/issuer-reports">Company intelligence</Link>.</p>
            </section>
          ) : (
            <form className="recommendation-panel recommendation-form" onSubmit={submit}>
              <div className="recommendation-panel-heading">
                <div><div className="recommendation-kicker">SOURCE-BACKED INPUTS</div><h2>Calculate an issuer recommendation</h2></div>
                <span>Inputs stay in this browser tab</span>
              </div>
              <div className="recommendation-form-grid">
                <label className="recommendation-field recommendation-field-wide">
                  <span>Authorized issuer report</span>
                  <select value={selectedReportId} onChange={event => setSelectedReportId(event.target.value)} required>
                    {reports.map(report => (
                      <option key={report.id} value={report.id}>
                        {report.issuer_code} · {report.title} · period ending {report.period_end}
                      </option>
                    ))}
                  </select>
                  {selectedReport ? <small>Latest available period in this workspace: {selectedReport.period_start} to {selectedReport.period_end} · {selectedReport.reporting_currency}. The period is shown as context, not as the timestamp for every input.</small> : null}
                </label>
                <label className="recommendation-field">
                  <span>Recommendation as-of (local time)</span>
                  <input type="datetime-local" value={draft.asOf} onChange={event => update("asOf", event.target.value)} required />
                </label>
              </div>
              <section
                className={`recommendation-readiness ${readiness.canScore ? "ready" : "warning"}`}
                aria-live={readiness.canScore ? "polite" : "assertive"}
                role={readiness.canScore ? "status" : "alert"}
              >
                <div>
                  <strong>{readiness.canScore ? "Ready to calculate" : "Evidence still needed before a scored view"}</strong>
                  <span>{readiness.coverage}% estimated factor coverage · valuation and financial quality are required · minimum coverage 70%</span>
                </div>
                {readiness.missing.length ? <ul>{readiness.missing.map(item => <li key={item}>{item}</li>)}</ul> : null}
              </section>
              <p className="recommendation-local-time-note">Timestamp inputs use your browser&apos;s local time and are returned in UTC.</p>

              <div className="recommendation-input-sections">
                <section className="recommendation-input-group">
                  <div><span className="recommendation-weight">35%</span><h3>Valuation</h3>                  <p>Use an existing TEI DCF/DDM value and sourced market price, or enter an already calculated upside.</p></div>
                  {draft.fairValue ? (
                    <>
                      <label><span>{draft.valuationMethod || "Valuation"} fair value ({draft.currencyCode})</span><input value={draft.fairValue} readOnly /></label>
                      <label><span>Current share price ({draft.currencyCode})</span><input type="number" min="0" step="any" value={draft.currentSharePrice} onChange={event => update("currentSharePrice", event.target.value)} required /></label>
                      <label><span>{draft.valuationMethod || "Valuation"} output timestamp</span><input type="datetime-local" value={draft.valuationDate} onChange={event => update("valuationDate", event.target.value)} required /></label>
                      <label><span>Market price timestamp</span><input type="datetime-local" value={draft.priceObservedAt} onChange={event => update("priceObservedAt", event.target.value)} required /></label>
                      <label><span>Current price source</span><input value={draft.priceSourceReference} onChange={event => update("priceSourceReference", event.target.value)} placeholder="DSE quote source and observation reference" required /></label>
                      <label className="recommendation-field-wide"><span>{draft.valuationMethod || "Valuation"} provenance · {draft.valuationIssuerCode}{draft.valuationSecurityCode ? ` · ${draft.valuationSecurityCode}` : ""}</span><input value={draft.valuationSource} readOnly /></label>
                    </>
                  ) : (
                    <>
                      <label><span>Upside / downside (%)</span><input type="number" step="any" value={draft.valuationUpside} onChange={event => update("valuationUpside", event.target.value)} placeholder="e.g. 12.5" /></label>
                      <label><span>Valuation output timestamp</span><input type="datetime-local" value={draft.valuationDate} onChange={event => update("valuationDate", event.target.value)} /></label>
                      <label className="recommendation-field-wide"><span>Source reference</span><input value={draft.valuationSource} onChange={event => update("valuationSource", event.target.value)} placeholder="TEI DCF / trading-comparables run or source locator" /></label>
                      {draft.currentSharePrice ? (
                        <>
                          <label><span>Current share price ({draft.currencyCode})</span><input type="number" min="0" step="any" value={draft.currentSharePrice} onChange={event => update("currentSharePrice", event.target.value)} /></label>
                          <label><span>Market price timestamp</span><input type="datetime-local" value={draft.priceObservedAt} onChange={event => update("priceObservedAt", event.target.value)} /></label>
                          <label className="recommendation-field-wide"><span>Current price source</span><input value={draft.priceSourceReference} onChange={event => update("priceSourceReference", event.target.value)} placeholder="Market source and observation reference" /></label>
                        </>
                      ) : null}
                    </>
                  )}
                </section>

                <section className="recommendation-input-group">
                  <div><span className="recommendation-weight">25%</span><h3>Financial quality</h3><p>Use ROE (%) and debt-to-equity from approved financials or TEI analysis.</p></div>
                  <label><span>Return on equity (%)</span><input type="number" step="any" value={draft.roe} onChange={event => update("roe", event.target.value)} placeholder="e.g. 14" /></label>
                  <label><span>Debt-to-equity (ratio)</span><input type="number" min="0" step="any" value={draft.debtToEquity} onChange={event => update("debtToEquity", event.target.value)} placeholder="e.g. 0.8" /></label>
                  <label><span>Financial output timestamp</span><input type="datetime-local" value={draft.qualityDate} onChange={event => update("qualityDate", event.target.value)} /></label>
                  <label className="recommendation-field-wide"><span>Source reference</span><input value={draft.qualitySource} onChange={event => update("qualitySource", event.target.value)} placeholder="Approved observation IDs or TEI financial-statement analysis" /></label>
                </section>

                <section className="recommendation-input-group">
                  <div><span className="recommendation-weight">15%</span><h3>Dividends</h3><p>Use an observed dividend yield; enter 0 only when zero yield is confirmed.</p></div>
                  <label><span>Dividend yield (%)</span><input type="number" min="0" step="any" value={draft.dividendYield} onChange={event => update("dividendYield", event.target.value)} placeholder="e.g. 4.2" /></label>
                  <label><span>Dividend output timestamp</span><input type="datetime-local" value={draft.dividendsDate} onChange={event => update("dividendsDate", event.target.value)} /></label>
                  <label className="recommendation-field-wide"><span>Source reference</span><input value={draft.dividendsSource} onChange={event => update("dividendsSource", event.target.value)} placeholder="Approved corporate action or dividend calculation output" /></label>
                </section>

                <section className="recommendation-input-group">
                  <div><span className="recommendation-weight">10%</span><h3>Market trend</h3><p>Use a price return calculated from observed, dated market bars.</p></div>
                  <label><span>90-day price return (%)</span><input type="number" step="any" value={draft.trend} onChange={event => update("trend", event.target.value)} placeholder="e.g. 8.1" /></label>
                  <label><span>Market output timestamp</span><input type="datetime-local" value={draft.trendDate} onChange={event => update("trendDate", event.target.value)} /></label>
                  <label className="recommendation-field-wide"><span>Source reference</span><input value={draft.trendSource} onChange={event => update("trendSource", event.target.value)} placeholder="Instrument, observed date range and source code" /></label>
                </section>

                <section className="recommendation-input-group">
                  <div><span className="recommendation-weight">15%</span><h3>Liquidity / risk</h3><p>Use the TEI equity-liquidity output; zero-trading ratio is a fraction from 0 to 1.</p></div>
                  <label><span>Zero-trading ratio (0–1)</span><input type="number" min="0" max="1" step="any" value={draft.zeroTradingRatio} onChange={event => update("zeroTradingRatio", event.target.value)} placeholder="e.g. 0.1 for 10%" /></label>
                  <label><span>Amihud / TZS million</span><input type="number" min="0" step="any" value={draft.amihud} onChange={event => update("amihud", event.target.value)} placeholder="e.g. 0.04" /></label>
                  <label><span>Liquidity output timestamp</span><input type="datetime-local" value={draft.liquidityDate} onChange={event => update("liquidityDate", event.target.value)} /></label>
                  <label className="recommendation-field-wide"><span>Source reference</span><input value={draft.liquiditySource} onChange={event => update("liquiditySource", event.target.value)} placeholder="TEI equity-liquidity calculation and observed date range" /></label>
                </section>
              </div>
              <div className="recommendation-submit-row">
                <span>Incomplete categories are excluded; no missing value is treated as zero.</span>
                <button type="submit" disabled={busy || !selectedReport}>{busy ? "Scoring…" : "Calculate recommendation"}</button>
              </div>
            </form>
          )}

          <section className="recommendation-results">
            <div className="recommendation-panel-heading">
              <div><div className="recommendation-kicker">CURRENT SESSION</div><h2>Results</h2></div>
              <span>Not persisted</span>
            </div>
            {!recommendations.length ? (
              <p className="recommendation-empty">No recommendations calculated in this session. Results are not saved to a database or shared with other users.</p>
            ) : recommendations.map(({ report, result }) => (
              <article className="recommendation-result-card" key={report.issuer_code}>
                <header>
                  <div><div className="recommendation-kicker">{result.issuer_code} · PERIOD {report.period_start} — {report.period_end}</div><h3>{result.company_name || result.issuer_code}</h3></div>
                  <div
                    className={`recommendation-action recommendation-action-${result.action.toLowerCase().replaceAll(" ", "-")}`}
                    role="status"
                    aria-label={`${result.action} recommendation${result.score === null ? "" : `, score ${result.score} out of 100`}`}
                  >
                    <span>{result.action}</span>
                    <strong>{result.score ?? "—"}<small>{result.score === null ? "" : " / 100"}</small></strong>
                  </div>
                </header>
                <div className="recommendation-result-meta">
                  <span>As of <strong>{utc(result.as_of)}</strong></span>
                  <span>Evidence coverage <strong>{result.data_coverage_pct}%</strong></span>
                  <span>Confidence <strong>{result.confidence_pct}%</strong></span>
                  <span>Methodology <strong>{result.methodology_version}</strong></span>
                </div>
                <div className="recommendation-category-list" aria-label="All weighted evidence results">
                  {result.categories.map(category => {
                    const score = validScore(category.score);
                    return (
                      <section className={category.score === null ? "recommendation-category-unscored" : ""} key={category.name}>
                        <div className="recommendation-category-heading">
                          <strong>{readableName(category.name)}</strong><span>{category.weight_pct}% weight</span>
                          <b role={category.score === null ? "status" : undefined}>{category.score === null ? "Not scored · missing evidence" : `${category.score} / 100`}</b>
                        </div>
                        {score !== null ? (
                          <div
                            aria-label={`${readableName(category.name)} score`}
                            aria-valuemax={100}
                            aria-valuemin={0}
                            aria-valuenow={score}
                            className="recommendation-score-track"
                            role="meter"
                          >
                            <span style={{ width: `${score}%` }} />
                          </div>
                        ) : null}
                        <p>{category.explanation}</p>
                        <details className="recommendation-category-evidence">
                          <summary>Evidence and scoring rules ({category.metrics.length} inputs)</summary>
                          {category.metrics.length ? <ul>
                            {category.metrics.map(item => (
                              <li key={item.name}>
                                <strong>{readableName(item.name)}:</strong> {item.value} {item.unit}
                                <span> · Observed {utc(item.observed_at)} · {item.source_reference}</span>
                              </li>
                            ))}
                          </ul> : <p>No scored inputs are available in this category.</p>}
                          <ul className="recommendation-category-thresholds">
                            {Object.entries(category.thresholds).map(([name, rule]) => (
                              <li key={name}><strong>{readableName(name)}:</strong> {rule}</li>
                            ))}
                          </ul>
                        </details>
                      </section>
                    );
                  })}
                </div>
                <details className="recommendation-thresholds">
                  <summary>Decision rationale and thresholds</summary>
                  <ul>{result.reasons.map((reason, index) => (
                    <li
                      className={reason.toLowerCase().startsWith("insufficient data") ? "recommendation-reason-warning" : undefined}
                      key={`${index}-${reason}`}
                    >
                      {reason}
                    </li>
                  ))}</ul>
                  <p>{result.thresholds.score_formula} {result.thresholds.confidence_formula}</p>
                </details>
                <p className="recommendation-disclaimer">Rule-based research output, not personal investment advice. Verify every source and timestamp before relying on or distributing this result.</p>
              </article>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
