"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { issuerReportApi, type ApprovedObservationDcfResponse, type ApprovedObservationRecord, type CandidateRecord, type ReportWorkspace } from "../issuer-report-api";

const fieldClass = "live-issuer-field";
type ResearchUser = { id: string; email: string | null };

export function LiveIssuerReportWorkspace() {
  const [session, setSession] = useState<ResearchUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [reports, setReports] = useState<Awaited<ReturnType<typeof issuerReportApi.listReports>>>([]);
  const [reportId, setReportId] = useState("");
  const [workspace, setWorkspace] = useState<ReportWorkspace | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [validations, setValidations] = useState<Record<string, { id: string; result: string }>>({});
  const [revisions, setRevisions] = useState<Record<string, string>>({});
  const [approved, setApproved] = useState<ApprovedObservationRecord[]>([]);
  const [valuationResult, setValuationResult] = useState<ApprovedObservationDcfResponse | null>(null);

  const withSession = useCallback(async <T,>(action: () => Promise<T>) => {
    if (!session) throw new Error("Sign in again to continue.");
    return action();
  }, [session]);

  const refreshReports = useCallback(async () => {
    const rows = await issuerReportApi.listReports();
    setReports(rows);
    return rows;
  }, []);

  const loadWorkspace = useCallback(async (id: string) => {
    if (!id) return;
    const result = await issuerReportApi.getWorkspace(id);
    const histories = await Promise.all(
      result.candidates.map(async candidate => ({
        candidateId: candidate.id,
        validations: await issuerReportApi.listValidations(candidate.id),
        revisions: await issuerReportApi.listRevisions(candidate.id),
      })),
    );
    const nextValidations: Record<string, { id: string; result: string }> = {};
    const nextRevisions: Record<string, string> = {};
    for (const history of histories) {
      const latestValidation = history.validations[history.validations.length - 1];
      const latestRevision = history.revisions[history.revisions.length - 1];
      if (latestRevision) nextRevisions[history.candidateId] = latestRevision.id;
      const validationMatchesCurrentRevision =
        (latestValidation?.revision_id ?? null) === (latestRevision?.id ?? null);
      if (latestValidation && validationMatchesCurrentRevision) {
        nextValidations[history.candidateId] = { id: latestValidation.id, result: latestValidation.result };
      }
    }
    setWorkspace(result);
    setReportId(id);
    setValidations(nextValidations);
    setRevisions(nextRevisions);
    setApproved([]);
    setValuationResult(null);
  }, []);

  useEffect(() => {
    let active = true;
    async function restoreSession() {
      setBusy(true);
      setError("");
      try {
        const response = await fetch("/api/research-auth/session", { cache: "no-store" });
        if (!response.ok) {
          if (active) setSession(null);
          return;
        }
        const payload = await response.json() as { user?: ResearchUser | null };
        if (!payload.user) {
          if (active) setSession(null);
          return;
        }
        if (active) setSession(payload.user);
        const rows = await refreshReports();
        if (!active) return;
        if (rows.length) await loadWorkspace(rows[0].id);
        if (active) setNotice("Signed in. Issuer reports are loaded from the authenticated API.");
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load issuer reports.");
      } finally {
        if (active) {
          setBusy(false);
          setAuthLoading(false);
        }
      }
    }
    const onAuthChange = (event: Event) => {
      const user = (event as CustomEvent<ResearchUser | null>).detail;
      if (user) void restoreSession();
      else {
        setSession(null);
        setReports([]);
        setWorkspace(null);
        setReportId("");
      }
    };
    void restoreSession();
    window.addEventListener("tei-auth-change", onAuthChange);
    return () => {
      active = false;
      window.removeEventListener("tei-auth-change", onAuthChange);
    };
  }, [loadWorkspace, refreshReports]);

  async function signOut() {
    try {
      const response = await fetch("/api/research-auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Could not sign out. Try again.");
      setSession(null);
      setWorkspace(null);
      setReports([]);
      setReportId("");
      window.dispatchEvent(new CustomEvent("tei-auth-change", { detail: null }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign out.");
    }
  }

  async function handleCreateReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true); setError(""); setNotice("");
    try {
      const report = await withSession(() => issuerReportApi.createReport({
        issuer_code: String(data.get("issuer_code")).trim().toUpperCase(),
        title: String(data.get("title")).trim(),
        period_type: String(data.get("period_type")) as "annual" | "interim" | "quarter",
        period_start: String(data.get("period_start")),
        period_end: String(data.get("period_end")),
        consolidation_scope: String(data.get("consolidation_scope")) as "consolidated" | "separate" | "unknown",
        reporting_currency: String(data.get("reporting_currency")).trim().toUpperCase(),
      }));
      const rows = await withSession(refreshReports);
      setReports(rows);
      await withSession(() => loadWorkspace(report.id));
      setNotice("Issuer report registered in durable workflow storage.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not register report."); }
    finally { setBusy(false); }
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const data = new FormData(event.currentTarget);
    const file = data.get("file");
    if (!(file instanceof File) || !file.size) { setError("Choose a PDF or CSV file."); return; }
    if (file.size > 50 * 1024 * 1024) { setError("The evidence file must be 50 MB or smaller."); return; }
    const mediaType = file.type === "application/pdf" || file.type === "text/csv"
      ? file.type : file.name.toLowerCase().endsWith(".csv") ? "text/csv"
      : file.name.toLowerCase().endsWith(".pdf") ? "application/pdf" : "";
    if (!mediaType) { setError("Only PDF and UTF-8 CSV evidence is accepted."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      await withSession(() => issuerReportApi.uploadEvidence(workspace.report.id, file, {
        source_name: String(data.get("source_name")).trim(),
        title: String(data.get("title")).trim(),
        retrieved_at: new Date().toISOString(),
        published_at: data.get("published_at") ? new Date(String(data.get("published_at"))).toISOString() : undefined,
        source_url: String(data.get("source_url") || "") || undefined,
      }));
      await withSession(() => loadWorkspace(workspace.report.id));
      setNotice("Evidence uploaded, malware-scanned and registered with a server-computed SHA-256.");

    } catch (cause) { setError(cause instanceof Error ? cause.message : "Evidence upload failed."); }
    finally { setBusy(false); }
  }

  async function handleAutomatedExtraction(evidenceArtifactId: string) {
    if (!workspace) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await withSession(() =>
        issuerReportApi.extractPdf(workspace.report.id, evidenceArtifactId),
      );
      await withSession(() => loadWorkspace(workspace.report.id));
      const warningText = result.warnings.length
        ? ` ${result.warnings.length} page/table warning(s) need manual attention.`
        : "";
      setNotice(
        `PDF extraction finished: ${result.candidate_count} unapproved candidate(s), ${result.page_count} page(s), ${result.tables_detected} table(s), and ${result.ocr_pages.length} OCR page(s).${warningText}`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Automated PDF extraction failed.");
    } finally { setBusy(false); }
  }

  async function handleExtraction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const data = new FormData(event.currentTarget);
    const now = new Date().toISOString();
    setBusy(true); setError(""); setNotice("");
    try {
      await withSession(() => issuerReportApi.recordExtractionRun(workspace.report.id, {
        evidence_artifact_id: String(data.get("evidence_artifact_id")),
        method: "manual", extractor_name: "manual-entry", extractor_version: "1",
        status: "completed", started_at: now, completed_at: now,
      }));
      await withSession(() => loadWorkspace(workspace.report.id));
      setNotice("Manual extraction run recorded. Add statement candidates next.");

    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not record extraction run."); }
    finally { setBusy(false); }
  }

  async function handleCandidate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace) return;
    const data = new FormData(event.currentTarget);
    const rawValue = String(data.get("value") ?? "").trim();
    const missingReason = String(data.get("missing_reason") ?? "").trim();
    if (!rawValue && !missingReason) { setError("Enter a value, including 0, or explain why the value is missing."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      await withSession(() => issuerReportApi.recordCandidates(String(data.get("run_id")), [{
        concept_code: String(data.get("concept_code")).trim().toUpperCase(),
        period_start: String(data.get("period_start")),
        period_end: String(data.get("period_end")),
        value: rawValue || null,
        missing_reason: missingReason || undefined,
        currency_code: String(data.get("currency_code") || "") || undefined,
        unit: String(data.get("unit")).trim(),
        scale: String(data.get("scale")).trim(),
        reported_label: String(data.get("reported_label")).trim(),
        locator: String(data.get("locator")).trim(),
      }]));
      await withSession(() => loadWorkspace(workspace.report.id));
      setNotice("Unreviewed candidate recorded with its source evidence lineage.");

    } catch (cause) { setError(cause instanceof Error ? cause.message : "Candidate submission failed."); }
    finally { setBusy(false); }
  }

  async function validate(candidateId: string, revisionId?: string) {
    if (!workspace) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await withSession(() => issuerReportApi.validateCandidate(candidateId, revisionId));
      setValidations(current => ({ ...current, [candidateId]: result }));
      setNotice(`Validation saved: ${result.result}. Validation does not approve the value.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Validation failed."); }
    finally { setBusy(false); }
  }

  async function revise(event: FormEvent<HTMLFormElement>, candidate: CandidateRecord) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await withSession(() => issuerReportApi.reviseCandidate(candidate.id, {
        value: String(data.get("value")).trim() || null,
        missing_reason: String(data.get("missing_reason") || "") || undefined,
        reported_label: String(data.get("reported_label")).trim(),
        locator: String(data.get("locator")).trim(),
        reason: String(data.get("reason")).trim(),
      }));
      setRevisions(current => ({ ...current, [candidate.id]: result.id }));
      setValidations(current => { const next = { ...current }; delete next[candidate.id]; return next; });
      setNotice("Revision saved. Validate this exact revision before maker-checker review.");

    } catch (cause) { setError(cause instanceof Error ? cause.message : "Revision failed."); }
    finally { setBusy(false); }
  }

  async function review(candidateId: string, decision: "approved" | "rejected") {
    const validation = validations[candidateId];
    if (!validation) { setError("Validate the candidate or revision before review."); return; }
    const reason = decision === "rejected" ? window.prompt("Reason for rejection?") ?? "" : undefined;
    if (decision === "rejected" && !(reason ?? "").trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await withSession(() => issuerReportApi.reviewCandidate(candidateId, validation.id, decision, reason));
      await withSession(() => loadWorkspace(workspace!.report.id));
      setNotice(`Final review decision recorded: ${decision}.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Review decision failed."); }
    finally { setBusy(false); }
  }

  async function loadApproved() {
    if (!workspace) return;
    setBusy(true); setError(""); setValuationResult(null);
    try {
      const rows = await withSession(() => issuerReportApi.approvedObservations(workspace.report.id));
      setApproved(rows);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load approved observations."); }
    finally { setBusy(false); }
  }

  async function calculateApprovedDcf(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace || !approved.length) return;
    const data = new FormData(event.currentTarget);
    const growthRates = String(data.get("forecast_growth_rates") ?? "")
      .split(",").map(value => value.trim()).filter(Boolean);
    const decimalPattern = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/;
    const wacc = String(data.get("wacc") ?? "").trim();
    const terminalGrowthRate = String(data.get("terminal_growth_rate") ?? "").trim();
    if (!growthRates.length || growthRates.some(value => !decimalPattern.test(value))) {
      setError("Enter one or more annual growth rates as decimal fractions, for example 0.10, 0.08, 0.05.");
      return;
    }
    if (!decimalPattern.test(wacc) || !decimalPattern.test(terminalGrowthRate)) {
      setError("WACC and terminal growth must be decimal fractions, for example 0.15 and 0.04.");
      return;
    }
    setBusy(true); setError(""); setNotice(""); setValuationResult(null);
    try {
      const result = await withSession(() => issuerReportApi.calculateApprovedDcf(workspace.report.id, {
        period_start: workspace.report.period_start,
        period_end: workspace.report.period_end,
        valuation_date: String(data.get("valuation_date")),
        currency_code: workspace.report.reporting_currency,
        monetary_unit: String(data.get("monetary_unit")).trim(),
        share_unit: String(data.get("share_unit")).trim(),
        free_cash_flow_concept_code: String(data.get("free_cash_flow_concept_code")),
        net_debt_concept_code: String(data.get("net_debt_concept_code")),
        diluted_shares_concept_code: String(data.get("diluted_shares_concept_code")),
        forecast_growth_rates: growthRates,
        wacc,
        terminal_growth_rate: terminalGrowthRate,
      }));
      setValuationResult(result);
      setNotice("DCF calculated from currently approved observations. Source lineage and calculation fingerprints are attached.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Approved-observation DCF calculation failed.");
    } finally { setBusy(false); }
  }

  const selectedReport = useMemo(() => reports.find(item => item.id === reportId), [reports, reportId]);
  const approvedConceptCodes = useMemo(() => Array.from(new Set(approved.map(item => item.concept_code))).sort(), [approved]);

  if (!session) {
    return (
      <main className="live-issuer-shell">
        <header className="live-issuer-header"><Link href="/">TEI</Link><span>ISSUER WORKFLOW</span></header>
        <section className="live-issuer-card live-issuer-auth">
          <span className="live-issuer-kicker">AUTHENTICATED RESEARCH</span>
          <h1>Issuer report workspace</h1>
          <p>{authLoading ? "Checking your TEI sign-in session…" : "Sign in with your TEI account. Your assigned issuer roles determine which reports and workflow actions you can access."}</p>
          {!authLoading ? <Link className="live-issuer-primary" href="/login">Continue to TEI sign in</Link> : null}
          <ConfigNotice />
          <Feedback error={error} notice={notice} />
        </section>
      </main>
    );
  }

  return (
    <main className="live-issuer-shell">
      <header className="live-issuer-header"><Link href="/">TEI</Link><span>ISSUER WORKFLOW</span><span className="live-issuer-user">{session.email ?? session.id} · <button onClick={() => void signOut()}>Sign out</button></span></header>
      <div className="live-issuer-content">
        <header className="live-issuer-title"><div><span className="live-issuer-kicker">EVIDENCE-FIRST RESEARCH</span><h1>Issuer report workflow</h1><p>Report intake → evidence → extraction → candidates → validation → independent approval.</p></div><div className="live-issuer-title-actions"><Link className="live-issuer-secondary" href="/company-research">Company research profiles</Link><span className="live-issuer-live">LIVE API</span></div></header>
        <Feedback error={error} notice={notice} />
        <section className="live-issuer-card">
          <h2>Reports you can access</h2>
          <div className="live-issuer-row">
            <select value={reportId} onChange={event => { setReportId(event.target.value); void loadWorkspace(event.target.value); }}>
              <option value="">Select a report</option>
              {reports.map(report => <option key={report.id} value={report.id}>{report.issuer_code} · {report.title} · {report.period_end}</option>)}
            </select>
            <button className="live-issuer-secondary" disabled={!reportId || busy} onClick={() => void loadWorkspace(reportId)}>Refresh</button>
          </div>
          {selectedReport ? <p className="live-issuer-muted">Report ID: <code>{selectedReport.id}</code></p> : null}
        </section>

        <section className="live-issuer-card">
          <h2>Register an issuer report</h2>
          <form className="live-issuer-grid" onSubmit={handleCreateReport}>
            <label className={fieldClass}>Issuer code<input name="issuer_code" placeholder="TBL" required maxLength={32} /></label>
            <label className={fieldClass}>Report title<input name="title" placeholder="Annual report 2025" required /></label>
            <label className={fieldClass}>Period type<select name="period_type"><option value="annual">Annual</option><option value="interim">Interim</option><option value="quarter">Quarter</option></select></label>
            <label className={fieldClass}>Reporting currency<input name="reporting_currency" defaultValue="TZS" pattern="[A-Z]{3}" required /></label>
            <label className={fieldClass}>Period start<input name="period_start" type="date" required /></label>
            <label className={fieldClass}>Period end<input name="period_end" type="date" required /></label>
            <label className={fieldClass}>Consolidation scope<select name="consolidation_scope"><option value="unknown">Unknown</option><option value="consolidated">Consolidated</option><option value="separate">Separate</option></select></label>
            <button className="live-issuer-primary" disabled={busy}>Register report</button>
          </form>
        </section>

        {workspace ? <>
          <section className="live-issuer-card">
            <div className="live-issuer-section-heading"><div><span className="live-issuer-kicker">{workspace.report.issuer_code} · {workspace.report.reporting_currency}</span><h2>{workspace.report.title}</h2><p>{workspace.report.period_start} to {workspace.report.period_end} · {workspace.report.consolidation_scope}</p></div><span className="live-issuer-status">{workspace.derived_status.replaceAll("_", " ")}</span></div>
            <div className="live-issuer-metrics"><span>{workspace.counts.evidence} evidence files</span><span>{workspace.counts.extraction_runs} extraction runs</span><span>{workspace.counts.candidates} candidates</span></div>
          </section>

          <section className="live-issuer-card">
            <h2>1 · Preserve source evidence</h2>
            <form className="live-issuer-grid" onSubmit={handleUpload}>
              <label className={fieldClass}>Source organisation<input name="source_name" required defaultValue={workspace.report.issuer_code} /></label>
              <label className={fieldClass}>Document title<input name="title" required placeholder="Annual report 2025" /></label>
              <label className={fieldClass}>Publication date<input name="published_at" type="datetime-local" /></label>
              <label className={fieldClass}>Source URL<input name="source_url" type="url" placeholder="https://" /></label>
              <label className={fieldClass}>Original PDF or CSV<input name="file" type="file" accept=".pdf,.csv,application/pdf,text/csv" required /></label>
              <button className="live-issuer-primary" disabled={busy}>Upload, scan and preserve</button>
            </form>
            <div className="live-issuer-list">{workspace.evidence.map(item => <article key={item.id}><div><strong>{item.title}</strong><small>{item.source_name} · {item.media_type} · {item.byte_size.toLocaleString()} bytes</small><small>SHA-256: <code>{item.sha256}</code></small></div><span>{item.rights_status}</span>{item.media_type === "application/pdf" ? <button className="live-issuer-secondary" disabled={busy} onClick={() => void handleAutomatedExtraction(item.id)}>Extract PDF</button> : null}</article>)}</div>
            <p className="live-issuer-muted">Evidence rights remain unassessed until explicitly reviewed. Upload is blocked if private storage or malware scanning is unavailable.</p>
          </section>

          <section className="live-issuer-card">
            <h2>2 · Record extraction</h2>
            <form className="live-issuer-grid" onSubmit={handleExtraction}>
              <label className={fieldClass}>Evidence file<select name="evidence_artifact_id" required>{workspace.evidence.map(item => <option key={item.id} value={item.id}>{item.title} · {item.id.slice(0, 8)}</option>)}</select></label>
              <button className="live-issuer-primary" disabled={busy || !workspace.evidence.length}>Record manual extraction run</button>
            </form>
            <div className="live-issuer-list">{workspace.extraction_runs.map(run => <article key={run.id}><div><strong>{run.method} extraction</strong><small>{run.id}</small></div><span>{run.status}</span></article>)}</div>
          </section>

          <section className="live-issuer-card">
            <h2>3 · Enter statement candidates</h2>
            <form className="live-issuer-grid" onSubmit={handleCandidate}>
              <label className={fieldClass}>Extraction run<select name="run_id" required>{workspace.extraction_runs.map(run => <option key={run.id} value={run.id}>{run.status} · {run.id.slice(0, 8)}</option>)}</select></label>
              <label className={fieldClass}>Concept code<input name="concept_code" placeholder="REVENUE" required pattern="[A-Za-z][A-Za-z0-9_.-]{1,63}" /></label>
              <label className={fieldClass}>Reported label<input name="reported_label" placeholder="Revenue" required /></label>
              <label className={fieldClass}>Numeric value<input name="value" type="number" step="any" /></label>
              <label className={fieldClass}>Missing-value reason<input name="missing_reason" placeholder="Required only if no numeric value" /></label>
              <label className={fieldClass}>Currency<input name="currency_code" defaultValue={workspace.report.reporting_currency} /></label>
              <label className={fieldClass}>Unit<input name="unit" defaultValue="currency" required /></label>
              <label className={fieldClass}>Scale<input name="scale" defaultValue="millions" required /></label>
              <label className={fieldClass}>Source locator<input name="locator" placeholder="Page 18, income statement" required /></label>
              <label className={fieldClass}>Period start<input name="period_start" type="date" defaultValue={workspace.report.period_start} required /></label>
              <label className={fieldClass}>Period end<input name="period_end" type="date" defaultValue={workspace.report.period_end} required /></label>
              <button className="live-issuer-primary" disabled={busy || !workspace.extraction_runs.length}>Save unreviewed candidate</button>
            </form>
          </section>

          <section className="live-issuer-card">
            <h2>4 · Validate and independently review</h2>
            {workspace.candidates.length ? <div className="live-issuer-list">{workspace.candidates.map(candidate => <article className="live-issuer-candidate" key={candidate.id}>
              <div><strong>{candidate.reported_label} · {candidate.concept_code}</strong><small>{candidate.value ?? candidate.missing_reason} · {candidate.currency_code ?? "No currency"} · {candidate.source.locator}</small><small>Extractor confidence: {candidate.confidence_score == null ? "Not supplied" : `${Math.round(candidate.confidence_score * 100)}% (heuristic; not approval)`}</small><small>Candidate ID: {candidate.id}</small></div>
              <div className="live-issuer-actions">
                <button className="live-issuer-secondary" disabled={busy} onClick={() => void validate(candidate.id, revisions[candidate.id])}>Validate {revisions[candidate.id] ? "revision" : "candidate"}</button>
                {validations[candidate.id] ? <span className="live-issuer-validation">{validations[candidate.id].result}</span> : null}
                <button className="live-issuer-primary" disabled={busy || !validations[candidate.id] || validations[candidate.id].result === "failed"} onClick={() => void review(candidate.id, "approved")}>Approve</button>
                <button className="live-issuer-secondary" disabled={busy || !validations[candidate.id]} onClick={() => void review(candidate.id, "rejected")}>Reject</button>
              </div>
              <details><summary>Revise candidate</summary><form className="live-issuer-grid" onSubmit={event => void revise(event, candidate)}>
                <label className={fieldClass}>Revised value<input name="value" type="number" step="any" defaultValue={candidate.value == null ? "" : String(candidate.value)} /></label>
                <label className={fieldClass}>Missing reason<input name="missing_reason" /></label>
                <label className={fieldClass}>Reported label<input name="reported_label" defaultValue={candidate.reported_label} required /></label>
                <label className={fieldClass}>Source locator<input name="locator" defaultValue={candidate.source.locator} required /></label>
                <label className={fieldClass}>Reason for revision<input name="reason" minLength={10} required /></label>
                <button className="live-issuer-secondary" disabled={busy}>Save revision</button>
              </form></details>
            </article>)}</div> : <p className="live-issuer-muted">No extraction candidates recorded yet.</p>}
            <button className="live-issuer-secondary" disabled={busy} onClick={() => void loadApproved()}>Load approved observations</button>
            {approved.length ? <>
              <p className="live-issuer-muted">{approved.length} approved observations are available for controlled analytical use. The concept codes below must be mapped explicitly; no statement taxonomy is guessed.</p>
              <form className="live-issuer-grid" onSubmit={calculateApprovedDcf}>
                <label className={fieldClass}>Historical FCFF concept<select name="free_cash_flow_concept_code" required>{approvedConceptCodes.map(code => <option key={code} value={code}>{code}</option>)}</select></label>
                <label className={fieldClass}>Net debt concept<select name="net_debt_concept_code" required>{approvedConceptCodes.map(code => <option key={code} value={code}>{code}</option>)}</select></label>
                <label className={fieldClass}>Diluted shares concept<select name="diluted_shares_concept_code" required>{approvedConceptCodes.map(code => <option key={code} value={code}>{code}</option>)}</select></label>
                <label className={fieldClass}>Monetary unit<input name="monetary_unit" defaultValue="currency" required /></label>
                <label className={fieldClass}>Share unit<input name="share_unit" defaultValue="shares" required /></label>
                <label className={fieldClass}>Valuation date<input name="valuation_date" type="date" defaultValue={workspace.report.period_end} required /></label>
                <label className={fieldClass}>Annual forecast growth rates<input name="forecast_growth_rates" placeholder="0.10, 0.08, 0.05" required /></label>
                <label className={fieldClass}>WACC (decimal)<input name="wacc" type="number" step="any" defaultValue="0.15" required /></label>
                <label className={fieldClass}>Terminal growth (decimal)<input name="terminal_growth_rate" type="number" step="any" defaultValue="0.04" required /></label>
                <button className="live-issuer-primary" disabled={busy}>Calculate FCFF DCF from approved facts</button>
              </form>
              <p className="live-issuer-muted">Rates are decimal fractions: 0.10 means 10%. The selected observations must match the report period, currency and declared units. Unsupported scales or duplicate concept matches are rejected.</p>
              {valuationResult ? <div className="live-issuer-list">
                <article><div><strong>Intrinsic value per share</strong><small>{valuationResult.result.value_per_share} {valuationResult.currency_code}</small></div><span>{valuationResult.methodology_version}</span></article>
                <article><div><strong>Enterprise value</strong><small>{valuationResult.result.enterprise_value} {valuationResult.currency_code}</small></div><span>FCFF DCF</span></article>
                <article><div><strong>Equity value</strong><small>{valuationResult.result.equity_value} {valuationResult.currency_code}</small></div><span>After claims and net debt</span></article>
                <details><summary>Calculation provenance and source lineage</summary>
                  <p className="live-issuer-muted">Input SHA-256: <code>{valuationResult.provenance.input_sha256}</code></p>
                  <p className="live-issuer-muted">Result SHA-256: <code>{valuationResult.provenance.result_sha256}</code></p>
                  <pre className="live-issuer-json">{JSON.stringify(valuationResult.source_observations, null, 2)}</pre>
                  <p className="live-issuer-muted">{valuationResult.publication_note}</p>
                </details>
              </div> : null}
              <pre className="live-issuer-json">{JSON.stringify(approved, null, 2)}</pre>
            </> : null}
          </section>
        </> : <section className="live-issuer-card"><p>Select an existing report or register a new one to begin.</p></section>}
        <p className="live-issuer-muted">All decisions are enforced by the API. The submitter cannot validate or approve their own candidate; a separate validator and reviewer are required.</p>
      </div>
    </main>
  );
}

function Feedback({ error, notice }: { error: string; notice: string }) {
  return <>{error ? <p className="live-issuer-error" role="alert">{error}</p> : null}{notice ? <p className="live-issuer-notice" role="status">{notice}</p> : null}</>;
}

function ConfigNotice() {
  const configured = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY && process.env.NEXT_PUBLIC_TEI_API_URL);
  return configured ? null : <p className="live-issuer-error">The web deployment needs NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and NEXT_PUBLIC_TEI_API_URL before sign-in can work.</p>;
}
