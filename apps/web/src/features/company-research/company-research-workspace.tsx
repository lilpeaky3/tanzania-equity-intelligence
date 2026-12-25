"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { ApprovedObservationRecord, IssuerReportRecord } from "@/features/issuer-reports/issuer-report-api";
import "./company-research.css";
import { SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE, SANDBOX_TICKERS } from "@/features/market-data-sandbox/synthetic-market-constants";

type ScreenRow = { report: IssuerReportRecord; observation: ApprovedObservationRecord };
type ResearchUser = { id: string; email: string | null };
type SyntheticMarketBar = { trade_date: string; open_price: string | number | null; high_price: string | number | null; low_price: string | number | null; close_price: string | number | null; volume: string | number | null; turnover: string | number | null; source_code?: string; source_record_reference?: string };

async function companyResearchGet<T>(path: string): Promise<T> {
  const response = await fetch(`/api/company-research${path}`, { cache: "no-store" });
  if (!response.ok) {
    let detail = `Request failed (HTTP ${response.status}).`;
    try {
      const body = await response.json() as { detail?: unknown };
      if (typeof body.detail === "string") detail = body.detail;
      else if (body.detail && typeof body.detail === "object" && "message" in body.detail && typeof body.detail.message === "string") {
        detail = body.detail.message;
      }
    } catch { /* Keep the explicit HTTP failure. */ }
    throw new Error(detail);
  }
  return response.json() as Promise<T>;
}

function formatValue(row: ApprovedObservationRecord) {
  if (row.value === null) return "Not reported";
  const value = Number(row.value);
  const formatted = Number.isFinite(value)
    ? new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 4 }).format(value)
    : String(row.value);
  return [row.currency_code, formatted, row.scale, row.unit]
    .filter((part, index) => part && !(index === 2 && part === "unit"))
    .join(" ");
}

function latestByConcept(rows: ApprovedObservationRecord[]) {
  const sorted = [...rows].sort((a, b) => b.period_end.localeCompare(a.period_end));
  const latest = new Map<string, ApprovedObservationRecord>();
  for (const row of sorted) if (!latest.has(row.concept_code)) latest.set(row.concept_code, row);
  return [...latest.values()].sort((a, b) => a.concept_code.localeCompare(b.concept_code));
}

export function CompanyResearchWorkspace({ mode = "profile" }: { mode?: "profile" | "screener" }) {
  const [user, setUser] = useState<ResearchUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [reports, setReports] = useState<IssuerReportRecord[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [observations, setObservations] = useState<ApprovedObservationRecord[]>([]);
  const [screenRows, setScreenRows] = useState<ScreenRow[]>([]);
  const [concept, setConcept] = useState("");
  const [minimum, setMinimum] = useState("");
  const [maximum, setMaximum] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [syntheticCode, setSyntheticCode] = useState(SANDBOX_TICKERS[0]);
  const [syntheticBars, setSyntheticBars] = useState<SyntheticMarketBar[]>([]);
  const [syntheticMinimum, setSyntheticMinimum] = useState("");
  const [syntheticMaximum, setSyntheticMaximum] = useState("");
  const [syntheticLoading, setSyntheticLoading] = useState(false);
  const [syntheticError, setSyntheticError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      setBusy(true);
      setError("");
      try {
        const sessionResponse = await fetch("/api/research-auth/session", { cache: "no-store" });
        if (!sessionResponse.ok) {
          if (active) setUser(null);
          return;
        }
        const session = await sessionResponse.json() as { user?: ResearchUser | null };
        if (!session.user) {
          if (active) setUser(null);
          return;
        }
        if (active) setUser(session.user);
        const registeredReports = await companyResearchGet<IssuerReportRecord[]>("");
        if (!active) return;
        setReports(registeredReports);
        if (mode === "profile" && registeredReports.length) {
          const report = registeredReports[0];
          const rows = await companyResearchGet<ApprovedObservationRecord[]>(`/${encodeURIComponent(report.id)}/approved-observations`);
          if (!active) return;
          setSelectedId(report.id);
          setObservations(rows);
          setNotice(`${rows.length} approved observations loaded with source lineage.`);
        } else if (mode === "screener") {
          const observationsByReport: ApprovedObservationRecord[][] = Array.from(
            { length: registeredReports.length },
            () => [],
          );
          const failedReports: string[] = [];
          let nextReportIndex = 0;
          const workerCount = Math.min(5, registeredReports.length);
          await Promise.all(Array.from({ length: workerCount }, async () => {
            while (nextReportIndex < registeredReports.length) {
              const reportIndex = nextReportIndex++;
              const report = registeredReports[reportIndex];
              try {
                observationsByReport[reportIndex] = await companyResearchGet<ApprovedObservationRecord[]>(
                  `/${encodeURIComponent(report.id)}/approved-observations`,
                );
              } catch (cause) {
                const reason = cause instanceof Error ? cause.message : "request failed";
                failedReports.push(`${report.issuer_code}: ${reason}`);
              }
            }
          }));
          if (!active) return;
          setScreenRows(registeredReports.flatMap((report, index) =>
            observationsByReport[index].map(observation => ({ report, observation })),
          ));
          if (failedReports.length) {
            setError(`Could not load approved data for ${failedReports.length} report${failedReports.length === 1 ? "" : "s"}: ${failedReports.join("; ")}`);
            setNotice("Showing approved observations from the reports that loaded successfully.");
          } else {
            setNotice("Screen data contains only approved observations.");
          }
        } else {
          setNotice(`${registeredReports.length} issuer reports are available to this account.`);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load authorized issuer research.");
      } finally {
        if (active) {
          setBusy(false);
          setAuthLoading(false);
        }
      }
    }
    const onAuthChange = (event: Event) => {
      const next = (event as CustomEvent<ResearchUser | null>).detail;
      if (next) void load();
      else {
        setUser(null);
        setReports([]);
        setObservations([]);
        setScreenRows([]);
        setSelectedId("");
      }
    };
    void load();
    window.addEventListener("tei-auth-change", onAuthChange);
    return () => {
      active = false;
      window.removeEventListener("tei-auth-change", onAuthChange);
    };
  }, [mode]);

  async function loadProfile(reportId: string) {
    setBusy(true);
    setError("");
    try {
      const rows = await companyResearchGet<ApprovedObservationRecord[]>(`/${encodeURIComponent(reportId)}/approved-observations`);
      setSelectedId(reportId);
      setObservations(rows);
      setNotice(`${rows.length} approved observations loaded with source lineage.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load approved issuer observations.");
    } finally {
      setBusy(false);
    }
  }

  async function loadSyntheticMarketHistory() {
    setSyntheticLoading(true);
    setSyntheticError("");
    setSyntheticBars([]);
    try {
      const response = await fetch(`/api/market-data/equity-daily-bars?instrument_code=${encodeURIComponent(syntheticCode)}&start_date=${SANDBOX_FIRST_DATE}&end_date=${SANDBOX_LAST_DATE}&limit=500`, { cache: "no-store" });
      const payload = await response.json() as { records?: SyntheticMarketBar[]; detail?: string };
      if (!response.ok) throw new Error(payload.detail || `Market-data request failed (HTTP ${response.status}).`);
      const rows = (payload.records ?? []).filter(row => row.source_code === "TEI_SYNTHETIC_DEMO");
      if (!rows.length) throw new Error("No synthetic observations returned. Confirm market-data reader access and the sample date range. If the sandbox data has not been imported yet, export it from the DSE Data Sandbox and import it with source TEI_SYNTHETIC_DEMO.");
      setSyntheticBars(rows.sort((a, b) => b.trade_date.localeCompare(a.trade_date)));
    } catch (cause) {
      setSyntheticError(cause instanceof Error ? cause.message : "Could not load synthetic market history.");
    } finally {
      setSyntheticLoading(false);
    }
  }

  async function signOut() {
    try {
      const response = await fetch("/api/research-auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Could not sign out. Try again.");
      setUser(null);
      setReports([]);
      setObservations([]);
      setScreenRows([]);
      setSelectedId("");
      window.dispatchEvent(new CustomEvent("tei-auth-change", { detail: null }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign out.");
    }
  }

  const selectedReport = reports.find(report => report.id === selectedId);
  const profileRows = useMemo(() => latestByConcept(observations), [observations]);
  const concepts = useMemo(
    () => [...new Set(screenRows.map(row => row.observation.concept_code))].sort(),
    [screenRows],
  );
  const matches = useMemo(() => {
    if (!concept) return [];
    const lower = minimum.trim() === "" ? null : Number(minimum);
    const upper = maximum.trim() === "" ? null : Number(maximum);
    return screenRows.filter(({ observation }) => {
      if (observation.concept_code !== concept || observation.value === null) return false;
      const value = Number(observation.value);
      return Number.isFinite(value) && (lower === null || value >= lower) && (upper === null || value <= upper);
    });
  }, [screenRows, concept, minimum, maximum]);

  return (
    <main className="research-shell">
      <div className="research-content">
        <div className="research-heading">
          <div>
            <div className="research-kicker">EVIDENCE-LED EQUITY RESEARCH</div>
            <h1>{mode === "profile" ? "Company research profiles" : "Fundamental observation screener"}</h1>
            <p>
              {mode === "profile"
                ? "Review issuer facts only after independent validation and approval."
                : "Filter approved raw observations; this is not an investment score or recommendation."}
            </p>
          </div>
          <div className="research-heading-actions">
            <Link className="research-upload-link" href="/issuer-reports">Upload a company report</Link>
            {user ? <button type="button" onClick={() => void signOut()}>Sign out</button> : null}
          </div>
        </div>

        {error ? <p className="research-error" role="alert">{error}</p> : null}
        {notice ? <p className="research-notice" role="status">{notice}</p> : null}

        {authLoading ? <p className="research-empty" role="status">Checking your TEI sign-in session…</p> : !user ? (
          <section className="research-card research-login">
            <div className="research-kicker">SECURE ACCESS</div>
            <h2>Sign in to issuer research</h2>
            <p>Unreviewed research captures are excluded. This workspace reads approved-only API records.</p>
            <Link href="/login">Continue to TEI sign in</Link>
          </section>
        ) : mode === "profile" ? (
          <>
            <section className="research-card">
              <div className="research-card-heading"><div><div className="research-kicker">ISSUER REGISTER</div><h2>Select a company report</h2></div><span>{reports.length} reports</span></div>
              {reports.length ? (
                <div className="research-report-list">
                  {reports.map(report => (
                    <button key={report.id} className={selectedId === report.id ? "selected" : ""} onClick={() => void loadProfile(report.id)} disabled={busy}>
                      <strong>{report.issuer_code}</strong>
                      <span>{report.title}</span>
                      <small>{report.period_start} — {report.period_end} · {report.reporting_currency} · {report.consolidation_scope}</small>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="research-empty">No issuer reports are registered for this account. Start an intake in the <Link href="/issuer-reports">issuer report workspace</Link>.</p>
              )}
            </section>
            {selectedReport ? (
              <>
                <section className="research-card research-company-banner">
                  <div><div className="research-kicker">ISSUER PROFILE</div><h2>{selectedReport.issuer_code}</h2><p>{selectedReport.title}</p></div>
                  <div><span>REPORTING PERIOD</span><strong>{selectedReport.period_start} — {selectedReport.period_end}</strong><small>{selectedReport.consolidation_scope} · {selectedReport.reporting_currency}</small></div>
                </section>
                <ObservationTable rows={profileRows} />
              </>
            ) : null}
          </>
        ) : (
          <>
            <section className="research-metrics">
              <article><span>ISSUER REPORTS</span><strong>{reports.length}</strong></article>
              <article><span>APPROVED OBSERVATIONS</span><strong>{screenRows.length}</strong></article>
              <article><span>CONCEPTS</span><strong>{concepts.length}</strong></article>
              <article><span>ISSUERS</span><strong>{new Set(screenRows.map(row => row.report.issuer_code)).size}</strong></article>
            </section>
            <section className="research-card">
              <div className="research-kicker">CONNECTED MARKET-DATA TEST</div><h2>Historical price screener · synthetic instruments</h2>
              <p>Query the same rights-filtered market-data API used by Market Intelligence. These are stored TEI_SYNTHETIC_DEMO observations, not DSE securities or live prices.</p>
              <div className="research-filter"><label>Test instrument<select value={syntheticCode} onChange={event => setSyntheticCode(event.target.value)}>{Array.from({ length: 40 }, (_, index) => { const code = `SYNTH${String(index + 1).padStart(2, "0")}`; return <option key={code} value={code}>{code}</option>; })}</select></label><button type="button" onClick={() => void loadSyntheticMarketHistory()} disabled={syntheticLoading}>{syntheticLoading ? "Loading…" : "Load stored price history"}</button><label>Minimum close (TZS)<input type="number" value={syntheticMinimum} onChange={event => setSyntheticMinimum(event.target.value)} placeholder="No minimum" /></label><label>Maximum close (TZS)<input type="number" value={syntheticMaximum} onChange={event => setSyntheticMaximum(event.target.value)} placeholder="No maximum" /></label></div>
              {syntheticError ? <p className="research-error" role="alert">{syntheticError}</p> : null}
              {syntheticBars.length ? <><p className="research-hint">{syntheticBars.filter(row => row.close_price !== null && (syntheticMinimum === "" || Number(row.close_price) >= Number(syntheticMinimum)) && (syntheticMaximum === "" || Number(row.close_price) <= Number(syntheticMaximum))).length} of {syntheticBars.length} observations match the close-price range · source TEI_SYNTHETIC_DEMO · {syntheticBars[syntheticBars.length - 1].trade_date} to {syntheticBars[0].trade_date}.</p><div className="research-table-wrap"><table><thead><tr><th>Trade date</th><th>Open</th><th>High</th><th>Low</th><th>Close (TZS)</th><th>Volume</th><th>Turnover</th><th>Source record</th></tr></thead><tbody>{syntheticBars.filter(row => row.close_price !== null && (syntheticMinimum === "" || Number(row.close_price) >= Number(syntheticMinimum)) && (syntheticMaximum === "" || Number(row.close_price) <= Number(syntheticMaximum))).slice(0, 30).map(row => <tr key={row.trade_date}><td>{row.trade_date}</td><td>{row.open_price}</td><td>{row.high_price}</td><td>{row.low_price}</td><td><strong>{row.close_price}</strong></td><td>{row.volume}</td><td>{row.turnover}</td><td>{row.source_record_reference}</td></tr>)}</tbody></table></div></> : <p className="research-empty">Load a test instrument to screen its stored historical market observations.</p>}
            </section>
            <section className="research-card">
              <div className="research-kicker">SCREEN CONDITIONS</div><h2>Choose an approved concept</h2>
              <div className="research-filter">
                <label>Financial concept<select value={concept} onChange={event => setConcept(event.target.value)}><option value="">Select a concept</option>{concepts.map(item => <option key={item}>{item}</option>)}</select></label>
                <label>Minimum reported value<input type="number" value={minimum} onChange={event => setMinimum(event.target.value)} placeholder="No minimum" /></label>
                <label>Maximum reported value<input type="number" value={maximum} onChange={event => setMaximum(event.target.value)} placeholder="No maximum" /></label>
              </div>
              <p className="research-hint">Results are raw values. Compare only matching units, currencies, periods and consolidation scopes; no scoring or valuation is applied.</p>
            </section>
            <section className="research-card">
              <div className="research-card-heading"><div><div className="research-kicker">MATCHING OBSERVATIONS</div><h2>Screen results</h2></div><span>{matches.length} matches</span></div>
              {matches.length ? (
                <div className="research-table-wrap"><table><thead><tr><th>Issuer</th><th>Report</th><th>Period</th><th>Scope</th><th>Concept</th><th>Reported value</th><th>Source</th></tr></thead><tbody>
                  {matches.map(({ report, observation }) => <tr key={`${report.id}-${observation.candidate_id}`}><td><strong>{report.issuer_code}</strong></td><td>{report.title}</td><td>{observation.period_start} — {observation.period_end}</td><td>{report.consolidation_scope}</td><td>{observation.concept_code}</td><td>{formatValue(observation)}</td><td>{observation.source_title}<small>{observation.source_locator}</small></td></tr>)}
                </tbody></table></div>
              ) : <p className="research-empty">{concept ? "No approved observations match these conditions." : "Choose a concept to filter approved observations."}</p>}
            </section>
          </>
        )}
      </div>
    </main>
  );
}

function ObservationTable({ rows }: { rows: ApprovedObservationRecord[] }) {
  return (
    <section className="research-card">
      <div className="research-card-heading"><div><div className="research-kicker">APPROVED FINANCIAL DATA</div><h2>Latest approved observations</h2></div><span>{rows.length} concepts</span></div>
      {rows.length ? (
        <div className="research-table-wrap"><table><thead><tr><th>Financial concept</th><th>Period</th><th>Reporting value</th><th>Source and locator</th><th>Review status</th></tr></thead><tbody>
          {rows.map(row => <tr key={row.candidate_id}><td><strong>{row.concept_code}</strong></td><td>{row.period_start} — {row.period_end}</td><td>{formatValue(row)}</td><td>{row.source_title}<small>{row.source_name} · {row.source_locator}</small></td><td>Approved · {row.rights_status}</td></tr>)}
        </tbody></table></div>
      ) : <p className="research-empty">No approved observations exist for this report. Submit evidence and complete independent validation and review.</p>}
    </section>
  );
}
