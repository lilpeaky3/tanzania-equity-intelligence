"use client";

import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  BarChart3,
  BookOpen,
  CheckCircle2,
  CircleAlert,
  FlaskConical,
  Info,
  LockKeyhole,
  ShieldCheck,
  Sigma,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { SAMPLE_DATA } from "@/config/sample-data";
import { postCalculation, type CalculationPath } from "@/lib/calculation-api";
import {
  getSpreadsheetValue,
  type SpreadsheetRecord,
} from "@/components/spreadsheet-import";
import {
  SerialNumberedInputTable,
  SpreadsheetImport,
} from "@/components/spreadsheet-import-component";

type AnalysisKind = "descriptive" | "correlation" | "regression";
type CalculationResult = Record<string, unknown>;
type ResearchUser = { id: string; email: string | null };
type SavedProject = { id: string; title: string; updated_at: string };
type LastRunInput = { payload: Record<string, unknown>; assumptions: Record<string, unknown> };
type SavedCalculationRun = { id: string; calculation_key: string; method_version: string; engine_version: string; input_sha256: string; result_sha256: string; created_at: string; verification?: { status: string } };

const ANALYSES: Array<{ id: AnalysisKind; title: string; detail: string }> = [
  { id: "descriptive", title: "Descriptive statistics", detail: "Distribution and dispersion of one variable" },
  { id: "correlation", title: "Pearson correlation", detail: "Paired association between two variables" },
  { id: "regression", title: "Simple OLS regression", detail: "Unweighted bivariate regression with intercept" },
];

function parseObservations(raw: string, label: string): string[] {
  const tokens = raw.trim().split(/[\s,;]+/).filter(Boolean);
  if (tokens.length === 0) throw new Error(`Enter observations for ${label}.`);
  if (tokens.length > 10000) throw new Error(`${label} exceeds the 10,000-observation limit.`);
  const decimalPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  for (const [index, token] of tokens.entries()) {
    if (!decimalPattern.test(token) || !Number.isFinite(Number(token))) {
      throw new Error(`${label}, observation ${index + 1} is not a finite decimal number: "${token}".`);
    }
  }
  return tokens;
}

function record(value: unknown): CalculationResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("The calculation service returned an unexpected result.");
  }
  return value as CalculationResult;
}

function metricValue(value: unknown): string {
  if (value === null || value === undefined) return "Not defined";
  return String(value);
}

function ResultMetric({ label, value, note }: { label: string; value: unknown; note?: string }) {
  return (
    <article className="academic-result-metric">
      <span>{label}</span>
      <strong>{metricValue(value)}</strong>
      {note ? <small>{note}</small> : null}
    </article>
  );
}

export function AcademicResearchWorkspace() {
  const [analysis, setAnalysis] = useState<AnalysisKind>("descriptive");
  const [xName, setXName] = useState("Independent variable (X)");
  const [yName, setYName] = useState("Dependent variable (Y)");
  const [xValues, setXValues] = useState(SAMPLE_DATA ? "0.12\n0.15\n0.11\n0.18\n0.14" : "");
  const [yValues, setYValues] = useState(SAMPLE_DATA ? "0.08\n0.10\n0.07\n0.13\n0.09" : "");
  const [sourceReference, setSourceReference] = useState(SAMPLE_DATA ? "Illustrative synthetic sample · TEI_SIMULATION" : "");
  const [sampleDefinition, setSampleDefinition] = useState(SAMPLE_DATA ? "Five paired observations; dimensionless units; synthetic training data only" : "");
  const [isRunning, setIsRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CalculationResult | null>(null);
  const [runMetadata, setRunMetadata] = useState<{ calculation: string; methodologyVersion: string; sourceReference: string; sampleDefinition: string } | null>(null);
  const [apiStatus, setApiStatus] = useState<"checking" | "available" | "unavailable">("checking");
  const [apiStatusMessage, setApiStatusMessage] = useState("Checking calculation service…");
  const [authUser, setAuthUser] = useState<ResearchUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [projectTitle, setProjectTitle] = useState("Untitled research project");
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [savedProjects, setSavedProjects] = useState<SavedProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [projectBusy, setProjectBusy] = useState(false);
  const [projectNotice, setProjectNotice] = useState("");
  const [lastRunInput, setLastRunInput] = useState<LastRunInput | null>(null);
  const [snapshotBusy, setSnapshotBusy] = useState(false);
  const [snapshotNotice, setSnapshotNotice] = useState("");
  const [calculationRuns, setCalculationRuns] = useState<SavedCalculationRun[]>([]);
  const [replayBusyId, setReplayBusyId] = useState<string | null>(null);
  const [replayNotice, setReplayNotice] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/calculations/health", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json() as { status?: string; detail?: string; version?: string };
        if (!active) return;
        if (response.ok && payload.status === "ok") {
          setApiStatus("available");
          setApiStatusMessage(payload.version ? `Calculation API online · v${payload.version}` : "Calculation API online");
        } else {
          setApiStatus("unavailable");
          setApiStatusMessage(payload.detail ?? "Calculation service is not configured.");
        }
      })
      .catch(() => {
        if (!active) return;
        setApiStatus("unavailable");
        setApiStatusMessage("Calculation service could not be reached.");
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/research-auth/session", { cache: "no-store" })
      .then(async (response) => {
        if (!active) return;
        if (!response.ok) { setAuthUser(null); return; }
        const payload = await response.json() as { user?: ResearchUser | null };
        if (active) setAuthUser(payload.user ?? null);
      })
      .catch(() => { if (active) setAuthUser(null); })
      .finally(() => { if (active) setAuthLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!authUser) return;
    let active = true;
    fetch("/api/research-projects", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json() as { projects?: SavedProject[]; detail?: string };
        if (!response.ok) throw new Error(payload.detail ?? "Could not load saved projects.");
        if (active) setSavedProjects(Array.isArray(payload.projects) ? payload.projects : []);
      })
      .catch((loadError) => {
        if (active) setProjectNotice(loadError instanceof Error ? loadError.message : "Could not load saved projects.");
      });
    return () => { active = false; };
  }, [authUser]);

  const selectedAnalysis = useMemo(
    () => ANALYSES.find((item) => item.id === analysis) ?? ANALYSES[0],
    [analysis],
  );

  function updateInput<T>(setter: (value: T) => void, value: T) {
    setter(value);
    setError(null);
    setResult(null);
    setRunMetadata(null);
    setLastRunInput(null);
    setSnapshotNotice("");
  }

  function changeAnalysis(next: AnalysisKind) {
    setAnalysis(next);
    setError(null);
    setResult(null);
    setRunMetadata(null);
    setLastRunInput(null);
    setSnapshotNotice("");
  }

  function observationColumn(raw: string): string[] {
    return raw ? raw.split("\n") : [];
  }

  function updateObservationCell(rowIndex: number, columnIndex: number, value: string) {
    const setter = analysis === "descriptive" || columnIndex === 1 ? setYValues : setXValues;
    setter((current) => {
      const rows = observationColumn(current);
      while (rows.length <= rowIndex) rows.push("");
      rows[rowIndex] = value;
      while (rows.length && !rows[rows.length - 1].trim()) rows.pop();
      return rows.join("\n");
    });
    setError(null);
    setResult(null);
    setRunMetadata(null);
    setLastRunInput(null);
    setSnapshotNotice("");
  }

  function loadExampleObservations() {
    setXValues("0.12\n0.15\n0.11\n0.18\n0.14");
    setYValues("0.08\n0.10\n0.07\n0.13\n0.09");
    setSourceReference("Illustrative synthetic sample");
    setSampleDefinition("Five paired observations; dimensionless units");
    setError(null);
    setResult(null);
    setRunMetadata(null);
  }

  function importObservations(records: SpreadsheetRecord[]) {
    if (analysis === "descriptive") {
      const values = records.map((record, index) => {
        const value = getSpreadsheetValue(record, [yName, "observation", "value", "return"]);
        if (!value) throw new Error(`Row ${index + 1} needs an observation or value column.`);
        return value;
      });
      setYValues(values.join("\n"));
    } else {
      const pairs = records.map((record, index) => {
        const x = getSpreadsheetValue(record, [xName, "x", "x_observation", "independent_variable"]);
        const y = getSpreadsheetValue(record, [yName, "y", "y_observation", "dependent_variable"]);
        if (!x || !y) throw new Error(`Row ${index + 1} needs both X and Y observation columns.`);
        return [x, y];
      });
      setXValues(pairs.map(([x]) => x).join("\n"));
      setYValues(pairs.map(([, y]) => y).join("\n"));
    }
    setError(null);
    setResult(null);
    setRunMetadata(null);
    setLastRunInput(null);
  }

  async function runAnalysis(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setResult(null);
    setRunMetadata(null);
    let observationsX: string[] = [];
    let observationsY: string[] = [];
    try {
      if (!sourceReference.trim() || !sampleDefinition.trim()) {
        throw new Error("Add a source citation and sample definition before running a research calculation.");
      }
      if (analysis === "descriptive") {
        observationsY = parseObservations(yValues, yName || "the variable");
      } else {
        const xRows = observationColumn(xValues);
        const yRows = observationColumn(yValues);
        const alignedRows = Array.from({ length: Math.max(xRows.length, yRows.length) }, (_, index) => [
          xRows[index] ?? "",
          yRows[index] ?? "",
        ]);
        if (alignedRows.some(([x, y]) => !x.trim() || !y.trim())) {
          throw new Error("Complete both X and Y in every observation row.");
        }
        observationsX = parseObservations(xRows.join("\n"), xName || "X");
        observationsY = parseObservations(yRows.join("\n"), yName || "Y");
        if (observationsX.length !== observationsY.length) {
          throw new Error("X and Y must contain the same number of observations in the same order. No automatic alignment or missing-value filling is performed.");
        }
        if (observationsX.length < 2) {
          throw new Error("Paired analysis requires at least two observations.");
        }
      }

      const endpoint = analysis === "descriptive"
        ? "descriptive-statistics"
        : analysis === "correlation" ? "correlation" : "regression";
      const payload = analysis === "descriptive"
        ? { observations: observationsY }
        : { x_observations: observationsX, y_observations: observationsY };

      if (apiStatus !== "available") {
        throw new Error(apiStatusMessage || "The calculation service is not ready.");
      }
      setIsRunning(true);
      const path = `academic/${endpoint}` as CalculationPath;
      const envelope = await postCalculation<typeof payload, CalculationResult>(path, payload);
      const calculationResult = record(envelope.result);
      setResult(calculationResult);
      setRunMetadata({
        calculation: envelope.calculation,
        methodologyVersion: envelope.methodology_version,
        sourceReference: sourceReference.trim(),
        sampleDefinition: sampleDefinition.trim(),
      });
      setLastRunInput({
        payload,
        assumptions: {
          analysis,
          xName,
          yName,
          sampleDefinition: sampleDefinition.trim(),
          inputAlignment: analysis === "descriptive" ? "single-series" : "paired-by-position",
          missingValueTreatment: "No automatic alignment or missing-value imputation",
        },
      });
      setSnapshotNotice("");
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "The research calculation could not be completed.");
    } finally {
      setIsRunning(false);
    }
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const response = await fetch("/api/research-auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: authEmail, password: authPassword }),
      });
      const payload = await response.json() as { user?: ResearchUser; detail?: string };
      if (!response.ok || !payload.user) throw new Error(payload.detail ?? "Sign-in failed.");
      setAuthUser(payload.user);
      setAuthPassword("");
      setProjectNotice("Signed in. Your saved research projects are ready.");
    } catch (signInError) {
      setAuthError(signInError instanceof Error ? signInError.message : "Sign-in failed.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function signOut() {
    setProjectBusy(true);
    try {
      await fetch("/api/research-auth/logout", { method: "POST" });
      setAuthUser(null);
      setSavedProjects([]);
      setActiveProjectId(null);
      setProjectNotice("You have signed out.");
    } finally {
      setProjectBusy(false);
    }
  }

  async function refreshProjects() {
    const response = await fetch("/api/research-projects", { cache: "no-store" });
    const payload = await response.json() as { projects?: SavedProject[]; detail?: string };
    if (!response.ok) throw new Error(payload.detail ?? "Could not refresh saved projects.");
    setSavedProjects(Array.isArray(payload.projects) ? payload.projects : []);
  }

  async function saveProject() {
    if (!authUser) { setProjectNotice("Sign in to save projects to your private workspace."); return; }
    setProjectBusy(true);
    setProjectNotice("");
    try {
      const response = await fetch("/api/research-projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: activeProjectId,
          title: projectTitle.trim() || "Untitled research project",
          changeSummary: result ? "Saved analysis and calculation output" : "Saved research inputs",
          content: {
            analysis, xName, yName, xValues, yValues, sourceReference, sampleDefinition,
            result, runMetadata,
          },
        }),
      });
      const payload = await response.json() as { id?: string; revisionNumber?: number; detail?: string };
      if (!response.ok || !payload.id) throw new Error(payload.detail ?? "Project could not be saved.");
      setActiveProjectId(payload.id);
      setSelectedProjectId(payload.id);
      await refreshProjects();
      setProjectNotice(`Saved successfully · revision ${payload.revisionNumber ?? 1}`);
    } catch (saveError) {
      setProjectNotice(saveError instanceof Error ? saveError.message : "Project could not be saved.");
    } finally {
      setProjectBusy(false);
    }
  }

  async function refreshCalculationRuns(projectId: string) {
    const response = await fetch(`/api/research-calculation-runs?projectId=${encodeURIComponent(projectId)}`, { cache: "no-store" });
    const payload = await response.json() as { runs?: SavedCalculationRun[]; detail?: string };
    if (!response.ok) throw new Error(payload.detail ?? "Could not load calculation history.");
    setCalculationRuns(Array.isArray(payload.runs) ? payload.runs : []);
  }

  async function replayCalculationRun(runId: string) {
    setReplayBusyId(runId);
    setReplayNotice("");
    try {
      const response = await fetch("/api/research-calculation-runs/replay", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ runId }),
        cache: "no-store",
      });
      const payload = await response.json() as { status?: string; detail?: string; reason?: string };
      if (!response.ok) {
        if (payload.status === "non_replayable") {
          setReplayNotice(payload.reason ?? "This saved run is not eligible for exact replay.");
          return;
        }
        throw new Error(payload.detail ?? "Calculation replay failed.");
      }
      setReplayNotice(payload.status === "matched"
        ? "Replay verified: the result fingerprint matches the immutable original."
        : "Replay mismatch: the newly calculated result differs from the original fingerprint. The original remains unchanged.");
    } catch (error) {
      setReplayNotice(error instanceof Error ? error.message : "Calculation replay failed.");
    } finally {
      setReplayBusyId(null);
    }
  }

  async function saveCalculationSnapshot() {
    if (!authUser || !result || !runMetadata || !lastRunInput) {
      setSnapshotNotice("Sign in and complete a calculation before saving its reproducibility record.");
      return;
    }
    setSnapshotBusy(true);
    setSnapshotNotice("");
    try {
      let projectId = activeProjectId;
      if (!projectId) {
        const projectResponse = await fetch("/api/research-projects", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            title: projectTitle.trim() || "Untitled research project",
            changeSummary: "Created project for reproducible calculation snapshot",
            content: { analysis, xName, yName, xValues, yValues, sourceReference, sampleDefinition, result, runMetadata },
          }),
        });
        const project = await projectResponse.json() as { id?: string; revisionNumber?: number; detail?: string };
        if (!projectResponse.ok || !project.id) throw new Error(project.detail ?? "Could not create a project for this calculation.");
        projectId = project.id;
        setActiveProjectId(project.id);
        setSelectedProjectId(project.id);
        await refreshProjects();
      }

      const response = await fetch("/api/research-calculation-runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId,
          calculationKey: runMetadata.calculation,
          methodVersion: runMetadata.methodologyVersion,
          engineVersion: apiStatusMessage.match(/v([A-Za-z0-9._-]+)/)?.[1] ?? "unreported",
          input: lastRunInput.payload,
          assumptions: lastRunInput.assumptions,
          result,
          sourceReferences: [runMetadata.sourceReference],
          metadata: {
            sampleDefinition: runMetadata.sampleDefinition,
            analysis,
            savedAtClient: new Date().toISOString(),
          },
        }),
      });
      const saved = await response.json() as { id?: string; inputSha256?: string; resultSha256?: string; detail?: string };
      if (!response.ok || !saved.id) throw new Error(saved.detail ?? "Calculation snapshot could not be saved.");
      await refreshCalculationRuns(projectId);
      setSnapshotNotice(`Immutable run saved · ${saved.id.slice(0, 8)} · input and result fingerprints recorded`);
    } catch (saveError) {
      setSnapshotNotice(saveError instanceof Error ? saveError.message : "Calculation snapshot could not be saved.");
    } finally {
      setSnapshotBusy(false);
    }
  }

  async function loadProject() {
    if (!selectedProjectId) return;
    setProjectBusy(true);
    setProjectNotice("");
    try {
      const response = await fetch(`/api/research-projects?id=${encodeURIComponent(selectedProjectId)}`, { cache: "no-store" });
      const payload = await response.json() as {
        project?: { id: string; title: string };
        revision?: { content?: unknown };
        detail?: string;
      };
      if (!response.ok || !payload.project) throw new Error(payload.detail ?? "Project could not be loaded.");
      const saved = record(payload.revision?.content);
      if (saved.analysis === "descriptive" || saved.analysis === "correlation" || saved.analysis === "regression") setAnalysis(saved.analysis);
      if (typeof saved.xName === "string") setXName(saved.xName);
      if (typeof saved.yName === "string") setYName(saved.yName);
      if (typeof saved.xValues === "string") setXValues(saved.xValues.trim().split(/[\s,;]+/).filter(Boolean).join("\n"));
      if (typeof saved.yValues === "string") setYValues(saved.yValues.trim().split(/[\s,;]+/).filter(Boolean).join("\n"));
      if (typeof saved.sourceReference === "string") setSourceReference(saved.sourceReference);
      if (typeof saved.sampleDefinition === "string") setSampleDefinition(saved.sampleDefinition);
      setResult(saved.result && typeof saved.result === "object" ? record(saved.result) : null);
      setRunMetadata(saved.runMetadata && typeof saved.runMetadata === "object" ? saved.runMetadata as { calculation: string; methodologyVersion: string; sourceReference: string; sampleDefinition: string } : null);
      setActiveProjectId(payload.project.id);
      setProjectTitle(payload.project.title);
      await refreshCalculationRuns(payload.project.id);
      setProjectNotice("Saved project loaded.");
      setError(null);
    } catch (loadError) {
      setProjectNotice(loadError instanceof Error ? loadError.message : "Project could not be loaded.");
    } finally {
      setProjectBusy(false);
    }
  }

  return (
    <main className="app-shell academic-shell">
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="TEI home">
          <span className="brand-mark" aria-hidden="true"><span /><span /><span /></span>
          <span className="brand-copy"><strong>TEI</strong><small>TANZANIA EQUITY INTELLIGENCE</small></span>
        </Link>
        <div className="workspace-switcher">
          <div className="workspace-icon"><FlaskConical size={17} /></div>
          <div><strong>Academic research</strong><span>Quantitative methods</span></div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Academic research navigation">
          <Link className="nav-item" href="/"><Activity size={17} /><span>Overview</span></Link>
          <Link className="nav-item" href="/market-intelligence"><BarChart3 size={17} /><span>Market intelligence</span></Link>
          <Link className="nav-item active" href="/academic-research"><FlaskConical size={17} /><span>Academic research</span><span className="active-dot" /></Link>
          <Link className="nav-item" href="/issuer-reports"><BookOpen size={17} /><span>Company intelligence</span></Link>
        </nav>
        <div className="sidebar-bottom">
          <div className="integrity-mini"><div className="integrity-icon"><ShieldCheck size={17} /></div><div><strong>Reproducible methods</strong><span>Versioned calculations</span></div></div>
          <div className="sidebar-foot"><span>TEI FOUNDATION</span></div>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><Link href="/">Workspace</Link><span className="crumb-separator">/</span><strong>Academic research</strong></div>
          <div className="topbar-actions">
            <div className={apiStatus === "available" ? "environment-pill academic-api-pill" : "environment-pill academic-api-pill academic-api-offline"} title={apiStatusMessage}><span /> {apiStatus === "checking" ? "API CHECKING" : apiStatus === "available" ? "API ONLINE" : "API OFFLINE"}</div>
            {authUser ? <><span className="academic-user-email">{authUser.email ?? "Signed in"}</span><button className="academic-signout-button" type="button" onClick={signOut} disabled={projectBusy}>Sign out</button></> : <span className="avatar" aria-label="Guest workspace">G</span>}
          </div>
        </header>

        <div className="content academic-content">
          <div className="academic-back"><Link href="/"><ArrowLeft size={14} /> Back to overview</Link></div>
          <section className="academic-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> QUANTITATIVE RESEARCH TOOLKIT</div>
              <h1>Academic <em>research lab.</em></h1>
              <p>Run transparent statistical methods on your own observations, retain sample context, and inspect the exact methodology version used.</p>
            </div>
            <div className="academic-version-card"><span>CALCULATION ENGINE</span><strong>Decimal-based</strong><small><CheckCircle2 size={12} /> Versioned API methods</small></div>
          </section>

          {SAMPLE_DATA ? <section className="academic-integrity-banner">
            <div><LockKeyhole size={18} /></div>
            <section><strong>Simulation sample preloaded</strong><p>Five synthetic paired observations are ready for descriptive statistics, correlation and regression practice. Replace them with verified evidence for empirical research. Calculations use the same versioned engine.</p></section>
            <span><ShieldCheck size={14} /> SIMULATED INPUTS</span>
          </section> : null}

          <section className="academic-account-panel">
            <div className="academic-account-heading">
              <div><strong>Research account & saved projects</strong><span>{authUser ? `Signed in as ${authUser.email ?? "researcher"}` : "Sign in to keep your work across devices"}</span></div>
              {authUser ? <span className="academic-account-state">PRIVATE WORKSPACE</span> : <span className="academic-account-state">GUEST MODE</span>}
            </div>
            {!authUser ? (
              <form className="academic-auth-form" onSubmit={signIn}>
                <label><span>Email</span><input type="email" autoComplete="username" value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} placeholder="you@example.com" required /></label>
                <label><span>Password</span><input type="password" autoComplete="current-password" value={authPassword} onChange={(event) => setAuthPassword(event.target.value)} placeholder="Your account password" required /></label>
                <button type="submit" disabled={authLoading}>{authLoading ? "Checking…" : "Sign in"}</button>
                <small>Use your existing TEI Supabase account. Account registration is managed separately.</small>
              </form>
            ) : (
              <div className="academic-project-controls">
                <label className="academic-project-title"><span>Project title</span><input value={projectTitle} onChange={(event) => setProjectTitle(event.target.value)} maxLength={200} /></label>
                <label className="academic-project-picker"><span>Saved projects</span><select value={selectedProjectId} onChange={(event) => setSelectedProjectId(event.target.value)}><option value="">Choose a project to open…</option>{savedProjects.map((project) => <option key={project.id} value={project.id}>{project.title}</option>)}</select></label>
                <button type="button" onClick={loadProject} disabled={!selectedProjectId || projectBusy}>Open project</button>
                <button type="button" onClick={saveProject} disabled={projectBusy}>{projectBusy ? "Saving…" : activeProjectId ? "Save revision" : "Save project"}</button>
              </div>
            )}
            {authError ? <p className="academic-account-error" role="alert">{authError}</p> : null}
            {projectNotice ? <p className="academic-account-notice" role="status">{projectNotice}</p> : null}
          </section>

          <section className="academic-analysis-tabs" aria-label="Choose a statistical method">
            {ANALYSES.map((item) => (
              <button key={item.id} type="button" className={analysis === item.id ? "active" : ""} aria-pressed={analysis === item.id} onClick={() => changeAnalysis(item.id)}>
                <strong>{item.title}</strong><span>{item.detail}</span>
              </button>
            ))}
          </section>

          <section className="academic-work-grid">
            <form className="academic-panel academic-input-panel" onSubmit={runAnalysis}>
              <div className="academic-panel-heading"><div><Sigma size={17} /><strong>Research input</strong></div><span>USER-SUPPLIED DATA</span></div>
              {SAMPLE_DATA ? <button type="button" onClick={loadExampleObservations}>Load sample observations</button> : null}
              <SpreadsheetImport
                title="Import research observations"
                instructions={analysis === "descriptive"
                  ? "CSV or XLSX column: observation, value, or the variable name."
                  : "CSV or XLSX columns: X and Y (or the configured variable names)."}
                onImport={importObservations}
              />
              <label className="academic-field"><span>Source citation / reference</span><input value={sourceReference} onChange={(event) => updateInput(setSourceReference, event.target.value)} placeholder="Report title, URL, DOI or source reference" required /></label>
              <label className="academic-field"><span>Sample definition and units</span><input value={sampleDefinition} onChange={(event) => updateInput(setSampleDefinition, event.target.value)} placeholder="e.g. annual observations, TZS millions, FY2020–FY2025" required /></label>
              {analysis !== "descriptive" ? (
                <>
                  <label className="academic-field"><span>Variable X name</span><input value={xName} onChange={(event) => updateInput(setXName, event.target.value)} /></label>
                  <div className="academic-field"><span>{xName || "X"} observations</span><small>Paste tabular ranges from Excel or enter one observation per row.</small><SerialNumberedInputTable label="Aligned X and Y observations" headers={[xName || "X", yName || "Y"]} rows={Array.from({ length: Math.max(observationColumn(xValues).length, observationColumn(yValues).length) }, (_, index) => [observationColumn(xValues)[index] ?? "", observationColumn(yValues)[index] ?? ""])} onCellChange={updateObservationCell} /></div>
                </>
              ) : null}
              <label className="academic-field"><span>{analysis === "descriptive" ? "Variable name" : "Variable Y name"}</span><input value={yName} onChange={(event) => updateInput(setYName, event.target.value)} /></label>
              {analysis === "descriptive" ? <div className="academic-field"><span>Observations</span><small>Paste a single Excel column or enter one observation per row.</small><SerialNumberedInputTable label="Descriptive observation inputs" headers={[yName || "Observation"]} rows={observationColumn(yValues).map((value) => [value])} onCellChange={updateObservationCell} /></div> : null}
              {analysis !== "descriptive" ? <p>Enter paired X and Y values in the aligned observation table above.</p> : null}
              <div className="academic-input-help"><Info size={14} /><span>Use decimal values only. Paired observations must already be aligned row-by-row; the engine will not sort, join or impute data.</span></div>
              {apiStatus !== "available" ? <p className="academic-api-message" role="status"><CircleAlert size={14} /> {apiStatusMessage}</p> : null}
              {error ? <p className="academic-error" role="alert"><CircleAlert size={14} /> {error}</p> : null}
              <button className="academic-run-button" type="submit" disabled={isRunning || apiStatus !== "available"}>
                {isRunning ? <><Activity className="academic-spinner" size={15} /> Calculating…</> : <><Sigma size={15} /> Run {selectedAnalysis.title}</>}
              </button>
            </form>

            <aside className="academic-panel academic-method-panel">
              <div className="academic-panel-heading"><div><BookOpen size={17} /><strong>Methodology notes</strong></div><span>METHOD BOUNDARY</span></div>
              {analysis === "descriptive" ? (
                <><h3>Descriptive statistics</h3><p>Reports count, mean, median, minimum, maximum, range, population variance and standard deviation, plus sample variance and standard deviation where defined.</p><ul><li>Sample dispersion is undefined for a single observation.</li><li>No winsorisation, imputation or outlier removal is performed.</li><li>Observation order is preserved in the supplied input.</li></ul></>
              ) : analysis === "correlation" ? (
                <><h3>Pearson product-moment correlation</h3><p>Reports sample covariance and Pearson&apos;s correlation coefficient for paired observations.</p><ul><li>Both series must have equal lengths and at least two observations.</li><li>Correlation is undefined if either series has zero variance.</li><li>Association does not establish causation.</li></ul></>
              ) : (
                <><h3>Simple ordinary least squares</h3><p>Fits the unweighted in-sample model Y = intercept + slope × X and reports fitted values and residuals.</p><ul><li>Requires at least two aligned pairs and non-zero variance in X.</li><li>Residual standard error is not defined with only two observations.</li><li>No robust errors, confidence intervals or time-series corrections are estimated.</li></ul></>
              )}
              <div className="academic-method-warning"><CircleAlert size={14} /><span>Statistical output is not an investment recommendation or proof of causal relationships. Document the data-generation process and limitations in your research.</span></div>
            </aside>
          </section>

          {result ? (
            <section className="academic-panel academic-results-panel" aria-live="polite">
              <div className="academic-panel-heading"><div><CheckCircle2 size={17} /><strong>Calculation results</strong></div><span>{runMetadata?.calculation ?? "COMPLETED"}</span></div>
              <div className="academic-result-meta"><span>Source: {runMetadata?.sourceReference ?? "—"}</span><span>Sample: {runMetadata?.sampleDefinition ?? "—"}</span><span>Methodology v{runMetadata?.methodologyVersion ?? "—"}</span></div>
              {analysis === "descriptive" ? (
                <div className="academic-results-grid">
                  <ResultMetric label="Observations" value={result.count} />
                  <ResultMetric label="Mean" value={result.mean} />
                  <ResultMetric label="Median" value={result.median} />
                  <ResultMetric label="Minimum" value={result.minimum} />
                  <ResultMetric label="Maximum" value={result.maximum} />
                  <ResultMetric label="Range" value={result.range} />
                  <ResultMetric label="Population variance" value={result.population_variance} />
                  <ResultMetric label="Population standard deviation" value={result.population_standard_deviation} />
                  <ResultMetric label="Sample variance" value={result.sample_variance} />
                  <ResultMetric label="Sample standard deviation" value={result.sample_standard_deviation} />
                </div>
              ) : analysis === "correlation" ? (
                <div className="academic-results-grid academic-results-grid-three">
                  <ResultMetric label="Paired observations" value={result.observation_count} />
                  <ResultMetric label="Pearson correlation (r)" value={result.correlation_coefficient} />
                  <ResultMetric label="Sample covariance" value={result.covariance} />
                </div>
              ) : (
                <>
                  <div className="academic-results-grid academic-results-grid-three">
                    <ResultMetric label="Paired observations" value={result.observation_count} />
                    <ResultMetric label="Intercept" value={result.intercept} />
                    <ResultMetric label="Slope" value={result.slope} />
                    <ResultMetric label="Correlation (r)" value={result.correlation_coefficient} />
                    <ResultMetric label="R-squared" value={result.r_squared} />
                    <ResultMetric label="Residual standard error" value={result.residual_standard_error} />
                  </div>
                  <details className="academic-detail-output"><summary>Inspect fitted values and residuals</summary><pre>{JSON.stringify({ fitted_values: result.fitted_values, residuals: result.residuals, residual_sum_of_squares: result.residual_sum_of_squares }, null, 2)}</pre></details>
                </>
              )}
              <p className="academic-result-footnote">Outputs are returned by the server-side Decimal calculation engine. No automatic rounding is applied to the stored result strings; the display formats numbers for readability.</p>
              <div className="academic-project-actions">
                <button type="button" onClick={saveCalculationSnapshot} disabled={!authUser || snapshotBusy}>
                  {snapshotBusy ? "Saving immutable run…" : "Save reproducibility record"}
                </button>
                {!authUser ? <span>Sign in to preserve this run in your private research history.</span> : null}
              </div>
              {snapshotNotice ? <p className="academic-account-notice" role="status">{snapshotNotice}</p> : null}
              {replayNotice ? <p className="academic-account-notice" role="status">{replayNotice}</p> : null}
              {activeProjectId && calculationRuns.length > 0 ? (
                <div className="academic-run-history">
                  <h3>Immutable calculation history</h3>
                  <div className="academic-run-history-list">
                    {calculationRuns.map((run) => (
                      <article key={run.id} className="academic-run-history-item">
                        <div><strong>{run.calculation_key}</strong><span>Method {run.method_version} · Engine {run.engine_version}</span><span>{run.verification?.status === "server_verified" ? "Result confirmed by TEI when saved" : "As submitted, not confirmed by TEI"}</span></div>
                        <time dateTime={run.created_at}>{new Date(run.created_at).toLocaleString()}</time>
                        <details><summary>Integrity fingerprints</summary><code>Input SHA-256: {run.input_sha256}</code><code>Result SHA-256: {run.result_sha256}</code></details>
                        <button type="button" onClick={() => replayCalculationRun(run.id)} disabled={replayBusyId !== null}>
                          {replayBusyId === run.id ? "Replaying…" : "Replay & verify"}
                        </button>
                      </article>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>
          ) : (
            <section className="academic-empty-state"><div><FlaskConical size={20} /></div><strong>Your results will appear here</strong><p>Provide the source reference, sample definition and observations, then run a method to see the calculation output and methodology version.</p></section>
          )}

          <section className="academic-next-steps">
            <div><ShieldCheck size={16} /><strong>Research reproducibility checklist</strong></div>
            <ul><li>Record the source and access date in your research document.</li><li>Define units, frequency, sample period and treatment of missing observations.</li><li>Keep paired series in the same observation order and document exclusions.</li><li>Report methodology version and statistical limitations alongside results.</li></ul>
          </section>
          <footer className="page-footer"><span>© 2026 Tanzania Equity Intelligence</span><span><ShieldCheck size={13} /> Transparent methods · Traceable inputs · Reproducible outputs</span><Link href="/">Overview</Link></footer>
        </div>
      </section>
    </main>
  );
}
