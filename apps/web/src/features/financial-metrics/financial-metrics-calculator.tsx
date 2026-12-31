"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, Calculator, Download, Info, RotateCcw } from "lucide-react";
import "./financial-metrics.css";
import {
  type SpreadsheetRecord,
} from "@/components/spreadsheet-import";
import {
  SerialNumberedInputTable,
  SpreadsheetImport,
} from "@/components/spreadsheet-import-component";
import { getFinancialMetricReturnPairs } from "./financial-metrics-model";

type Frequency = "daily" | "weekly" | "monthly";
type ValidationCheck = { label: string; status: "passed" | "warning" | "failed"; detail: string };
type Metrics = {
  observations: number; periodsPerYear: number; assetMean: number; benchmarkMean: number;
  riskFreePeriod: number; beta: number; alphaPeriod: number; alphaAnnual: number;
  capmAnnual: number; assetAnnual: number; benchmarkAnnual: number; volatility: number;
  benchmarkVolatility: number; sharpe: number | null; treynor: number | null;
  sortino: number | null; informationRatio: number | null; trackingError: number;
  correlation: number; rSquared: number; downsideDeviation: number;
};
const PERIODS: Record<Frequency, number> = { daily: 252, weekly: 52, monthly: 12 };
const SAMPLE_ASSET = "2.1\n-1.4\n3.2\n0.8\n-2.0\n1.7\n2.4\n-0.6\n1.2\n2.8\n-1.1\n1.9";
const SAMPLE_BENCHMARK = "1.5\n-0.9\n2.1\n0.5\n-1.3\n1.2\n1.8\n-0.4\n0.9\n2.0\n-0.7\n1.4";

function parseReturns(raw: string): number[] {
  return raw.split(/[\s,;]+/).map((part) => part.trim()).filter(Boolean).map((part) => {
    const value = Number(part);
    if (!Number.isFinite(value) || value <= -100 || value > 100) {
      throw new Error("Every return must be a number greater than -100% and no greater than 100%.");
    }
    return value / 100;
  });
}
function mean(values: number[]): number { return values.reduce((a, b) => a + b, 0) / values.length; }
function variance(values: number[]): number {
  const avg = mean(values);
  return values.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (values.length - 1);
}
function covariance(a: number[], b: number[]): number {
  const am = mean(a), bm = mean(b);
  return a.reduce((sum, value, i) => sum + (value - am) * (b[i] - bm), 0) / (a.length - 1);
}
function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}
function calculate(asset: number[], benchmark: number[], annualRf: number, periods: number): Metrics {
  const rf = Math.pow(1 + annualRf, 1 / periods) - 1;
  const assetMean = mean(asset), benchmarkMean = mean(benchmark);
  const assetVariance = variance(asset), benchmarkVariance = variance(benchmark);
  if (benchmarkVariance === 0) throw new Error("Benchmark returns have zero variance; beta cannot be estimated.");
  const beta = covariance(asset, benchmark) / benchmarkVariance;
  const alpha = assetMean - (rf + beta * (benchmarkMean - rf));
  const active = asset.map((value, i) => value - benchmark[i]);
  const activeMean = mean(active);
  const trackingErrorPeriod = Math.sqrt(variance(active));
  const downside = asset.map((value) => Math.min(value - rf, 0));
  const downsideDeviation = Math.sqrt(downside.reduce((sum, value) => sum + value ** 2, 0) / asset.length);
  const assetStd = Math.sqrt(assetVariance), benchmarkStd = Math.sqrt(benchmarkVariance);
  const corr = covariance(asset, benchmark) / (assetStd * benchmarkStd);
  const annualExcess = (assetMean - rf) * periods;
  const trackingError = trackingErrorPeriod * Math.sqrt(periods);
  return {
    observations: asset.length, periodsPerYear: periods, assetMean, benchmarkMean, riskFreePeriod: rf,
    beta, alphaPeriod: alpha, alphaAnnual: alpha * periods,
    capmAnnual: (rf + beta * (benchmarkMean - rf)) * periods,
    assetAnnual: assetMean * periods, benchmarkAnnual: benchmarkMean * periods,
    volatility: assetStd * Math.sqrt(periods), benchmarkVolatility: benchmarkStd * Math.sqrt(periods),
    sharpe: ratio(annualExcess, assetStd * Math.sqrt(periods)),
    treynor: ratio(annualExcess, beta),
    sortino: ratio(annualExcess, downsideDeviation * Math.sqrt(periods)),
    informationRatio: ratio(activeMean * periods, trackingError),
    trackingError, correlation: corr, rSquared: corr ** 2, downsideDeviation: downsideDeviation * Math.sqrt(periods),
  };
}
function pct(value: number | null, digits = 2): string {
  return value === null || !Number.isFinite(value) ? "—" : `${(value * 100).toFixed(digits)}%`;
}
function num(value: number | null, digits = 3): string {
  return value === null || !Number.isFinite(value) ? "—" : value.toFixed(digits);
}
function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return <article className="fm-metric"><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}

export function FinancialMetricsCalculator() {
  const [returnRows, setReturnRows] = useState<string[][]>([]);
  const [riskFree, setRiskFree] = useState("8");
  const [frequency, setFrequency] = useState<Frequency>("monthly");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Metrics | null>(null);
  const [inputLabel, setInputLabel] = useState("Asset / portfolio");
  const [benchmarkLabel, setBenchmarkLabel] = useState("Benchmark");
  const parsedCounts = useMemo(() => ({
    asset: returnRows.filter(([asset]) => Boolean(asset?.trim())).length,
    benchmark: returnRows.filter(([, benchmark]) => Boolean(benchmark?.trim())).length,
  }), [returnRows]);

  const validationChecks: ValidationCheck[] = result ? [
    { label: "Paired observations", status: result.observations >= 12 ? "passed" : "warning", detail: result.observations >= 12 ? `${result.observations} aligned observations supplied.` : `${result.observations} observations are usable, but a longer sample is preferable for stable estimates.` },
    { label: "Beta and correlation", status: Number.isFinite(result.beta) && Number.isFinite(result.correlation) && Math.abs(result.correlation) <= 1.0000001 ? "passed" : "failed", detail: "Checks that the estimated systematic-risk statistics are finite and correlation remains within its mathematical bounds." },
    { label: "Risk-adjusted ratios", status: [result.sharpe, result.treynor, result.sortino, result.informationRatio].some(value => value === null) ? "warning" : "passed", detail: [result.sharpe, result.treynor, result.sortino, result.informationRatio].some(value => value === null) ? "At least one ratio is undefined because its denominator is zero; review the sample before interpreting it." : "All four risk-adjusted ratios have non-zero denominators." },
    { label: "Annualisation convention", status: "warning", detail: "Annualised arithmetic means and √N volatility scaling are descriptive conventions, not compounded forecasts." },
  ] : [];

  function run() {
    setError(""); setResult(null);
    try {
      const observations = returnRows.filter((row) => row.some((value) => value.trim()));
      if (observations.some((row) => !row[0]?.trim() || !row[1]?.trim())) {
        throw new Error("Every observation row must include both an asset and a benchmark return.");
      }
      const asset = parseReturns(observations.map(([value]) => value).join("\n"));
      const benchmark = parseReturns(observations.map(([, value]) => value).join("\n"));
      const rfPercent = Number(riskFree);
      if (!Number.isFinite(rfPercent) || rfPercent < -99 || rfPercent > 100) throw new Error("Enter a valid annual risk-free rate between -99% and 100%.");
      if (asset.length !== benchmark.length || asset.length < 3) throw new Error("Enter at least 3 paired observations. Asset and benchmark series must have exactly the same number of observations in matching chronological order.");
      setResult(calculate(asset, benchmark, rfPercent / 100, PERIODS[frequency]));
    } catch (e) { setError(e instanceof Error ? e.message : "Calculation failed."); }
  }
  function loadExample() {
    const asset = SAMPLE_ASSET.split("\n");
    const benchmark = SAMPLE_BENCHMARK.split("\n");
    setReturnRows(asset.map((value, index) => [value, benchmark[index]]));
    setInputLabel("Illustrative asset"); setBenchmarkLabel("Illustrative benchmark");
    setResult(null); setError("");
  }
  function importReturns(records: SpreadsheetRecord[]) {
    setReturnRows(getFinancialMetricReturnPairs(records));
    setResult(null);
    setError("");
  }
  function updateReturnCell(rowIndex: number, columnIndex: number, value: string) {
    setReturnRows((current) => {
      const next = current.map((row) => [...row]);
      while (next.length <= rowIndex) next.push(["", ""]);
      next[rowIndex][columnIndex] = value;
      while (next.length && next[next.length - 1].every((cell) => !cell.trim())) next.pop();
      return next;
    });
    setResult(null);
    setError("");
  }
  function reset() {
    setReturnRows([]); setRiskFree("8");
    setInputLabel("Asset / portfolio"); setBenchmarkLabel("Benchmark");
    setResult(null); setError("");
  }
  function exportCsv() {
    if (!result) return;
    const rows = [
      ["Metric", "Result"],
      ["Observations", String(result.observations)],
      ["Frequency", frequency],
      ["Annual risk-free rate", riskFree + "%"],
      ["Beta", num(result.beta)], ["Jensen alpha (annualised)", pct(result.alphaAnnual)],
      ["CAPM expected return (annualised)", pct(result.capmAnnual)],
      ["Sharpe ratio", num(result.sharpe)], ["Treynor ratio", num(result.treynor)],
      ["Sortino ratio", num(result.sortino)], ["Information ratio", num(result.informationRatio)],
      ["Tracking error (annualised)", pct(result.trackingError)],
      ["Correlation", num(result.correlation)], ["R-squared", pct(result.rSquared)],
      ["Asset volatility (annualised)", pct(result.volatility)],
      ["Benchmark volatility (annualised)", pct(result.benchmarkVolatility)],
    ];
    const csv = rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "tei-financial-metrics.csv"; anchor.click(); URL.revokeObjectURL(url);
  }

  return <main className="fm-page">
    <header className="fm-top"><Link href="/" className="fm-back"><ArrowLeft size={16}/> TEI workspace</Link><nav className="fm-nav" aria-label="Financial modelling tools"><Link href="/financial-metrics" aria-current="page">Performance &amp; risk</Link><Link href="/cost-of-capital">Cost of capital</Link></nav><span>FINANCIAL MODELLING LAB</span></header>
    <section className="fm-hero"><div className="fm-kicker"><Calculator size={15}/> FINANCIAL METRICS LAB</div><h1>Performance &amp; risk calculator</h1><p>Estimate systematic risk, risk-adjusted performance and CAPM attribution from aligned periodic returns.</p></section>
    <div className="fm-layout">
      <section className="fm-panel fm-input-panel">
        <div className="fm-panel-title"><div><span className="fm-step">01 · INPUTS</span><h2>Return observations</h2></div><button className="fm-text-button" onClick={loadExample} type="button">Load example data</button></div>
        <div className="fm-input-grid">
          <label className="fm-field"><span>Asset / portfolio label</span><input value={inputLabel} onChange={e=>setInputLabel(e.target.value)} maxLength={60}/></label>
          <label className="fm-field"><span>Benchmark label</span><input value={benchmarkLabel} onChange={e=>setBenchmarkLabel(e.target.value)} maxLength={60}/></label>
          <label className="fm-field"><span>Observation frequency</span><select value={frequency} onChange={e=>{setFrequency(e.target.value as Frequency);setResult(null);setError("");}}><option value="daily">Daily · 252 periods/year</option><option value="weekly">Weekly · 52 periods/year</option><option value="monthly">Monthly · 12 periods/year</option></select></label>
          <label className="fm-field"><span>Annual risk-free rate (%)</span><input type="number" step="0.01" value={riskFree} onChange={e=>{setRiskFree(e.target.value);setResult(null);setError("");}}/></label>
        </div>
        <div className="fm-series-grid">
          <div className="fm-field"><span>{inputLabel || "Asset"} returns (%) <small>{parsedCounts.asset} observations</small></span><small>Enter simple periodic returns in percent; align each row to the same date.</small></div>
          <div className="fm-field"><span>{benchmarkLabel || "Benchmark"} returns (%) <small>{parsedCounts.benchmark} observations</small></span></div>
        </div>
        <SerialNumberedInputTable
          label="Aligned return input rows"
          headers={[`${inputLabel || "Asset"} return (%)`, `${benchmarkLabel || "Benchmark"} return (%)`]}
          rows={returnRows}
          onCellChange={updateReturnCell}
        />
        <SpreadsheetImport
          title="Import aligned return observations"
          instructions="CSV or XLSX columns: asset_return and benchmark_return, both in percent units."
          onImport={importReturns}
        />
        <div className="fm-input-note"><Info size={16}/><span>Use total returns where possible (including reinvested dividends). Both series must share dates, currency and frequency. The risk-free rate is an effective annual rate converted to the selected period.</span></div>
        {error ? <p className="fm-error" role="alert">{error}</p> : null}
        <div className="fm-actions"><button className="fm-primary" onClick={run} type="button">Calculate metrics</button><button className="fm-secondary" onClick={reset} type="button"><RotateCcw size={15}/> Reset</button></div>
      </section>
      <section className="fm-panel fm-results-panel">
        <div className="fm-panel-title"><div><span className="fm-step">02 · OUTPUTS</span><h2>Calculated metrics</h2></div>{result ? <button className="fm-text-button" onClick={exportCsv} type="button"><Download size={15}/> Export CSV</button> : null}</div>
        {result ? <>
          <div className="fm-summary"><div><span>OBSERVATIONS</span><strong>{result.observations}</strong></div><div><span>PERIOD</span><strong>{frequency}</strong></div><div><span>ANNUAL RF</span><strong>{riskFree}%</strong></div></div>
          <section className="fm-validation" aria-label="Model validation results"><div className="fm-validation-head"><strong>Model validation</strong><span>{validationChecks.filter(check => check.status === "passed").length} passed · {validationChecks.filter(check => check.status === "warning").length} warnings · {validationChecks.filter(check => check.status === "failed").length} failed</span></div>{validationChecks.map(check => <div className="fm-validation-row" key={check.label}><b className={`fm-validation-status ${check.status}`}>{check.status}</b><div><strong>{check.label}</strong><p>{check.detail}</p></div></div>)}</section>
          <h3 className="fm-group-heading">Systematic risk &amp; CAPM</h3>
          <div className="fm-metrics-grid">
            <Metric label="Beta (β)" value={num(result.beta)} note="Covariance(asset, benchmark) ÷ variance(benchmark)"/>
            <Metric label="Jensen's alpha" value={pct(result.alphaAnnual)} note={`Annualised; per-period ${pct(result.alphaPeriod)}`}/>
            <Metric label="CAPM expected return" value={pct(result.capmAnnual)} note="Annualised arithmetic CAPM estimate"/>
            <Metric label="Correlation" value={num(result.correlation)} note="Linear association of paired returns"/>
            <Metric label="R-squared" value={pct(result.rSquared)} note="Share of sample variance explained by benchmark"/>
          </div>
          <h3 className="fm-group-heading">Risk-adjusted performance</h3>
          <div className="fm-metrics-grid">
            <Metric label="Sharpe ratio" value={num(result.sharpe)} note="Annualised excess return ÷ annualised volatility"/>
            <Metric label="Treynor ratio" value={num(result.treynor, 4)} note="Annualised excess return ÷ beta"/>
            <Metric label="Sortino ratio" value={num(result.sortino)} note="Excess return ÷ downside deviation"/>
            <Metric label="Information ratio" value={num(result.informationRatio)} note="Annualised active return ÷ tracking error"/>
            <Metric label="Tracking error" value={pct(result.trackingError)} note="Annualised standard deviation of active returns"/>
          </div>
          <h3 className="fm-group-heading">Return &amp; volatility profile</h3>
          <div className="fm-metrics-grid">
            <Metric label="Asset mean return" value={pct(result.assetAnnual)} note="Annualised arithmetic mean"/>
            <Metric label="Benchmark mean return" value={pct(result.benchmarkAnnual)} note="Annualised arithmetic mean"/>
            <Metric label="Asset volatility" value={pct(result.volatility)} note="Sample standard deviation × √periods/year"/>
            <Metric label="Benchmark volatility" value={pct(result.benchmarkVolatility)} note="Sample standard deviation × √periods/year"/>
            <Metric label="Downside deviation" value={pct(result.downsideDeviation)} note="Annualised downside deviation vs periodic risk-free rate"/>
          </div>
          <div className="fm-formula"><strong>Calculation conventions</strong><p>Beta = Cov(Rᵢ, Rₘ) / Var(Rₘ). Jensen&apos;s α = Rᵢ − [R𝒇 + β(Rₘ − R𝒇)]. Sharpe = (mean excess return × periods/year) / annualised standard deviation. Annualisation uses arithmetic means and √N volatility scaling; it is not a compounded forecast.</p></div>
        </> : <div className="fm-empty"><Calculator size={26}/><strong>No calculated metrics yet</strong><p>Enter or import at least three matched asset and benchmark returns, then calculate. TEI does not automatically source market-return data here.</p><button className="fm-primary" onClick={loadExample} type="button">Load illustrative example data</button><small>Example observations are made up and are not market data.</small></div>}
      </section>
    </div>
    <section className="fm-disclaimer"><Info size={16}/><p><strong>Research-use notice.</strong> Results depend on data quality, matched dates, currency, benchmark choice and return definition. Daily and weekly annualisation use conventional 252- and 52-period assumptions. Sharpe, Treynor and information ratios are undefined where their denominators are zero. These statistics are descriptive estimates, not investment recommendations.</p></section>
    <footer className="fm-footer">Tanzania Equity Intelligence · Reproducible calculations · Analyst-supplied observations</footer>
  </main>;
}
