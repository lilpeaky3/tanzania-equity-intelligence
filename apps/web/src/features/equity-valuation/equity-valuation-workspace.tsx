"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore, type FormEvent, type MouseEvent as ReactMouseEvent } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Calculator,
  CheckCircle2,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { TEILineChart } from "@/components/tei-line-chart";
import {
  postReproducibleDcf,
  type ReproducibleDcfRequest,
  type ReproducibleDcfEnvelope,
} from "@/lib/calculation-api";
import {
  dcfPeriodChartData,
  indexedChartTimeLabel,
} from "@/features/valuation-studio/valuation-chart-data";
import type { Time } from "lightweight-charts";
import "./equity-valuation.css";
import { ModelValidationPanel } from "@/components/model-validation-panel";
import {
  getSpreadsheetValue,
  type SpreadsheetRecord,
} from "@/components/spreadsheet-import";
import {
  SerialNumberedInputTable,
  SpreadsheetImport,
} from "@/components/spreadsheet-import-component";
import {
  dcfRecommendationHandoff,
  saveRecommendationHandoff,
} from "@/features/recommendations/recommendation-handoff";

interface DcfPeriodResult {
  period: number;
  free_cash_flow: string;
  discount_factor: string;
  present_value: string;
}

export interface DcfResult {
  periods: DcfPeriodResult[];
  next_year_free_cash_flow: string;
  terminal_value: string;
  terminal_value_present_value: string;
  present_value_of_forecast_cash_flows: string;
  enterprise_value: string;
  net_debt: string;
  other_claims: string;
  non_operating_assets: string;
  equity_value: string;
  diluted_shares: string;
  value_per_share: string;
  wacc: string;
  terminal_growth_rate: string;
  method_version: string;
}

interface EquityValuationWorkspaceProps {
  embedded?: boolean;
  onCalculation?: (
    envelope: ReproducibleDcfEnvelope<DcfResult>,
    input: ReproducibleDcfRequest,
  ) => void;
}

function formatAmount(value: string, currency: string): string {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return value;
  return `${currency} ${new Intl.NumberFormat("en-TZ", {
    maximumFractionDigits: 2,
  }).format(amount)}`;
}

function formatRate(value: string): string {
  const rate = Number(value);
  return Number.isFinite(rate) ? `${(rate * 100).toFixed(2)}%` : value;
}

function formatFingerprint(value: string): string {
  return `${value.slice(0, 16)}…${value.slice(-8)}`;
}

export function EquityValuationWorkspace({ embedded = false, onCalculation }: EquityValuationWorkspaceProps = {}) {
  const WorkspaceRoot = embedded ? "section" : "main";
  const [forecastRows, setForecastRows] = useState<string[]>([]);
  const [wacc, setWacc] = useState("");
  const [growth, setGrowth] = useState("");
  const [netDebt, setNetDebt] = useState("");
  const [dilutedShares, setDilutedShares] = useState("");
  const [otherClaims, setOtherClaims] = useState("");
  const [nonOperatingAssets, setNonOperatingAssets] = useState("");
  const [valuationDate, setValuationDate] = useState("");
  const [currencyCode, setCurrencyCode] = useState("TZS");
  const [issuerCode, setIssuerCode] = useState("");
  const [securityCode, setSecurityCode] = useState("");
  const [sourceReferences, setSourceReferences] = useState("");
  const canLoadSample = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const [result, setResult] = useState<ReproducibleDcfEnvelope<DcfResult> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const chartCurrencyCode = result?.provenance.currency_code ?? currencyCode;
  const chartValueFormatter = useMemo(
    () => (value: number) => `${chartCurrencyCode} ${new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 2 }).format(value)}`,
    [chartCurrencyCode],
  );
  const chartTimeFormatter = useMemo(
    () => (time: Time) => indexedChartTimeLabel(time, [], "Year"),
    [],
  );
  const forecastCashFlowChart = useMemo(
    () => dcfPeriodChartData(result?.result.periods, "free_cash_flow"),
    [result],
  );
  const presentValueChart = useMemo(
    () => dcfPeriodChartData(result?.result.periods, "present_value"),
    [result],
  );

  function importForecasts(records: SpreadsheetRecord[]) {
    const values = records.map((record, index) => {
      const value = getSpreadsheetValue(record, [
        "forecast_free_cash_flow", "free_cash_flow", "fcff", "cash_flow",
      ]);
      if (!value) {
        throw new Error(`Row ${index + 1} needs a forecast_free_cash_flow column.`);
      }
      return value;
    });
    setForecastRows(values);
    setResult(null);
    setError(null);
  }

  function loadExampleData() {
    setIssuerCode("SAMPLE_CO");
    setSecurityCode("SAMPLE");
    setForecastRows(["12000000000", "13500000000", "15000000000"]);
    setWacc("0.12");
    setGrowth("0.03");
    setNetDebt("2500000000");
    setDilutedShares("100000000");
    setOtherClaims("0");
    setNonOperatingAssets("500000000");
    setValuationDate("2026-01-02");
    setCurrencyCode("TZS");
    setSourceReferences(
      "Illustrative sample inputs only — fictional values, not issuer or DSE data. Replace with verified sources.",
    );
    setResult(null);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setResult(null);

    const forecastFreeCashFlows = forecastRows.map((value) => value.trim());

    if (forecastFreeCashFlows.length === 0) {
      setError("Enter at least one forecast free cash flow.");
      return;
    }
    if (forecastFreeCashFlows.some((value) => !value)) {
      setError("Complete or remove every forecast cash-flow row before calculating.");
      return;
    }

    setIsLoading(true);
    try {
      const request: ReproducibleDcfRequest = {
        forecast_free_cash_flows: forecastFreeCashFlows,
        wacc,
        terminal_growth_rate: growth,
        net_debt: netDebt,
        diluted_shares: dilutedShares,
        other_claims: otherClaims,
        non_operating_assets: nonOperatingAssets,
        valuation_date: valuationDate,
        currency_code: currencyCode,
        source_references: sourceReferences.split(/\n|,/).map(value => value.trim()).filter(Boolean),
        ...(issuerCode.trim() ? { issuer_code: issuerCode.trim() } : {}),
        ...(securityCode.trim() ? { security_code: securityCode.trim() } : {}),
      };
      const response = await postReproducibleDcf<DcfResult>(request);
      setResult(response);
      onCalculation?.(response, request);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The valuation could not be completed. Check the assumptions and try again.",
      );
    } finally {
      setIsLoading(false);
    }
  }

  function updateForecastCell(rowIndex: number, _columnIndex: number, value: string) {
    setForecastRows((current) => {
      const next = [...current];
      while (next.length <= rowIndex) next.push("");
      next[rowIndex] = value;
      while (next.length && !next[next.length - 1].trim()) next.pop();
      return next;
    });
    setResult(null);
    setError(null);
  }

  function handoffToRecommendation(event: ReactMouseEvent<HTMLAnchorElement>) {
    if (!result) return;
    if (!/^[A-Z0-9._-]{1,32}$/.test(issuerCode.trim())) {
      event.preventDefault();
      setError("Enter a valid issuer code before passing the DCF output to recommendations.");
      return;
    }
    try {
      saveRecommendationHandoff(dcfRecommendationHandoff(result, issuerCode.trim(), securityCode.trim() || undefined));
    } catch {
      event.preventDefault();
      setError("Could not pass the DCF output to this browser session. Check browser storage permissions and try again.");
    }
  }

  return (
    <WorkspaceRoot
      className={`app-shell valuation-shell${embedded ? " valuation-shell-embedded" : ""}`}
      aria-label={embedded ? "DCF valuation workspace" : undefined}
    >
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="TEI home">
          <div className="brand-mark" aria-hidden="true"><span /><span /><span /></div>
          <span className="brand-copy">
            <strong>TEI</strong>
            <small>TANZANIA EQUITY INTELLIGENCE</small>
          </span>
        </Link>
        <div className="workspace-switcher">
          <div className="workspace-icon"><Calculator size={17} /></div>
          <div><strong>Equity valuation</strong><span>Reproducible model</span></div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Valuation navigation">
          <Link className="nav-item" href="/"><ArrowLeft size={17} /><span>Overview</span></Link>
          <Link className="nav-item active" href="/equity-valuation"><Calculator size={17} /><span>DCF valuation</span><span className="active-dot" /></Link>
          <Link className="nav-item" href="/equity-liquidity"><BarChart3 size={17} /><span>Liquidity diagnostics</span></Link>
          <Link className="nav-item" href="/portfolio-risk"><ShieldCheck size={17} /><span>Portfolio &amp; risk</span></Link>
        </nav>
        <div className="sidebar-bottom">
          <div className="integrity-mini">
            <div className="integrity-icon"><ShieldCheck size={17} /></div>
            <div><strong>Evidence first</strong><span>Traceable assumptions</span></div>
          </div>
          <div className="sidebar-foot"><span>TEI FOUNDATION</span><span>DEVELOPMENT</span></div>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><Link href="/">Workspace</Link><span className="crumb-separator">/</span><strong>Equity valuation</strong></div>
          <div className="topbar-actions"><div className="environment-pill"><span /> DEVELOPMENT</div><div className="avatar" aria-label="Guest workspace">G</div></div>
        </header>

        <div className="content valuation-content">
          <section className="valuation-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> VALUATION LABORATORY</div>
              <h1>Discounted cash flow <em>valuation.</em></h1>
              <p>Build an FCFF enterprise DCF using explicit assumptions, end-year discounting and a Gordon-growth terminal value.</p>
            </div>
            <div className="valuation-version"><span>MODEL VERSION</span><strong>FCFF DCF · 1.0.0</strong><small>Stateless calculation</small></div>
          </section>

          <section className="valuation-integrity" aria-label="Data integrity notice">
            <LockKeyhole size={18} />
            <div><strong>Caller-supplied assumptions only</strong><span>TEI does not fetch or infer issuer cash flows, market prices, WACC, growth rates or share counts. Use values from sources you have verified and record their provenance separately.</span></div>
          </section>

          <div className="valuation-layout">
            <section className="valuation-panel">
              <div className="valuation-panel-heading">
                <div><span className="valuation-overline">MODEL INPUTS</span><h2>Valuation assumptions</h2><p>Rates are decimal fractions: enter 0.12 for 12%.</p></div>
                <div className="valuation-input-actions"><button type="button" disabled={!canLoadSample} onClick={loadExampleData}>Use sample values</button><Calculator size={19} /></div>
              </div>
              <p className="valuation-sample-note">Sample inputs are fictional training values, available to everyone. They are not DSE data or issuer evidence; replace them with verified figures before use.</p>

              <form className="valuation-form" onSubmit={handleSubmit}>
                <label className="valuation-field">
                  <span>Issuer code</span>
                  <input value={issuerCode} onChange={(event) => setIssuerCode(event.target.value.toUpperCase())} placeholder="e.g. TBL" pattern="[A-Z0-9._-]{1,32}" required />
                  <small>Used to match this valuation to issuer evidence in recommendations</small>
                </label>
                <label className="valuation-field">
                  <span>Security code (optional)</span>
                  <input value={securityCode} onChange={(event) => setSecurityCode(event.target.value.toUpperCase())} placeholder="DSE ticker / security identifier" pattern="[A-Z0-9._-]{1,32}" />
                </label>
                <div className="valuation-field-wide">
                  <SerialNumberedInputTable
                    label="Forecast cash-flow input rows"
                    headers={["FCFF"]}
                    rows={forecastRows.map((value) => [value])}
                    onCellChange={updateForecastCell}
                  />
                  <small className="valuation-input-hint">Enter one end-year forecast cash flow per row. The final forecast FCFF must be positive.</small>
                </div>
                <div className="valuation-field-wide">
                  <SpreadsheetImport
                    title="Import forecast free cash flows"
                    instructions="CSV or XLSX column: forecast_free_cash_flow (aliases: free_cash_flow, fcff)."
                    onImport={importForecasts}
                  />
                </div>

                <label className="valuation-field">
                  <span>WACC</span>
                  <input inputMode="decimal" value={wacc} onChange={(event) => setWacc(event.target.value)} placeholder="0.12" required />
                  <small>Weighted average cost of capital</small>
                </label>
                <label className="valuation-field">
                  <span>Terminal growth rate</span>
                  <input inputMode="decimal" value={growth} onChange={(event) => setGrowth(event.target.value)} placeholder="0.03" required />
                  <small>Must be below WACC</small>
                </label>
                <label className="valuation-field">
                  <span>Net debt</span>
                  <input inputMode="decimal" value={netDebt} onChange={(event) => setNetDebt(event.target.value)} required />
                  <small>Debt less cash; negative means net cash</small>
                </label>
                <label className="valuation-field">
                  <span>Diluted shares</span>
                  <input inputMode="decimal" value={dilutedShares} onChange={(event) => setDilutedShares(event.target.value)} placeholder="e.g. 250000000" required />
                  <small>Use a consistent post-action basis</small>
                </label>
                <label className="valuation-field">
                  <span>Other claims</span>
                  <input inputMode="decimal" value={otherClaims} onChange={(event) => setOtherClaims(event.target.value)} required />
                  <small>Optional claims that reduce equity value</small>
                </label>
                <label className="valuation-field">
                  <span>Non-operating assets</span>
                  <input inputMode="decimal" value={nonOperatingAssets} onChange={(event) => setNonOperatingAssets(event.target.value)} required />
                  <small>Assets added to equity value</small>
                </label>
                <label className="valuation-field">
                  <span>Valuation date</span>
                  <input type="date" value={valuationDate} onChange={(event) => setValuationDate(event.target.value)} required />
                  <small>Point-in-time valuation date</small>
                </label>
                <label className="valuation-field">
                  <span>Currency</span>
                  <select value={currencyCode} onChange={(event) => setCurrencyCode(event.target.value)}>
                    <option value="TZS">TZS — Tanzanian shilling</option>
                    <option value="USD">USD — US dollar</option>
                    <option value="EUR">EUR — Euro</option>
                    <option value="KES">KES — Kenyan shilling</option>
                  </select>
                  <small>All monetary inputs must use this currency</small>
                </label>
                <label className="valuation-field valuation-field-wide">
                  <span>Input source references</span>
                  <textarea value={sourceReferences} onChange={(event) => setSourceReferences(event.target.value)} placeholder="Source URLs, approved observation IDs, or workbook/page references; one per line" required />
                </label>

                <div className="valuation-form-footer">
                  <p>Calculation only · no assumptions or results are saved to an account.</p>
                  <button type="submit" disabled={isLoading}>{isLoading ? "Calculating…" : "Run reproducible DCF"}</button>
                </div>
              </form>
              {error ? <div className="valuation-error" role="alert">{error}</div> : null}
            </section>

            <aside className="valuation-method-panel">
              <div className="valuation-panel-heading"><div><span className="valuation-overline">MODEL METHOD</span><h2>How the model works</h2></div><ShieldCheck size={19} /></div>
              <ol>
                <li><strong>Forecast FCFF</strong><span>Each cash flow is treated as an end-of-year amount.</span></li>
                <li><strong>Discount explicit years</strong><span>Period t is discounted by (1 + WACC) raised to t.</span></li>
                <li><strong>Terminal value</strong><span>Gordon growth is applied to the final forecast cash flow.</span></li>
                <li><strong>Bridge to equity</strong><span>Net debt and other claims are deducted; non-operating assets are added.</span></li>
                <li><strong>Per-share value</strong><span>Equity value is divided by diluted shares.</span></li>
              </ol>
              <div className="valuation-method-note"><CheckCircle2 size={15} /><span>Decimal-based calculation with deterministic input and result fingerprints.</span></div>
              <div className="valuation-limit-note">No mid-year convention, partial-year stub, forecast sourcing, or market-data retrieval is applied.</div>
            </aside>
          </div>

          {result ? (
            <section className="valuation-results" aria-live="polite">
              <ModelValidationPanel report={result.validation_report} />
              <div className="valuation-result-heading">
                <div><span className="valuation-overline">CALCULATION OUTPUT</span><h2>DCF result</h2><p>Valuation date {result.provenance.valuation_date} · {result.provenance.currency_code} · methodology {result.methodology_version}</p></div>
                <span className="valuation-success"><CheckCircle2 size={14} /> CALCULATED</span>
              </div>

              <div className="valuation-hero-value">
                <span>INDICATIVE INTRINSIC VALUE PER SHARE</span>
                <strong>{formatAmount(result.result.value_per_share, currencyCode)}</strong>
                <small>Model output from the assumptions entered above; not a market quote or investment recommendation.</small>
              </div>
              <div className="valuation-result-guidance">
                <span className="valuation-result-badge calculated"><CheckCircle2 size={14} /> MODEL ESTIMATE</span>
                <div><strong>What this means</strong><p>This is the modelled value per share from the forecast cash flows, discount rate and equity bridge entered above.</p></div>
                <div><strong>Suggested next step</strong><p>Review every input and source, then compare this estimate with a separately verified market price. It is not a market quote or investment recommendation.</p></div>
              </div>

              <div className="valuation-recommendation-handoff">
                <div>
                  <strong>Continue to Recommendation Center</strong>
                  <span>Carry this DCF value and its input/result fingerprints forward. Add a sourced current share price there before valuation can be scored.</span>
                </div>
                <Link href="/recommendations" onClick={handoffToRecommendation}>
                  Use DCF output <ArrowUpRight size={15} />
                </Link>
              </div>

              <div className="valuation-result-grid">
                <article><span>ENTERPRISE VALUE</span><strong>{formatAmount(result.result.enterprise_value, currencyCode)}</strong></article>
                <article><span>EQUITY VALUE</span><strong>{formatAmount(result.result.equity_value, currencyCode)}</strong></article>
                <article><span>PRESENT VALUE OF TERMINAL VALUE</span><strong>{formatAmount(result.result.terminal_value_present_value, currencyCode)}</strong></article>
                <article><span>PRESENT VALUE OF FORECASTS</span><strong>{formatAmount(result.result.present_value_of_forecast_cash_flows, currencyCode)}</strong></article>
                <article><span>WACC</span><strong>{formatRate(result.result.wacc)}</strong></article>
                <article><span>TERMINAL GROWTH</span><strong>{formatRate(result.result.terminal_growth_rate)}</strong></article>
              </div>

              <section className="valuation-chart-grid" aria-label="DCF forecast charts">
                <article className="valuation-chart-card">
                  <h3>Projected free cash flow by forecast year</h3>
                  <p>End-year FCFF from the calculated forecast periods. Values use {chartCurrencyCode}; negative cash flows remain negative.</p>
                  <TEILineChart
                    data={forecastCashFlowChart}
                    ariaLabel={`Projected end-year free cash flow by forecast year, in ${chartCurrencyCode}`}
                    colorMode="value"
                    valueFormatter={chartValueFormatter}
                    timeFormatter={chartTimeFormatter}
                    unavailableMessage="No valid projected free cash-flow periods were returned."
                  />
                </article>
                <article className="valuation-chart-card">
                  <h3>Present value of forecast cash flow</h3>
                  <p>Each period’s FCFF discounted by the reported WACC and end-year convention, in {chartCurrencyCode}.</p>
                  <TEILineChart
                    data={presentValueChart}
                    ariaLabel={`Present value of forecast free cash flow by forecast year, in ${chartCurrencyCode}`}
                    colorMode="value"
                    valueFormatter={chartValueFormatter}
                    timeFormatter={chartTimeFormatter}
                    unavailableMessage="No valid discounted cash-flow periods were returned."
                  />
                </article>
              </section>

              <div className="valuation-panel valuation-period-panel">
                <div className="valuation-panel-heading"><div><span className="valuation-overline">DISCOUNTED CASH FLOWS</span><h2>Forecast bridge</h2></div><span>{result.result.periods.length} explicit periods</span></div>
                <div className="valuation-table-scroll">
                  <table className="valuation-table">
                    <thead><tr><th>S/N</th><th>Period</th><th>FCFF</th><th>Discount factor</th><th>Present value</th></tr></thead>
                    <tbody>{result.result.periods.map((period) => (
                      <tr key={period.period}><th scope="row">{period.period}</th><td>Year {period.period}</td><td>{formatAmount(period.free_cash_flow, currencyCode)}</td><td>{period.discount_factor}</td><td>{formatAmount(period.present_value, currencyCode)}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>

              <div className="valuation-provenance">
                <div><span className="valuation-overline">REPRODUCIBILITY</span><h3>Calculation fingerprints</h3><p>These hashes identify the exact canonical input and result snapshots returned by the API.</p></div>
                <div className="valuation-hash-row"><span>INPUT SHA-256</span><code title={result.provenance.input_sha256}>{formatFingerprint(result.provenance.input_sha256)}</code></div>
                <div className="valuation-hash-row"><span>RESULT SHA-256</span><code title={result.provenance.result_sha256}>{formatFingerprint(result.provenance.result_sha256)}</code></div>
              </div>
            </section>
          ) : null}
        </div>
      </section>
    </WorkspaceRoot>
  );
}
