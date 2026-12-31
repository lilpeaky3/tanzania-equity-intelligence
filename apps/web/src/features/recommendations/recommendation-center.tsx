"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  postBuyHoldSellRecommendation,
  type BuyHoldSellRecommendationResult,
} from "@/lib/calculation-api";
import {
  issuerReportApi,
  type IssuerReportRecord,
} from "@/features/issuer-reports/issuer-report-api";
import { SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE, SANDBOX_TICKERS } from "@/features/market-data-sandbox/synthetic-market-constants";
import { consumeRecommendationHandoff } from "./recommendation-handoff";
import {
  clearEvidence,
  draftFromHandoff,
  draftIssuerCode,
  emptyDraft,
  hasEvidence,
  type Draft,
} from "./recommendation-draft";
import { assessRecommendationIntegrity, type LineageRow } from "./recommendation-integrity";
import { prepareSubmission } from "./recommendation-submission";
import { SAMPLE_DATA } from "@/config/sample-data";
import { isSyntheticInstrumentCode, syntheticSubjectReport } from "./synthetic-subject";

type User = { id: string; email: string | null };
type SavedRecommendation = {
  report: IssuerReportRecord;
  result: BuyHoldSellRecommendationResult;
  simulated: boolean;
  lineage: LineageRow[];
  warnings: string[];
};

const DRAFT_STORAGE_KEY = "tei-recommendation-draft-v1";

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
      if (value === "DCF" || value === "DDM" || value === "SIMULATED") restored.valuationMethod = value;
    } else if (typeof value === "string") {
      restored[key] = value;
    }
  }
  return restored;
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
  const [notice, setNotice] = useState("");
  // Problems that stop a submission are shown next to the button, never only at the top of a long page.
  const [submitProblems, setSubmitProblems] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const feedbackRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      let handoffIssuerCode = "";
      const query = new URLSearchParams(window.location.search);
      const requestedInstrument = query.get("instrument") ?? "";
      const demoInstrument = SAMPLE_DATA && query.get("demo") === "synthetic"
        ? (isSyntheticInstrumentCode(requestedInstrument) ? requestedInstrument : "NMB-SIM")
        : "";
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
          let handoff = consumeRecommendationHandoff();
          if (demoInstrument) {
            // The same consistent package the Sandbox sends, loaded on demand so the
            // 10,000-row generator is not part of this page's normal bundle.
            try {
              const { buildSyntheticRecommendationHandoff } = await import("@/features/market-data-sandbox/synthetic-recommendation");
              handoff = await buildSyntheticRecommendationHandoff(demoInstrument);
            } catch {
              if (active) setError("Could not build the simulation package. Check that the calculation service is available and try again.");
            }
          }
          handoffIssuerCode = handoff.valuationIssuerCode ?? "";
          const restoredBase: Draft = {
            ...emptyDraft,
            ...restored,
            asOf: restored.asOf || currentLocalDateTime(),
          };
          // Evidence restored from an earlier session belongs to the issuer it was prepared
          // for. If a new valuation arrives for a different issuer, start clean instead of
          // scoring the new issuer with the old issuer's inputs.
          const previousIssuer = draftIssuerCode(restoredBase);
          const incomingIssuer = handoff.valuationIssuerCode ?? "";
          const startsClean = Boolean(incomingIssuer && previousIssuer && previousIssuer !== incomingIssuer && hasEvidence(restoredBase));
          if (startsClean && active) {
            setNotice(`Inputs saved earlier for ${previousIssuer} were cleared because a new valuation for ${incomingIssuer} arrived.`);
          }
          const restoredDraft: Draft = draftFromHandoff(startsClean ? clearEvidence(restoredBase) : restoredBase, handoff);
          if (!handoffIssuerCode) handoffIssuerCode = draftIssuerCode(restoredDraft);
          setDraft(restoredDraft);
          window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(restoredDraft));
        } catch {
          if (active) setError("Could not restore recommendation data from this browser session.");
        }
        const simulationCode = SAMPLE_DATA && isSyntheticInstrumentCode(handoffIssuerCode) ? handoffIssuerCode : "";
        let availableReports: IssuerReportRecord[] = [];
        try {
          availableReports = await issuerReportApi.listReports();
        } catch (cause) {
          // A simulation does not need a filed issuer report, so it can still proceed.
          if (!simulationCode) throw cause;
        }
        const latestByIssuer = new Map<string, IssuerReportRecord>();
        for (const report of availableReports) {
          const current = latestByIssuer.get(report.issuer_code);
          if (!current || report.period_end > current.period_end) {
            latestByIssuer.set(report.issuer_code, report);
          }
        }
        if (active) {
          const choices = [...latestByIssuer.values()].sort((a, b) => a.issuer_code.localeCompare(b.issuer_code));
          if (demoInstrument) {
            // In demo mode expose the complete synthetic DSE-style watchlist, not only
            // the instrument that opened this page. Each selection gets its own evidence package.
            for (const ticker of SANDBOX_TICKERS) {
              if (!choices.some(report => report.issuer_code === ticker)) {
                choices.push(syntheticSubjectReport(ticker, SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE));
              }
            }
          } else if (simulationCode && !choices.some(report => report.issuer_code === simulationCode)) {
            choices.push(syntheticSubjectReport(simulationCode, SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE));
          }
          setReports(choices);
          setSelectedReportId(
            choices.find(report => report.issuer_code === handoffIssuerCode)?.id ??
              choices[0]?.id ??
              "",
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
    const binds = key !== "asOf" && key !== "confirmUnlabelled" && !draft.evidenceIssuerCode && selectedReport;
    const next = { ...draft, [key]: value, ...(binds ? { evidenceIssuerCode: selectedReport.issuer_code } : {}) };
    setDraft(next);
    try {
      window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      setError("Could not preserve recommendation inputs in this browser session.");
    }
  }

  async function changeIssuer(reportId: string) {
    const target = reports.find(report => report.id === reportId);
    setSelectedReportId(reportId);
    if (!target) return;
    const boundTo = draftIssuerCode(draft);
    const changingSubject = Boolean(boundTo && boundTo !== target.issuer_code && hasEvidence(draft));
    if (isSyntheticInstrumentCode(target.issuer_code) && syntheticDemo) {
      setBusy(true);
      setError("");
      setSubmitProblems([]);
      try {
        const { buildSyntheticRecommendationHandoff } = await import("@/features/market-data-sandbox/synthetic-recommendation");
        const handoff = await buildSyntheticRecommendationHandoff(target.issuer_code);
        const cleared = clearEvidence(draft);
        const next = draftFromHandoff(cleared, handoff);
        setDraft(next);
        setNotice(`Loaded a fresh synthetic DSE-style evidence package for ${target.issuer_code}. Previous issuer inputs were not reused.`);
        window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(next));
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : `Could not load the simulation package for ${target.issuer_code}.`);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (changingSubject) {
      const cleared = clearEvidence(draft);
      setDraft(cleared);
      setNotice(`Inputs prepared for ${boundTo} were cleared so they cannot be used for ${target.issuer_code}.`);
      try {
        window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(cleared));
      } catch {
        setError("Could not preserve recommendation inputs in this browser session.");
      }
    }
  }

  const integrity = useMemo(
    () => (selectedReport ? assessRecommendationIntegrity(draft, selectedReport.issuer_code) : null),
    [draft, selectedReport],
  );

  const simulationMode = syntheticDemo || integrity?.synthetic === "all";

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
      ...(integrity?.blocking.map(issue => `Data control: ${issue.message}`) ?? []),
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
        Boolean(integrity?.canScore) &&
        Boolean(draft.asOf && selectedReport),
    };
  }, [draft, integrity, selectedReport]);

  function showSubmitProblems(problems: string[]) {
    setSubmitProblems(problems);
    // Move the user to the explanation; the button is far from the top of the page.
    window.requestAnimationFrame(() => {
      feedbackRef.current?.scrollIntoView({ block: "center", behavior: "auto" });
      feedbackRef.current?.focus({ preventScroll: true });
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitProblems([]);
    // Defence in depth: the same checks run here whatever state the button was in.
    const submission = prepareSubmission(selectedReport, draft);
    if (!selectedReport || !submission.request) {
      showSubmitProblems(submission.problems.length ? submission.problems : ["The inputs could not be prepared. Check each section and try again."]);
      return;
    }
    setBusy(true);
    try {
      const { result } = await postBuyHoldSellRecommendation(submission.request);
      setRecommendations(current => [
        {
          report: selectedReport,
          result,
          simulated: submission.assessment.synthetic === "all",
          lineage: submission.assessment.lineage.filter(row => row.present),
          warnings: submission.assessment.warnings.map(issue => issue.message),
        },
        ...current.filter(item => item.report.issuer_code !== selectedReport.issuer_code),
      ]);
      setAnnouncement(`Recommendation calculated for ${result.issuer_code}: ${result.action}${result.score === null ? "" : `, score ${result.score} out of 100`}.`);
      // The result renders below a long form; bring it into view so the click has a visible outcome.
      window.requestAnimationFrame(() => {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        resultsRef.current?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
      });
    } catch (cause) {
      showSubmitProblems([cause instanceof Error ? cause.message : "Could not calculate this recommendation."]);
    } finally {
      setBusy(false);
    }
  }

  function clearAllInputs() {
    const cleared = { ...clearEvidence(draft), asOf: draft.asOf || currentLocalDateTime() };
    setDraft(cleared);
    setSubmitProblems([]);
    setNotice("All inputs were cleared.");
    try {
      window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(cleared));
    } catch {
      setError("Could not preserve recommendation inputs in this browser session.");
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
        <strong>{simulationMode ? "SYNTHETIC DEMONSTRATION MODE — generated inputs, not real issuer evidence." : "Evidence first; no market data is inferred."}</strong>
        <span>{simulationMode ? `${selectedReport?.issuer_code ?? "The simulation instrument"} is scored by the same Recommendation Engine using Sandbox price history, the TEI liquidity calculation and generated financial assumptions. This demonstrates the workflow; it is not a DSE recommendation.` : "Use source-backed outputs from TEI valuation, financial quality, dividend, market-trend and equity-liquidity calculations. DCF/DDM and liquidity handoffs can prefill completed outputs in this tab. The engine is stateless: recommendations are not saved or published."}</span>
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
            <form className="recommendation-panel recommendation-form" onSubmit={submit} noValidate>
              <div className="recommendation-panel-heading">
                <div><div className="recommendation-kicker">SOURCE-BACKED INPUTS</div><h2>Calculate an issuer recommendation</h2></div>
                <span>Inputs stay in this browser tab</span>
              </div>
              <div className="recommendation-form-grid">
                <label className="recommendation-field recommendation-field-wide">
                  <span>Authorized issuer report</span>
                  <select value={selectedReportId} onChange={event => changeIssuer(event.target.value)} required>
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
              {notice ? <p className="recommendation-notice" role="status">{notice}</p> : null}
              {integrity?.synthetic === "all" ? (
                <p className="recommendation-simulation-banner" role="status"><strong>SIMULATION</strong> Every input here is synthetic TEI_SYNTHETIC_DEMO data. The result is a demonstration of the method, not a view on a real company.</p>
              ) : null}
              {integrity ? (
                <section className="recommendation-lineage" aria-label="Data lineage and consistency">
                  <div className="recommendation-lineage-heading"><strong>Data lineage</strong><span>Where each input comes from, and whether it belongs to {selectedReport?.issuer_code}</span></div>
                  <div className="recommendation-lineage-scroll">
                    <table>
                      <thead><tr><th>Evidence</th><th>Measured for</th><th>Check</th><th>Observed</th><th>Source</th></tr></thead>
                      <tbody>
                        {integrity.lineage.map(row => (
                          <tr key={row.category} className={row.present ? "" : "recommendation-lineage-absent"}>
                            <td>{row.label}{row.synthetic ? <em> · synthetic</em> : null}</td>
                            <td>{row.present ? (row.subject || "not recorded") : "—"}</td>
                            <td>{row.present ? (
                              <span className={`recommendation-lineage-status recommendation-lineage-${row.status}`}>
                                {{ match: "Matches", mismatch: "Different company", unlabelled: "Not recorded", entered: "Entered by you" }[row.status]}
                              </span>
                            ) : "Not supplied"}</td>
                            <td>{row.present && row.observedAt ? row.observedAt.replace("T", " ") : "—"}</td>
                            <td title={row.source}>{row.present ? (row.source.length > 70 ? `${row.source.slice(0, 70)}…` : row.source) : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {integrity.needsConfirmation ? (
                    <label className="recommendation-confirm">
                      <input
                        type="checkbox"
                        checked={draft.confirmUnlabelled === "yes"}
                        onChange={event => update("confirmUnlabelled", event.target.checked ? "yes" : "")}
                      />
                      <span>I confirm the market inputs marked “Not recorded” were measured for {selectedReport?.issuer_code}.</span>
                    </label>
                  ) : null}
                  {integrity.warnings.length ? <ul className="recommendation-lineage-warnings">{integrity.warnings.map(issue => <li key={`${issue.code}-${issue.category ?? ""}`}>{issue.message}</li>)}</ul> : null}
                </section>
              ) : null}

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
                          <p className="recommendation-field-wide recommendation-inline-note">A current price is only used together with a calculated fair value. It is not sent with a direct upside, because the engine accepts one or the other.</p>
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
              {draft.fairValue && !draft.currentSharePrice ? (
                <p className="recommendation-hint" role="note">
                  This valuation has no market price yet. A DCF or DDM calculates a fair value only. Add a sourced price in the valuation section above, or load it from <Link href="/market-intelligence">Market Intelligence</Link> with “Use in Recommendation”.
                </p>
              ) : null}
              <div
                ref={feedbackRef}
                tabIndex={-1}
                id="recommendation-submit-feedback"
                className={submitProblems.length ? "recommendation-submit-feedback" : "recommendation-submit-feedback recommendation-submit-feedback-empty"}
                role="alert"
              >
                {submitProblems.length ? (
                  <>
                    <strong>{submitProblems.length === 1 ? "One thing needs attention before this can be calculated:" : `${submitProblems.length} things need attention before this can be calculated:`}</strong>
                    <ul>{submitProblems.map(problem => <li key={problem}>{problem}</li>)}</ul>
                  </>
                ) : null}
              </div>
              <div className="recommendation-submit-row">
                <span id="recommendation-submit-help">
                  {selectedReport ? "Incomplete categories are excluded; no missing value is treated as zero." : "Select an authorized issuer report to enable the calculation."}
                </span>
                <div className="recommendation-submit-actions">
                  <button type="button" className="recommendation-secondary-button" onClick={clearAllInputs} disabled={busy || !hasEvidence(draft)}>Clear all inputs</button>
                  <button type="submit" disabled={busy || !selectedReport} aria-describedby="recommendation-submit-help recommendation-submit-feedback">{busy ? "Scoring…" : "Calculate recommendation"}</button>
                </div>
              </div>
            </form>
          )}

          <section className="recommendation-results" ref={resultsRef} tabIndex={-1}>
            <p className="recommendation-visually-hidden" role="status" aria-live="polite">{announcement}</p>
            <div className="recommendation-panel-heading">
              <div><div className="recommendation-kicker">CURRENT SESSION</div><h2>Results</h2></div>
              <span>Not persisted</span>
            </div>
            {!recommendations.length ? (
              <p className="recommendation-empty">No recommendations calculated in this session. Results are not saved to a database or shared with other users.</p>
            ) : recommendations.map(({ report, result, simulated, lineage, warnings }) => (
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
                {simulated ? <p className="recommendation-simulation-banner" role="status"><strong>SIMULATION</strong> Built entirely from synthetic TEI_SYNTHETIC_DEMO data; not exchange-reported and not a view on a real company.</p> : null}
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
                <details className="recommendation-thresholds">
                  <summary>Data lineage used for this result ({lineage.length} evidence categories)</summary>
                  <ul>{lineage.map(row => <li key={row.category}><strong>{row.label}:</strong> measured for {row.subject || "the selected issuer (entered by you)"}; observed {row.observedAt.replace("T", " ")}; {row.source}</li>)}</ul>
                  {warnings.length ? <ul className="recommendation-lineage-warnings">{warnings.map(message => <li key={message}>{message}</li>)}</ul> : null}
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
