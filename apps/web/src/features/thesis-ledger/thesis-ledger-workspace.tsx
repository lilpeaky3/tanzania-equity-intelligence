"use client";

import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  BookOpenText,
  Building2,
  CheckCircle2,
  Clock3,
  FileDown,
  History,
  Landmark,
  Plus,
  Scale,
  ShieldCheck,
  Target,
  XCircle,
} from "lucide-react";
import { useCallback, useMemo, useState, useSyncExternalStore, type SetStateAction } from "react";
import { SAMPLE_DATA } from "@/config/sample-data";
import { DEMO_THESES } from "./demo-data";
import { calculateLedgerMetrics, canRevisePrediction } from "./ledger";
import { validateEvidence, validatePrediction, validateThesisDraft } from "./validation";
import type {
  DecisionType,
  EvidenceClassification,
  EvidenceReliability,
  InvestmentThesis,
  LedgerDraft,
  PredictionDirection,
  PredictionOutcome,
  ThesisEvidence,
  ThesisPrediction,
  ThesisStatus,
} from "./types";

const STORAGE_KEY = "tei.thesis-ledger.demo.v1";

const EMPTY_DRAFT: LedgerDraft = {
  companyId: "",
  instrument: "",
  currency: "TZS",
  title: "",
  bullCase: "",
  bearCase: "",
  rationale: "",
  horizon: "",
  assumptions: "",
  risksAndCatalysts: "",
  status: "Draft",
  author: "",
};

function nowIso(): string {
  return new Date().toISOString();
}

function id(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isInvestmentThesis(value: unknown): value is InvestmentThesis {
  if (!isRecord(value)) return false;
  const stringFields = [
    "id", "companyId", "instrument", "currency", "title", "bullCase",
    "bearCase", "rationale", "horizon", "status", "author", "createdAt", "updatedAt",
  ];
  if (!stringFields.every((field) => typeof value[field] === "string")) return false;
  const arrayFields = [
    "assumptions", "risksAndCatalysts", "evidence", "predictions", "decisions", "revisions",
  ];
  if (!arrayFields.every((field) => Array.isArray(value[field]))) return false;
  return (
    value.synthetic === true &&
    (value.evidence as unknown[]).every(isRecord) &&
    (value.predictions as unknown[]).every(isRecord) &&
    (value.decisions as unknown[]).every(isRecord) &&
    (value.revisions as unknown[]).every(isRecord)
  );
}

let memorySnapshot: string | null = null;

function getThesisSnapshot(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored !== null) {
      memorySnapshot = stored;
      return stored;
    }
  } catch {
    // Fall back to the in-memory snapshot when browser storage is unavailable.
  }
  return memorySnapshot;
}

function getServerThesisSnapshot(): null {
  return null;
}

function subscribeToThesisStorage(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener("storage", onChange);
  window.addEventListener("tei-thesis-ledger-storage", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("tei-thesis-ledger-storage", onChange);
  };
}

const STARTING_THESES: InvestmentThesis[] = SAMPLE_DATA ? DEMO_THESES : [];
const isDemo = (thesis: InvestmentThesis) => DEMO_THESES.some((demo) => demo.id === thesis.id);

function parseThesisSnapshot(snapshot: string | null): InvestmentThesis[] {
  if (!snapshot) return STARTING_THESES;
  try {
    const parsed: unknown = JSON.parse(snapshot);
    return Array.isArray(parsed) && parsed.every(isInvestmentThesis)
      ? (SAMPLE_DATA ? parsed : parsed.filter((thesis) => !isDemo(thesis)))
      : STARTING_THESES;
  } catch {
    return STARTING_THESES;
  }
}

/** With sample data off, saved demonstration theses are kept out of sight, not lost. */
function hiddenDemos(snapshot: string | null): InvestmentThesis[] {
  if (SAMPLE_DATA || !snapshot) return [];
  try {
    const parsed: unknown = JSON.parse(snapshot);
    return Array.isArray(parsed) && parsed.every(isInvestmentThesis) ? parsed.filter(isDemo) : [];
  } catch {
    return [];
  }
}

function updateThesisStore(
  updater: SetStateAction<InvestmentThesis[]>,
): void {
  const current = parseThesisSnapshot(getThesisSnapshot());
  const next = typeof updater === "function" ? updater(current) : updater;
  memorySnapshot = JSON.stringify([...next, ...hiddenDemos(getThesisSnapshot())]);
  try {
    window.localStorage.setItem(STORAGE_KEY, memorySnapshot);
  } catch {
    // The in-memory snapshot keeps this browser session usable.
  }
  window.dispatchEvent(new Event("tei-thesis-ledger-storage"));
}
export function ThesisLedgerWorkspace() {
  const snapshot = useSyncExternalStore(
    subscribeToThesisStorage,
    getThesisSnapshot,
    getServerThesisSnapshot,
  );
  const theses = useMemo(() => parseThesisSnapshot(snapshot), [snapshot]);
  const setTheses = useCallback(
    (updater: SetStateAction<InvestmentThesis[]>) => updateThesisStore(updater),
    [],
  );
  const [selectedId, setSelectedId] = useState("");
  const activeThesisId = theses.some((item) => item.id === selectedId)
    ? selectedId
    : theses[0]?.id ?? "";
  const [activeTab, setActiveTab] = useState<"thesis" | "evidence" | "predictions" | "history">("thesis");
  const [draftOpen, setDraftOpen] = useState(false);
  const [draft, setDraft] = useState<LedgerDraft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<string[]>([]);

  const thesis = theses.find((item) => item.id === activeThesisId) ?? theses[0];
  const metrics = useMemo(() => calculateLedgerMetrics(theses), [theses]);

  function updateSelected(updater: (current: InvestmentThesis) => InvestmentThesis) {
    setTheses((current) =>
      current.map((item) => (item.id === activeThesisId ? updater(item) : item)),
    );
  }

  function submitThesis(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateThesisDraft(draft);
    setErrors(result.errors);
    if (!result.valid) return;
    const timestamp = nowIso();
    const next: InvestmentThesis = {
      id: id("thesis"),
      companyId: draft.companyId.trim(),
      instrument: draft.instrument.trim(),
      currency: draft.currency,
      title: draft.title.trim(),
      bullCase: draft.bullCase.trim(),
      bearCase: draft.bearCase.trim(),
      rationale: draft.rationale.trim(),
      horizon: draft.horizon.trim(),
      assumptions: draft.assumptions
        .split("\n")
        .map((value) => value.trim())
        .filter(Boolean),
      risksAndCatalysts: draft.risksAndCatalysts
        .split("\n")
        .map((value) => value.trim())
        .filter(Boolean),
      status: draft.status,
      author: draft.author.trim(),
      createdAt: timestamp,
      updatedAt: timestamp,
      synthetic: true,
      evidence: [],
      predictions: [],
      decisions: [],
      revisions: [],
    };
    setTheses((current) => [next, ...current]);
    setSelectedId(next.id);
    setDraft(EMPTY_DRAFT);
    setDraftOpen(false);
    setErrors([]);
  }

  function addEvidence(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      description: String(form.get("description") ?? ""),
      sourceName: String(form.get("sourceName") ?? ""),
      sourceUrl: String(form.get("sourceUrl") ?? ""),
      sourceReference: String(form.get("sourceReference") ?? ""),
      classification: String(form.get("classification") ?? ""),
      commentary: String(form.get("commentary") ?? ""),
    };
    const result = validateEvidence(input);
    setErrors(result.errors);
    if (!result.valid || !thesis) return;
    const evidence: ThesisEvidence = {
      id: id("evidence"),
      description: input.description.trim(),
      sourceName: input.sourceName.trim(),
      sourceUrl: input.sourceUrl.trim(),
      sourceReference: input.sourceReference.trim(),
      publicationDate: String(form.get("publicationDate") ?? ""),
      retrievedAt: String(form.get("retrievedAt") ?? ""),
      observationDate: String(form.get("observationDate") ?? ""),
      classification: input.classification as EvidenceClassification,
      reliability: String(form.get("reliability") ?? "Unverified") as EvidenceReliability,
      metricReference: String(form.get("metricReference") ?? ""),
      commentary: input.commentary.trim(),
      addedBy: thesis.author,
      addedAt: nowIso(),
      synthetic: true,
    };
    updateSelected((current) => ({
      ...current,
      evidence: [...current.evidence, evidence],
      updatedAt: nowIso(),
    }));
    event.currentTarget.reset();
  }

  function addPrediction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      statement: String(form.get("statement") ?? ""),
      metric: String(form.get("metric") ?? ""),
      unit: String(form.get("unit") ?? ""),
      targetValue: String(form.get("targetValue") ?? ""),
      evaluationDate: String(form.get("evaluationDate") ?? ""),
    };
    const result = validatePrediction(input);
    setErrors(result.errors);
    if (!result.valid || !thesis) return;
    const prediction: ThesisPrediction = {
      id: id("prediction"),
      statement: input.statement.trim(),
      metric: input.metric.trim(),
      unit: input.unit.trim(),
      currency: thesis.currency,
      baselineValue: String(form.get("baselineValue") ?? ""),
      targetValue: input.targetValue.trim(),
      direction: String(form.get("direction") ?? "Above") as PredictionDirection,
      evaluationDate: input.evaluationDate,
      evidenceIds: form
        .getAll("evidenceIds")
        .map((value) => String(value)),
      author: thesis.author,
      registeredAt: nowIso(),
      outcome: "Pending",
      outcomeValue: "",
      outcomeEvaluatedAt: "",
      outcomeCommentary: "",
      synthetic: true,
      revisions: [],
    };
    updateSelected((current) => ({
      ...current,
      predictions: [...current.predictions, prediction],
      updatedAt: nowIso(),
    }));
    event.currentTarget.reset();
  }

  function revisePrediction(predictionId: string) {
    if (!thesis) return;
    const prediction = thesis.predictions.find((item) => item.id === predictionId);
    if (!prediction || !canRevisePrediction(prediction, thesis.author)) return;
    const reason = window.prompt("Revision reason");
    if (!reason?.trim()) return;
    const targetValue = window.prompt("New target or threshold", prediction.targetValue);
    if (!targetValue?.trim()) return;
    updateSelected((current) => ({
      ...current,
      predictions: current.predictions.map((item) => {
        if (item.id !== predictionId) return item;
        const snapshot = { ...item };
        delete (snapshot as Partial<ThesisPrediction>).revisions;
        return {
          ...item,
          targetValue: targetValue.trim(),
          revisions: [
            ...item.revisions,
            {
              id: id("prediction-revision"),
              revisionNumber: item.revisions.length + 1,
              changedAt: nowIso(),
              reason: reason.trim(),
              snapshot,
            },
          ],
        };
      }),
      updatedAt: nowIso(),
    }));
  }

  function evaluatePrediction(predictionId: string) {
    if (!thesis) return;
    const prediction = thesis.predictions.find((item) => item.id === predictionId);
    if (!prediction || prediction.outcome !== "Pending") return;
    const today = new Date().toISOString().slice(0, 10);
    if (today < prediction.evaluationDate) {
      setErrors(["Outcome evaluation cannot occur before the prediction evaluation date."]);
      return;
    }
    const outcome = window.prompt(
      "Outcome (Confirmed, Partially Confirmed, Rejected, Unresolved)",
      "Confirmed",
    ) as PredictionOutcome | null;
    if (!outcome || !["Confirmed", "Partially Confirmed", "Rejected", "Unresolved"].includes(outcome)) return;
    const value = window.prompt("Observed outcome value", "") ?? "";
    const commentary = window.prompt("Outcome commentary", "") ?? "";
    updateSelected((current) => ({
      ...current,
      predictions: current.predictions.map((item) =>
        item.id === predictionId
          ? {
              ...item,
              outcome,
              outcomeValue: value,
              outcomeEvaluatedAt: nowIso(),
              outcomeCommentary: commentary,
            }
          : item,
      ),
      updatedAt: nowIso(),
    }));
  }

  function addDecision(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!thesis) return;
    const form = new FormData(event.currentTarget);
    const explanation = String(form.get("explanation") ?? "").trim();
    const evidenceIds = form.getAll("evidenceIds").map((value) => String(value));
    if (!explanation) {
      setErrors(["Decision explanation is required."]);
      return;
    }
    if (!evidenceIds.length) {
      setErrors(["A decision requires at least one supporting evidence reference."]);
      return;
    }
    const decision = String(form.get("decision") ?? "Maintain thesis") as DecisionType;
    updateSelected((current) => ({
      ...current,
      status:
        decision === "Invalidate thesis"
          ? "Invalidated"
          : decision === "Close thesis"
            ? "Closed"
            : decision === "Weaken thesis"
              ? "Under Review"
              : current.status,
      decisions: [
        ...current.decisions,
        {
          id: id("decision"),
          decision,
          decidedAt: nowIso(),
          explanation,
          evidenceIds,
          actor: current.author,
          synthetic: true,
        },
      ],
      updatedAt: nowIso(),
    }));
    setErrors([]);
    event.currentTarget.reset();
  }

  if (!thesis) return null;

  return (
    <div className="thesis-workspace">
      <a className="skip-to-thesis" href="#thesis-content">Skip to thesis ledger</a>
      <aside className="thesis-sidebar">
        <Link className="thesis-brand" href="/" aria-label="TEI home">
          <span className="thesis-brand-mark" aria-hidden="true"><i /><i /><i /></span>
          <span><strong>TEI</strong><small>TANZANIA EQUITY INTELLIGENCE</small></span>
        </Link>
        <div className="thesis-switcher">
          <Landmark size={17} aria-hidden="true" />
          <span><strong>Research workspace</strong><small>Academic edition</small></span>
        </div>
        <nav className="thesis-nav" aria-label="Primary navigation">
          <span className="thesis-nav-label">WORKSPACE</span>
          <Link className="thesis-nav-item" href="/"><Activity size={17} /><span>Overview</span></Link>
          <Link className="thesis-nav-item active" href="/thesis-ledger" aria-current="page">
            <BookOpenText size={17} /><span>Thesis ledger</span>
          </Link>
          <Link className="thesis-nav-item" href="/issuer-reports"><Building2 size={17} /><span>Issuer reports</span></Link>
        </nav>
        <div className="thesis-sidebar-footer">
          <ShieldCheck size={17} /><span><strong>Evidence first</strong><small>Traceable research data</small></span>
        </div>
      </aside>

      <main className="thesis-main" id="thesis-content">
        <header className="thesis-topbar">
          <div className="thesis-breadcrumb"><Link href="/">Workspace overview</Link><span>/</span><strong>Thesis ledger</strong></div>
          <div className="thesis-topbar-status"><span>{SAMPLE_DATA ? "Demo workspace" : "Saved in this browser"}</span></div>
        </header>

        <div className="thesis-content">
          <header className="thesis-page-heading">
            <div>
              <span className="thesis-eyebrow"><span /> DISCIPLINED RESEARCH</span>
              <h1>Investment thesis &amp; prediction ledger</h1>
              <p>Record judgment, evidence and outcome accountability without rewriting the past.</p>
            </div>
            <div className="heading-actions">
              <button className="secondary-button" type="button" onClick={() => window.print()}>
                <FileDown size={15} /> Print / export
              </button>
              <button className="primary-button" type="button" onClick={() => setDraftOpen(true)}>
                <Plus size={15} /> New thesis
              </button>
            </div>
          </header>

          {SAMPLE_DATA ? <div className="thesis-demo-banner" role="note">
            <ShieldCheck size={18} />
            <div><strong>Synthetic demonstration records</strong><span>No market prices, real filing claims or company figures are supplied. Browser changes are saved locally only.</span></div>
            <span className="demo-badge">DEMO DATA</span>
          </div> : null}

          {draftOpen ? (
            <section className="thesis-form-panel" aria-labelledby="new-thesis-title">
              <div className="panel-heading"><div><span>NEW RECORD</span><h2 id="new-thesis-title">Create investment thesis</h2></div></div>
              {errors.length ? <div className="form-errors" role="alert">{errors.map((error) => <div key={error}>{error}</div>)}</div> : null}
              <form className="thesis-form" onSubmit={submitThesis}>
                <label>Company / issuer<input value={draft.companyId} onChange={(event) => setDraft({ ...draft, companyId: event.target.value })} placeholder="e.g. DSE issuer code" /></label>
                <label>Instrument<input value={draft.instrument} onChange={(event) => setDraft({ ...draft, instrument: event.target.value })} placeholder="e.g. DSE:TBL" /></label>
                <label>Currency<input value={draft.currency} onChange={(event) => setDraft({ ...draft, currency: event.target.value.toUpperCase() })} maxLength={3} /></label>
                <label>Status<select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as ThesisStatus })}><option>Draft</option><option>Active</option><option>Under Review</option><option>Invalidated</option><option>Closed</option></select></label>
                <label className="wide">Thesis title<input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
                <label>Author<input value={draft.author} onChange={(event) => setDraft({ ...draft, author: event.target.value })} /></label>
                <label className="wide">Investment horizon<input value={draft.horizon} onChange={(event) => setDraft({ ...draft, horizon: event.target.value })} /></label>
                <label className="wide">Bull case<textarea value={draft.bullCase} onChange={(event) => setDraft({ ...draft, bullCase: event.target.value })} /></label>
                <label className="wide">Bear case<textarea value={draft.bearCase} onChange={(event) => setDraft({ ...draft, bearCase: event.target.value })} /></label>
                <label className="wide">Investment rationale<textarea value={draft.rationale} onChange={(event) => setDraft({ ...draft, rationale: event.target.value })} /></label>
                <label className="wide">Key assumptions (one per line)<textarea value={draft.assumptions} onChange={(event) => setDraft({ ...draft, assumptions: event.target.value })} /></label>
                <label className="wide">Risks and catalysts (one per line)<textarea value={draft.risksAndCatalysts} onChange={(event) => setDraft({ ...draft, risksAndCatalysts: event.target.value })} /></label>
                <div className="form-actions wide"><button type="button" className="secondary-button" onClick={() => { setDraftOpen(false); setErrors([]); }}>Cancel</button><button type="submit" className="primary-button">Create thesis</button></div>
              </form>
            </section>
          ) : null}

          <section className="ledger-metrics" aria-label="Accountability dashboard">
            <article><span>ACTIVE THESES</span><strong>{metrics.activeTheses}</strong><small><CheckCircle2 size={12} /> {metrics.underReview} under review</small></article>
            <article><span>PENDING PREDictions</span><strong>{metrics.pendingPredictions}</strong><small><Clock3 size={12} /> {metrics.evaluatedPredictions} evaluated</small></article>
            <article><span>PREDiction hit rate</span><strong>{metrics.hitRate === null ? "—" : `${(metrics.hitRate * 100).toFixed(1)}%`}</strong><small>Sample size: {metrics.sampleSize}</small></article>
            <article><span>EVIDENCE BALANCE</span><strong>{metrics.supportingEvidence}/{metrics.contradictingEvidence}</strong><small>Supporting / contradicting</small></article>
          </section>

          {thesis ? <>
          <section className="thesis-selector" aria-label="Select thesis">
            <label>Company thesis<select value={thesis.id} onChange={(event) => { setSelectedId(event.target.value); setErrors([]); }}>{theses.map((item) => <option key={item.id} value={item.id}>{item.companyId} · {item.title}</option>)}</select></label>
            <span className={`status-badge status-${thesis.status.toLowerCase().replace(" ", "-")}`}>{thesis.status}</span>
            <span className="version-label">Revision {thesis.revisions.length}</span>
          </section>

          <nav className="thesis-tabs" aria-label="Ledger sections">
            {([
              ["thesis", "Thesis card"],
              ["evidence", "Evidence ledger"],
              ["predictions", "Prediction register"],
              ["history", "Decision history"],
            ] as const).map(([key, label]) => (
              <button type="button" key={key} className={activeTab === key ? "active" : ""} aria-current={activeTab === key ? "page" : undefined} onClick={() => setActiveTab(key)}>{label}</button>
            ))}
          </nav>

          {errors.length ? <div className="form-errors" role="alert">{errors.map((error) => <div key={error}>{error}</div>)}</div> : null}

          {activeTab === "thesis" ? (
            <section className="thesis-card-grid" aria-label="Investment thesis">
              <article className="thesis-card thesis-card-wide">
                <div className="card-heading"><div><span>THESIS CARD</span><h2>{thesis.title}</h2></div><Scale size={19} /></div>
                <dl className="thesis-meta"><div><dt>Company / instrument</dt><dd>{thesis.companyId} · {thesis.instrument}</dd></div><div><dt>Currency</dt><dd>{thesis.currency}</dd></div><div><dt>Horizon</dt><dd>{thesis.horizon}</dd></div><div><dt>Author</dt><dd>{thesis.author}</dd></div></dl>
                <div className="rationale-block"><span>INVESTMENT RATIONALE</span><p>{thesis.rationale}</p></div>
              </article>
              <article className="thesis-card bull"><div className="card-heading"><div><span>BULL CASE</span><h2>Expected support</h2></div><Target size={19} /></div><p>{thesis.bullCase}</p></article>
              <article className="thesis-card bear"><div className="card-heading"><div><span>BEAR CASE</span><h2>Key challenge</h2></div><XCircle size={19} /></div><p>{thesis.bearCase}</p></article>
              <article className="thesis-card"><div className="card-heading"><div><span>ASSUMPTIONS</span><h2>Explicit monitoring inputs</h2></div></div><ul>{thesis.assumptions.map((item) => <li key={item}>{item}</li>)}</ul></article>
              <article className="thesis-card"><div className="card-heading"><div><span>RISKS &amp; CATALYSTS</span><h2>Invalidation triggers</h2></div></div><ul>{thesis.risksAndCatalysts.map((item) => <li key={item}>{item}</li>)}</ul></article>
            </section>
          ) : null}

          {activeTab === "evidence" ? (
            <section className="ledger-section" aria-labelledby="evidence-heading">
              <div className="section-heading"><div><span>EVIDENCE LEDGER</span><h2 id="evidence-heading">Source-linked observations</h2></div></div>
              <form className="ledger-form" onSubmit={addEvidence}>
                <label className="wide">Description<textarea name="description" required /></label>
                <label>Source name<input name="sourceName" required /></label>
                <label>Source URL<input name="sourceUrl" type="url" /></label>
                <label className="wide">Source reference / locator<input name="sourceReference" placeholder="Document title, page, filing section or archive reference" /></label>
                <label>Publication date<input name="publicationDate" type="date" /></label>
                <label>Retrieval date / time<input name="retrievedAt" type="datetime-local" /></label>
                <label>Observation date<input name="observationDate" type="date" /></label>
                <label>Classification<select name="classification"><option>Supporting</option><option>Contradicting</option><option>Neutral</option></select></label>
                <label>Reliability<select name="reliability"><option>Unverified</option><option>Corroborated</option><option>Verified</option><option>Disputed</option></select></label>
                <label className="wide">Metric or observation reference<input name="metricReference" /></label>
                <label className="wide">Analyst commentary<textarea name="commentary" required /></label>
                <div className="form-actions wide"><button className="primary-button" type="submit"><Plus size={15} /> Attach evidence</button></div>
              </form>
              <div className="evidence-table" role="table" aria-label="Evidence register">
                {thesis.evidence.map((item) => (
                  <article className="evidence-row" role="row" key={item.id}>
                    <div role="rowheader"><span className={`classification-${item.classification.toLowerCase()}`}>{item.classification}</span><strong>{item.description}</strong></div>
                    <dl><div><dt>Source</dt><dd>{item.sourceName}</dd></div><div><dt>Publication</dt><dd>{item.publicationDate || "Not supplied"}</dd></div><div><dt>Observed</dt><dd>{item.observationDate || "Not supplied"}</dd></div><div><dt>Retrieved</dt><dd>{item.retrievedAt || "Not supplied"}</dd></div><div><dt>Reliability</dt><dd>{item.reliability}</dd></div><div><dt>Reference</dt><dd>{item.sourceReference || item.sourceUrl || "Not supplied"}</dd></div></dl>
                    <p>{item.commentary}</p>
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          {activeTab === "predictions" ? (
            <section className="ledger-section" aria-labelledby="prediction-heading">
              <div className="section-heading"><div><span>PREDiction register</span><h2 id="prediction-heading">Measurable, pre-registered forecasts</h2></div></div>
              <form className="ledger-form" onSubmit={addPrediction}>
                <label className="wide">Prediction statement<input name="statement" required /></label>
                <label>Metric<input name="metric" required /></label>
                <label>Unit<input name="unit" required /></label>
                <label>Baseline value<input name="baselineValue" /></label>
                <label>Target / threshold<input name="targetValue" required /></label>
                <label>Direction<select name="direction"><option>Above</option><option>Below</option><option>Equals</option><option>Increases</option><option>Decreases</option></select></label>
                <label>Evaluation date<input name="evaluationDate" type="date" required /></label>
                <label className="wide">Supporting evidence<select name="evidenceIds" multiple>{thesis.evidence.map((item) => <option key={item.id} value={item.id}>{item.description}</option>)}</select></label>
                <div className="form-actions wide"><button className="primary-button" type="submit"><Plus size={15} /> Register prediction</button></div>
              </form>
              <div className="prediction-table">
                {thesis.predictions.map((prediction) => (
                  <article className="prediction-row" key={prediction.id}>
                    <div><span className={`outcome-${prediction.outcome.toLowerCase().replace(" ", "-")}`}>{prediction.outcome}</span><strong>{prediction.statement}</strong></div>
                    <dl><div><dt>Metric / unit</dt><dd>{prediction.metric} · {prediction.unit}</dd></div><div><dt>Baseline</dt><dd>{prediction.baselineValue || "Not supplied"}</dd></div><div><dt>Target</dt><dd>{prediction.targetValue}</dd></div><div><dt>Evaluation</dt><dd>{prediction.evaluationDate}</dd></div><div><dt>Registered</dt><dd>{new Date(prediction.registeredAt).toLocaleString()}</dd></div><div><dt>Outcome value</dt><dd>{prediction.outcomeValue || "Not supplied"}</dd></div></dl>
                    {prediction.revisions.length ? <details><summary>{prediction.revisions.length} auditable revision(s)</summary>{prediction.revisions.map((revision) => <p key={revision.id}>{revision.reason} · {new Date(revision.changedAt).toLocaleString()} · previous target: {revision.snapshot.targetValue}</p>)}</details> : null}
                    {prediction.outcomeCommentary ? <p className="outcome-commentary">{prediction.outcomeCommentary}</p> : null}
                    <div className="prediction-actions">
                      {prediction.outcome === "Pending" ? <button type="button" className="secondary-button" onClick={() => evaluatePrediction(prediction.id)}>Evaluate outcome</button> : null}
                      <button type="button" className="secondary-button" onClick={() => revisePrediction(prediction.id)}>Create revision</button>
                    </div>
                  </article>
                ))}
              </div>
              <div className="process-outcome-note"><ShieldCheck size={16} /><div><strong>Process quality is separate from outcome accuracy.</strong><span>A correct or lucky prediction does not prove sound analysis. Register evidence quality, reasoning and pre-registration integrity independently.</span></div></div>
            </section>
          ) : null}

          {activeTab === "history" ? (
            <section className="ledger-section" aria-labelledby="history-heading">
              <div className="section-heading"><div><span>DECISION HISTORY</span><h2 id="history-heading">Analyst revisions and accountability trail</h2></div></div>
              <form className="ledger-form" onSubmit={addDecision}>
                <label>Decision<select name="decision"><option>Maintain thesis</option><option>Strengthen thesis</option><option>Weaken thesis</option><option>Invalidate thesis</option><option>Close thesis</option></select></label>
                <label className="wide">Explanation<textarea name="explanation" required /></label>
                <label className="wide">Supporting evidence<select name="evidenceIds" multiple required>{thesis.evidence.map((item) => <option key={item.id} value={item.id}>{item.description}</option>)}</select></label>
                <div className="form-actions wide"><button className="primary-button" type="submit"><History size={15} /> Record decision</button></div>
              </form>
              <div className="decision-timeline">
                {thesis.decisions.map((decision) => (
                  <article key={decision.id}><span className="timeline-dot" /><div><span>{new Date(decision.decidedAt).toLocaleString()}</span><strong>{decision.decision}</strong><p>{decision.explanation}</p><small>Evidence references: {decision.evidenceIds.length}</small></div></article>
                ))}
              </div>
              {thesis.revisions.length ? <div className="revision-list"><h3>Thesis revisions</h3>{thesis.revisions.map((revision) => <p key={revision.id}>{revision.revisionNumber}. {revision.summary} · {revision.author} · {new Date(revision.changedAt).toLocaleString()}</p>)}</div> : null}
            </section>
          ) : null}

          </> : <p>No theses yet. Select “New thesis” to record your first one.</p>}

          <footer className="thesis-report-footer">
            <div><strong>Data-source and methodology disclosure</strong><p>{SAMPLE_DATA ? "Synthetic interface data only. " : ""}No source rights are assumed. Currency, source publication date and observation date remain distinct. This workspace does not provide market prices or investment recommendations.</p></div>
            <button type="button" className="secondary-button" onClick={() => window.print()}><ArrowLeft size={15} /> Print report</button>
          </footer>
        </div>
      </main>
    </div>
  );
}
