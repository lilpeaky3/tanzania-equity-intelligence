"use client";

import Link from "next/link";
import {
  Activity,
  ArrowLeft,
  Building2,
  FileCheck2,
  FileText,
  Landmark,
  Layers3,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { demoIssuerReportAdapter } from "../demo-adapter";
import type { IssuerReport, ManualCorrection } from "../types";
import { getValidationIssues } from "../validation";
import { DocumentIntake } from "./document-intake";
import { ReviewStatus } from "./review-status";
import { StatementReview } from "./statement-review";

const reports = demoIssuerReportAdapter.listReports();
const issuers = Array.from(
  new Map(reports.map((report) => [report.issuerId, report.issuerName])),
  ([id, name]) => ({ id, name }),
);

function ReportSelectors({
  report,
  onIssuerChange,
  onPeriodChange,
}: {
  report: IssuerReport;
  onIssuerChange: (issuerId: string) => void;
  onPeriodChange: (reportId: string) => void;
}) {
  const periodOptions = reports.filter((item) => item.issuerId === report.issuerId);

  return (
    <section className="report-selector-panel" aria-label="Issuer and reporting period">
      <label>
        Issuer
        <select
          value={report.issuerId}
          onChange={(event) => onIssuerChange(event.target.value)}
        >
          {issuers.map((issuer) => (
            <option value={issuer.id} key={issuer.id}>{issuer.name}</option>
          ))}
        </select>
      </label>
      <label>
        Reporting period
        <select
          value={report.id}
          onChange={(event) => onPeriodChange(event.target.value)}
        >
          {periodOptions.map((option) => (
            <option value={option.id} key={option.id}>
              {option.periodType === "annual" ? "Annual · " : "Interim · "}
              {option.periodLabel}
            </option>
          ))}
        </select>
      </label>
      <span className="selector-note"><Layers3 size={14} aria-hidden="true" /> Demonstration records</span>
    </section>
  );
}

function ReportMetadata({ report }: { report: IssuerReport }) {
  return (
    <section className="report-panel metadata-panel" aria-labelledby="metadata-title">
      <div className="panel-heading">
        <div>
          <span className="report-eyebrow">REPORT METADATA</span>
          <h2 id="metadata-title">Source document</h2>
        </div>
        <FileText aria-hidden="true" size={19} />
      </div>
      <dl className="metadata-list">
        <div className="metadata-document">
          <dt>Document</dt>
          <dd>{report.document.name}</dd>
        </div>
        <div>
          <dt>Source organisation</dt>
          <dd>{report.document.sourceOrganization}</dd>
        </div>
        <div>
          <dt>Publication date</dt>
          <dd>{report.document.publicationDate}</dd>
        </div>
        <div>
          <dt>Reporting period</dt>
          <dd>{report.periodLabel}</dd>
        </div>
        <div>
          <dt>Document reference</dt>
          <dd><code>{report.document.sourceReference}</code></dd>
        </div>
        <div>
          <dt>Pages</dt>
          <dd>{report.document.pageCount}</dd>
        </div>
        <div>
          <dt>Currency / unit</dt>
          <dd>{report.currency} · {report.unit}</dd>
        </div>
        <div>
          <dt>Evidence storage</dt>
          <dd><span className="demo-only-tag">Demo record · not stored</span></dd>
        </div>
      </dl>
    </section>
  );
}

export function IssuerReportWorkspace() {
  const [reportId, setReportId] = useState(reports[0]?.id ?? "");
  const [correctionsByReport, setCorrectionsByReport] = useState<
    Record<string, Record<string, ManualCorrection>>
  >({});

  const report = reports.find((item) => item.id === reportId) ?? reports[0];
  if (!report) return null;

  const corrections = correctionsByReport[report.id] ?? {};
  const issues = getValidationIssues(report, corrections);

  function changeIssuer(issuerId: string) {
    const firstReport = reports.find((item) => item.issuerId === issuerId);
    if (firstReport) setReportId(firstReport.id);
  }

  function saveCorrection(lineId: string, correction: ManualCorrection) {
    setCorrectionsByReport((current) => ({
      ...current,
      [report.id]: {
        ...current[report.id],
        [lineId]: correction,
      },
    }));
  }

  return (
    <div className="issuer-report-workspace">
      <a className="skip-to-report" href="#issuer-report-content">Skip to report workspace</a>
      <aside className="report-sidebar">
        <Link className="report-brand" href="/" aria-label="TEI home">
          <span className="report-brand-mark" aria-hidden="true">
            <i /><i /><i />
          </span>
          <span><strong>TEI</strong><small>TANZANIA EQUITY INTELLIGENCE</small></span>
        </Link>
        <div className="report-workspace-switcher">
          <Landmark size={17} aria-hidden="true" />
          <span><strong>Research workspace</strong><small>Academic edition</small></span>
        </div>
        <nav className="report-primary-nav" aria-label="Primary navigation">
          <span className="report-nav-label">WORKSPACE</span>
          <Link className="report-nav-item" href="/">
            <Activity size={17} aria-hidden="true" /><span>Overview</span>
          </Link>
          <Link
            className="report-nav-item active"
            href="/issuer-reports"
            aria-current="page"
          >
            <Building2 size={17} aria-hidden="true" /><span>Issuer reports</span>
          </Link>
        </nav>
        <div className="report-sidebar-footer">
          <ShieldCheck size={17} aria-hidden="true" />
          <span><strong>Evidence first</strong><small>Traceable research data</small></span>
        </div>
      </aside>

      <main className="report-main" id="issuer-report-content">
        <header className="report-topbar">
          <div className="report-breadcrumb">
            <Link href="/">Workspace overview</Link>
            <span aria-hidden="true">/</span>
            <strong>Issuer reports</strong>
          </div>
          <div className="report-topbar-status">
            <span className="guest-indicator">Guest workspace</span>
          </div>
        </header>

        <div className="report-content">
          <header className="report-page-heading">
            <div>
              <span className="report-eyebrow"><span className="eyebrow-line" /> ISSUER RESEARCH</span>
              <h1>Financial report workspace</h1>
              <p>Review source documents, extraction candidates and statement evidence.</p>
            </div>
            <Link className="back-overview-link" href="/">
              <ArrowLeft size={15} aria-hidden="true" /> Overview
            </Link>
          </header>

          <div className="report-demo-banner" role="note">
            <span className="demo-banner-icon"><FileCheck2 size={17} aria-hidden="true" /></span>
            <div>
              <strong>Demonstration workspace · fictional issuer and figures</strong>
              <span>
                All names and amounts below are invented interface examples, not verified
                Tanzanian market data. Edits are temporary in-memory drafts only.
              </span>
            </div>
            <span className="demo-badge">DEMO DATA</span>
          </div>

          <ReportSelectors
            report={report}
            onIssuerChange={changeIssuer}
            onPeriodChange={setReportId}
          />

          <section className="report-summary-grid" aria-label="Selected report overview">
            <article className="report-summary-card">
              <span>SELECTED ISSUER</span>
              <strong>{report.issuerName}</strong>
              <small>Fictional demonstration entity</small>
            </article>
            <article className="report-summary-card">
              <span>REPORTING PERIOD</span>
              <strong>{report.periodLabel}</strong>
              <small>{report.periodType === "annual" ? "Annual report" : "Interim report"}</small>
            </article>
            <article className="report-summary-card">
              <span>REVIEW STATUS</span>
              <strong className="summary-status"><i /> Pending review</strong>
              <small>No approved observations</small>
            </article>
          </section>

          <div className="report-detail-grid">
            <ReportMetadata report={report} />
            <DocumentIntake key={report.id} report={report} />
          </div>

          <ReviewStatus report={report} issues={issues} />

          <StatementReview
            key={report.id}
            report={report}
            corrections={corrections}
            issues={issues}
            onSaveCorrection={saveCorrection}
          />

          <footer className="report-footer">
            <span>TEI · Issuer report workspace</span>
            <span><ShieldCheck size={14} aria-hidden="true" /> Source-linked · Review required · Demo only</span>
          </footer>
        </div>
      </main>
    </div>
  );
}
