"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  ArrowLeft, Calculator, CheckCircle2, ShieldCheck,
  TrendingDown, Wallet,
} from "lucide-react";
import { postCalculation } from "@/lib/calculation-api";
import type { CalculationPath } from "@/lib/calculation-api";
import "./fixed-income.css";
import { ModelValidationPanel, type ModelValidationReport } from "@/components/model-validation-panel";
import {
  getSpreadsheetValue,
  type SpreadsheetRecord,
} from "@/components/spreadsheet-import";
import {
  SerialNumberedInputTable,
  SpreadsheetImport,
} from "@/components/spreadsheet-import-component";

type Mode = "price" | "ytm" | "risk" | "spread";
type CashFlow = { payment_date: string; amount: string };
type Result = Record<string, unknown> & { method_version?: string };

const conventions = ["ACT/365F", "ACT/360", "ACT/ACT ISDA", "30/360 US"];

function display(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return value.toLocaleString("en-TZ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return value == null ? "—" : String(value);
}
function percent(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? `${(n * 100).toFixed(4)}%` : display(value);
}
function label(value: string): string {
  return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function FixedIncomeWorkspace() {
  const [mode, setMode] = useState<Mode>("price");
  const [settlementDate, setSettlementDate] = useState("");
  const [convention, setConvention] = useState("ACT/365F");
  const [cashFlows, setCashFlows] = useState<CashFlow[]>([]);
  const [yieldRate, setYieldRate] = useState("0.12");
  const [dirtyPrice, setDirtyPrice] = useState("");
  const [referenceYield, setReferenceYield] = useState("0.10");
  const [creditSpread, setCreditSpread] = useState("0.02");
  const [result, setResult] = useState<Result | null>(null);
  const [validationReport, setValidationReport] = useState<ModelValidationReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  function updateCashFlowCell(index: number, columnIndex: number, value: string) {
    setResult(null);
    setValidationReport(null);
    setError(null);
    setCashFlows((current) => {
      const next = [...current];
      while (next.length <= index) next.push({ payment_date: "", amount: "" });
      next[index] = columnIndex === 0
        ? { ...next[index], payment_date: value }
        : { ...next[index], amount: value };
      while (next.length && !next[next.length - 1].payment_date && !next[next.length - 1].amount) next.pop();
      return next;
    });
  }

  function loadSampleData() {
    setSettlementDate("2026-01-02");
    setDirtyPrice("1000");
    setCashFlows([
      { payment_date: "2027-01-02", amount: "50" },
      { payment_date: "2028-01-02", amount: "1050" },
    ]);
    setResult(null);
    setValidationReport(null);
    setError(null);
  }

  function removeCashFlow(index: number) {
    setCashFlows((current) => current.filter((_, flowIndex) => flowIndex !== index));
    setResult(null);
    setValidationReport(null);
    setError(null);
  }

  function importCashFlows(records: SpreadsheetRecord[]) {
    const imported = records.map((record, index) => {
      const payment_date = getSpreadsheetValue(record, ["payment_date", "date", "cash_flow_date"]);
      const amount = getSpreadsheetValue(record, ["amount", "cash_flow", "payment_amount"]);
      if (!payment_date || !amount) {
        throw new Error(`Row ${index + 1} needs payment_date and amount columns.`);
      }
      return { payment_date, amount };
    });
    setCashFlows(imported);
    setResult(null);
    setValidationReport(null);
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setResult(null);
    setValidationReport(null);
    if (!cashFlows.length || cashFlows.some((flow) => !flow.payment_date || !flow.amount)) {
      setError("Enter complete payment dates and amounts for at least one cash-flow row.");
      return;
    }
    setLoading(true);
    try {
      const common = {
        settlement_date: settlementDate,
        convention,
        cash_flows: cashFlows.map((flow) => ({
          payment_date: flow.payment_date,
          amount: flow.amount,
        })),
      };
      let path: CalculationPath;
      let input: Record<string, unknown>;
      if (mode === "price") {
        path = "fixed-income/bond-price";
        input = { ...common, annual_effective_yield: yieldRate };
      } else if (mode === "ytm") {
        path = "fixed-income/ytm";
        input = { ...common, dirty_price: dirtyPrice };
      } else if (mode === "risk") {
        path = "fixed-income/risk-measures";
        input = { ...common, annual_effective_yield: yieldRate };
      } else {
        path = "fixed-income/credit-spread-risk";
        input = {
          ...common,
          reference_yield: referenceYield,
          credit_spread: creditSpread,
          scenarios: [
            { name: "Spread tightens 50 bps", spread_change: "-0.005" },
            { name: "Spread widens 50 bps", spread_change: "0.005" },
            { name: "Spread widens 100 bps", spread_change: "0.01" },
          ],
        };
      }
      const response = await postCalculation<Record<string, unknown>, Result>(path, input);
      setResult(response.result);
      setValidationReport(response.validation_report ?? null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The calculation failed. Check the cash flows and assumptions.");
    } finally {
      setLoading(false);
    }
  }

  const mainValue = result
    ? mode === "price" ? result.dirty_price
      : mode === "ytm" ? result.annual_effective_yield
        : mode === "risk" ? result.modified_duration
          : result.base_dirty_price
    : null;

  return (
    <main className="app-shell fixed-income-shell">
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="TEI home">
          <div className="brand-mark" aria-hidden="true"><span /><span /><span /></div>
          <span className="brand-copy"><strong>TEI</strong><small>TANZANIA EQUITY INTELLIGENCE</small></span>
        </Link>
        <div className="workspace-switcher">
          <div className="workspace-icon"><Wallet size={17} /></div>
          <div><strong>Bond calculation</strong><span>Bond valuation and risk</span></div>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Bond calculation navigation">
          <Link className="nav-item" href="/"><ArrowLeft size={17} /><span>Overview</span></Link>
          <Link className="nav-item active" href="/fixed-income"><Calculator size={17} /><span>Bond calculation</span><span className="active-dot" /></Link>
          <Link className="nav-item" href="/equity-valuation"><TrendingDown size={17} /><span>Equity valuation</span></Link>
        </nav>
        <div className="sidebar-bottom">
          <div className="integrity-mini"><div className="integrity-icon"><ShieldCheck size={17} /></div><div><strong>Evidence first</strong><span>Explicit cash flows only</span></div></div>
          <div className="sidebar-foot"><span>TEI FOUNDATION</span></div>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb"><Link href="/">Workspace</Link><span className="crumb-separator">/</span><strong>Bond calculation</strong></div>
          <div className="topbar-actions"><div className="avatar" aria-label="Guest workspace">G</div></div>
        </header>

        <div className="content fi-content">
          <section className="fi-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> TANZANIAN FIXED-INCOME ANALYSIS</div>
              <h1>Fixed income <em>laboratory.</em></h1>
              <p>Price explicit bond cash flows, solve annual-effective yield to maturity, measure duration and convexity, and stress credit spreads using a consistent day-count basis.</p>
            </div>
            <div className="fi-version"><span>CALCULATION ENGINE</span><strong>Decimal precision</strong><small>Method version returned per calculation</small></div>
          </section>

          <section className="fi-integrity">
            <ShieldCheck size={18} />
            <div><strong>No coupon schedule is inferred.</strong><span>Enter every payment and redemption cash flow with its actual date. Select the day-count convention explicitly. All amounts must use the same currency and price basis.</span></div>
          </section>

          <section className="fi-workspace">
            <div className="fi-panel">
              <div className="fi-panel-heading">
                <div><span className="fi-overline">ANALYSIS MODE</span><h2>Choose a bond calculation</h2></div>
                <Calculator size={19} />
              </div>
              <div className="fi-tabs" role="tablist" aria-label="Fixed income calculation">
                {([
                  ["price", "Bond price"],
                  ["ytm", "Yield to maturity"],
                  ["risk", "Duration & risk"],
                  ["spread", "Credit spread"],
                ] as const).map(([value, text]) => (
                  <button key={value} type="button" role="tab" aria-selected={mode === value} className={mode === value ? "fi-tab active" : "fi-tab"} onClick={() => { setMode(value); setResult(null); setError(null); }}>{text}</button>
                ))}
              </div>
              <form onSubmit={submit}>
                <div className="fi-form-grid">
                  <label><span>Settlement date</span><input type="date" value={settlementDate} onChange={(event) => setSettlementDate(event.target.value)} required /></label>
                  <label><span>Day-count convention</span><select value={convention} onChange={(event) => setConvention(event.target.value)}>{conventions.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
                  {mode === "price" || mode === "risk" ? (
                    <label><span>Annual effective yield (decimal)</span><input type="number" step="any" value={yieldRate} onChange={(event) => setYieldRate(event.target.value)} required /><small>Example: 0.12 means 12% per year.</small></label>
                  ) : null}
                  {mode === "ytm" ? (
                    <label><span>Observed dirty / invoice price</span><input type="number" step="any" value={dirtyPrice} onChange={(event) => setDirtyPrice(event.target.value)} required /><small>Must be in the same currency units as the cash flows.</small></label>
                  ) : null}
                  {mode === "spread" ? (
                    <>
                      <label><span>Reference yield (decimal)</span><input type="number" step="any" value={referenceYield} onChange={(event) => setReferenceYield(event.target.value)} required /></label>
                      <label><span>Initial credit spread (decimal)</span><input type="number" step="any" value={creditSpread} onChange={(event) => setCreditSpread(event.target.value)} required /></label>
                    </>
                  ) : null}
                </div>

                <div className="fi-cash-heading"><div><span className="fi-overline">CONTRACTUAL CASH FLOWS</span><h3>Payment schedule</h3><p>Dates must be strictly increasing and later than settlement.</p></div><span>{cashFlows.length} ROWS</span></div>
                <SpreadsheetImport
                  title="Import contractual cash flows"
                  instructions="CSV or XLSX columns: payment_date and amount, in the same currency."
                  onImport={importCashFlows}
                />
                <SerialNumberedInputTable
                  label="Contractual cash-flow inputs"
                  headers={["Payment date", "Amount"]}
                  columnTypes={["date", "number"]}
                  rows={cashFlows.map((flow) => [flow.payment_date, flow.amount])}
                  onCellChange={updateCashFlowCell}
                  onRemoveRow={removeCashFlow}
                />
                <div className="fi-actions">
                  <button className="fi-add" type="button" onClick={loadSampleData}>Load sample data</button>
                  <button className="fi-submit" type="submit" disabled={loading}>{loading ? "Calculating…" : "Run calculation"}</button>
                </div>
              </form>
              {error ? <div className="fi-error" role="alert">{error}</div> : null}
            </div>

            <aside className="fi-method-panel">
              <div className="fi-panel-heading"><div><span className="fi-overline">METHODOLOGY</span><h2>Model boundaries</h2></div><ShieldCheck size={19} /></div>
              <div className="fi-rule"><strong>Explicit cash-flow pricing</strong><span>Each future amount is discounted using the annual-effective yield and selected year fraction.</span></div>
              <div className="fi-rule"><strong>Bracketed YTM solver</strong><span>Bisection solves for a yield that reprices the supplied dirty price within a requested precision.</span></div>
              <div className="fi-rule"><strong>Duration, convexity and DV01</strong><span>Measures are calculated from discounted cash flows. DV01 is an exact one-basis-point repricing loss.</span></div>
              <div className="fi-rule"><strong>Credit spread risk</strong><span>Parallel spread shocks hold the reference yield constant. This isolates spread risk; it is not a default-probability or full yield-curve model.</span></div>
              <div className="fi-limit">No bond terms, coupon frequency, settlement conventions, market yields or security prices are automatically sourced or assumed.</div>
            </aside>
          </section>

          {result ? (
            <section className="fi-results" aria-live="polite">
              <ModelValidationPanel report={validationReport} />
              <div className="fi-result-heading"><div><span className="fi-overline">CALCULATION OUTPUT</span><h2>Results</h2><p>Method version {display(result.method_version)} · {convention}</p></div><span className="fi-success"><CheckCircle2 size={14} /> CALCULATED</span></div>
              <div className="fi-result-hero"><span>{mode === "price" ? "DIRTY / PRESENT VALUE" : mode === "ytm" ? "ANNUAL EFFECTIVE YTM" : mode === "risk" ? "MODIFIED DURATION" : "BASE DIRTY PRICE"}</span><strong>{mode === "ytm" ? percent(mainValue) : display(mainValue)}</strong><small>{mode === "risk" ? "Years; first-order price sensitivity per unit yield change" : "Calculated from the cash flows and conventions supplied above"}</small></div>
              <div className="fi-result-grid">
                {Object.entries(result).filter(([key, value]) => key !== "discounted_cash_flows" && key !== "scenarios" && key !== "method_version" && (typeof value === "string" || typeof value === "number")).map(([key, value]) => (
                  <article key={key}><span>{label(key)}</span><strong>{key.includes("yield") || key.includes("spread") ? percent(value) : display(value)}</strong></article>
                ))}
              </div>
              {Array.isArray(result.scenarios) ? (
                <div className="fi-scenarios"><div className="fi-cash-heading"><div><span className="fi-overline">PARALLEL SHOCKS</span><h3>Credit-spread scenarios</h3></div></div>
                  <div className="fi-table-scroll"><table><thead><tr><th>S/N</th><th>Scenario</th><th>Spread change</th><th>Stressed yield</th><th>Stressed price</th><th>Price change</th><th>Return</th></tr></thead><tbody>
                    {(result.scenarios as Record<string, unknown>[]).map((scenario, index) => <tr key={index}><th scope="row">{index + 1}</th><td>{display(scenario.name)}</td><td>{percent(scenario.spread_change)}</td><td>{percent(scenario.stressed_yield)}</td><td>{display(scenario.stressed_dirty_price)}</td><td>{display(scenario.price_change)}</td><td>{percent(scenario.return_on_dirty_price)}</td></tr>)}
                  </tbody></table></div>
                </div>
              ) : null}
              {Array.isArray(result.discounted_cash_flows) ? (
                <div className="fi-scenarios"><div className="fi-cash-heading"><div><span className="fi-overline">PRICE DECOMPOSITION</span><h3>Discounted cash flows</h3></div></div>
                  <div className="fi-table-scroll"><table><thead><tr><th>S/N</th><th>Payment date</th><th>Cash flow</th><th>Year fraction</th><th>Present value</th></tr></thead><tbody>
                    {(result.discounted_cash_flows as Record<string, unknown>[]).map((flow, index) => <tr key={index}><th scope="row">{index + 1}</th><td>{display(flow.payment_date)}</td><td>{display(flow.amount)}</td><td>{display(flow.year_fraction)}</td><td>{display(flow.present_value)}</td></tr>)}
                  </tbody></table></div>
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      </section>
    </main>
  );
}
