"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowLeft, BarChart3, Layers3, ShieldCheck, Target, Wallet } from "lucide-react";
import {
  buildPortfolioAnalytics,
  holdingsFromTransactions,
  makeEqualWeightSample,
  type SavedTransaction,
} from "./model";
import { FINANCIAL_CHART_COLOURS, financialChartColour } from "../../lib/financial-chart-colours";
import "./synthetic-portfolio-analytics.css";

const PORTFOLIO_KEY = "tei.portfolio-studio.v1";
const money = (value: number) => new Intl.NumberFormat("en-TZ", { style: "currency", currency: "TZS", maximumFractionDigits: 0 }).format(value);
const percent = (value: number) => `${(value * 100).toFixed(2)}%`;

function linePath(values: readonly number[], width: number, height: number, padding = 12): string {
  if (!values.length) return "";
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const spread = maximum - minimum || 1;
  return values.map((value, index) => {
    const x = padding + (index / Math.max(1, values.length - 1)) * (width - padding * 2);
    const y = height - padding - ((value - minimum) / spread) * (height - padding * 2);
    return `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
}

function lineSegments(values: readonly number[], width: number, height: number, padding = 12): string[] {
  if (values.length < 2) return [];
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const spread = maximum - minimum || 1;
  const coordinates = values.map((value, index) => ({
    x: padding + (index / Math.max(1, values.length - 1)) * (width - padding * 2),
    y: height - padding - ((value - minimum) / spread) * (height - padding * 2),
  }));
  return coordinates.slice(1).map((point, index) =>
    `M${coordinates[index].x.toFixed(1)},${coordinates[index].y.toFixed(1)} L${point.x.toFixed(1)},${point.y.toFixed(1)}`,
  );
}

export function SyntheticPortfolioAnalytics() {
  const [transactions, setTransactions] = useState<SavedTransaction[]>([]);
  const [portfolioNames, setPortfolioNames] = useState<string[]>(["Main portfolio"]);
  const [selectedPortfolio, setSelectedPortfolio] = useState("Main portfolio");
  const [sampleMode, setSampleMode] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [riskFreeRatePercent, setRiskFreeRatePercent] = useState("5");
  const [riskFreeRateSource, setRiskFreeRateSource] = useState("Illustrative assumption — not a BoT yield");
  const [riskFreeRateAsOf, setRiskFreeRateAsOf] = useState("");

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const raw = window.localStorage.getItem(PORTFOLIO_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as { transactions?: unknown };
          if (Array.isArray(parsed.transactions)) {
            const rows = parsed.transactions.filter((item): item is SavedTransaction => typeof item === "object" && item !== null) as SavedTransaction[];
            setTransactions(rows);
            const names = [...new Set(rows.map((row) => typeof row.portfolio === "string" ? row.portfolio : "").filter(Boolean))].sort();
            if (names.length) {
              setPortfolioNames(names);
              setSelectedPortfolio(names.includes("Main portfolio") ? "Main portfolio" : names[0]);
            }
          }
        }
      } catch {
        setTransactions([]);
      } finally {
        setLoaded(true);
      }
    });
    return () => { active = false; };
  }, []);

  const savedHoldings = useMemo(() => holdingsFromTransactions(transactions, selectedPortfolio), [transactions, selectedPortfolio]);
  const hasSavedSyntheticPortfolio = savedHoldings.length >= 2;
  const holdings = sampleMode || !hasSavedSyntheticPortfolio ? makeEqualWeightSample() : savedHoldings;
  const riskFreeRateNumber = Number(riskFreeRatePercent);
  const riskFreeRateValid = riskFreeRatePercent.trim() !== "" && Number.isFinite(riskFreeRateNumber) && riskFreeRateNumber >= -100 && riskFreeRateNumber <= 100;
  const analytics = useMemo(
    () => riskFreeRateValid ? buildPortfolioAnalytics(holdings, 1800, riskFreeRateNumber / 100) : null,
    [holdings, riskFreeRateValid, riskFreeRateNumber],
  );
  const latestDate = analytics?.holdings[0]?.asOf ?? "—";
  const performanceValues = analytics?.indexedPerformance.map((point) => point.value) ?? [];
  const drawdownValues = analytics?.indexedPerformance.map((point) => point.drawdown * 100) ?? [];
  const frontier = analytics?.frontier ?? [];
  const xMax = Math.max(0.01, ...frontier.map((point) => point.volatility));
  const yMin = Math.min(-0.1, ...frontier.map((point) => point.annualReturn));
  const yMax = Math.max(0.1, ...frontier.map((point) => point.annualReturn));
  const frontierX = (value: number) => 28 + (value / xMax) * 520;
  const frontierY = (value: number) => 230 - ((value - yMin) / (yMax - yMin || 1)) * 200;
  const efficientPath = analytics?.efficientFrontier.map((point) => `${frontierX(point.volatility)},${frontierY(point.annualReturn)}`).join(" ") ?? "";
  const performanceSegments = lineSegments(performanceValues, 900, 220);

  if (!riskFreeRateValid) return <main className="spa-shell"><p>Enter a valid annual risk-free rate between -100% and 100%.</p></main>;
  if (!analytics) return <main className="spa-shell"><p>Not enough synthetic observations to calculate portfolio analytics.</p></main>;

  return (
    <main className="spa-shell">
      <header className="spa-topbar">
        <Link href="/" className="spa-brand"><span className="spa-mark">TEI</span><span>TANZANIA EQUITY INTELLIGENCE</span></Link>
        <nav aria-label="Portfolio workspaces">
          <Link href="/portfolio-studio">Portfolio Studio</Link>
          <Link href="/portfolio-risk">Portfolio Risk</Link>
          <Link href="/portfolio-returns">Portfolio Returns</Link>
        </nav>
      </header>
      <div className="spa-content">
        <div className="spa-heading">
          <div><div className="spa-eyebrow"><span /> SYNTHETIC PORTFOLIO LAB</div><h1>Portfolio overview &amp; risk analytics</h1><p>Test portfolio construction, concentration, correlation and through-cycle performance against one aligned synthetic market history.</p></div>
          <Link href="/market-data-sandbox" className="spa-back"><ArrowLeft size={15} /> Data sandbox</Link>
        </div>

        <section className="spa-source">
          <div><ShieldCheck size={19} /><div><strong>Simulation data · TEI_SYNTHETIC_DEMO</strong><span>40 generated instruments · 250 aligned trading observations · synthetic only, not DSE quotes or investment signals. Price-only returns; dividends and corporate actions are not included.</span></div></div>
          <div className="spa-source-controls">
            {hasSavedSyntheticPortfolio ? <label>Portfolio<select value={selectedPortfolio} onChange={(event) => { setSelectedPortfolio(event.target.value); setSampleMode(false); }}>{portfolioNames.map((name) => <option key={name} value={name}>{name}</option>)}</select></label> : null}
            <button className={!sampleMode && hasSavedSyntheticPortfolio ? "spa-secondary" : "spa-selected"} onClick={() => setSampleMode(true)}>Sample portfolio</button>
            <button className={!sampleMode && hasSavedSyntheticPortfolio ? "spa-selected" : "spa-secondary"} disabled={!hasSavedSyntheticPortfolio} onClick={() => setSampleMode(false)}>Use saved portfolio</button>
          </div>
          <small>{!loaded ? "Loading browser portfolio…" : sampleMode ? "Showing a six-instrument equal-weight test portfolio." : `Using ${selectedPortfolio} holdings saved in this browser; only registered synthetic instruments are included.`}</small>
        </section>

        <section className="spa-kpis" aria-label="Portfolio overview">
          <article><span>PORTFOLIO VALUE</span><strong>{money(analytics.holdings.reduce((sum, item) => sum + item.marketValue, 0))}</strong><small>Marked at latest synthetic closes</small></article>
          <article><span>ANNUALISED RETURN</span><strong>{percent(analytics.annualReturn)}</strong><small>Geometric, 252-day convention</small></article>
          <article><span>ANNUALISED VOLATILITY</span><strong>{percent(analytics.volatility)}</strong><small>Sample standard deviation</small></article>
          <article><span>MAXIMUM DRAWDOWN</span><strong>{percent(analytics.maxDrawdown)}</strong><small>Peak-to-trough, observed path</small></article>
        </section>

        <div className="spa-section-title"><div><span>01</span><div><h2>Portfolio overview</h2><p>Holdings, market value and risk contribution context.</p></div></div><Wallet size={18} /></div>
        <section className="spa-panel spa-table-wrap">
          <table className="spa-table"><thead><tr><th>Instrument</th><th>Units</th><th>Latest close</th><th>Market value</th><th>Weight</th><th>Price date</th></tr></thead>
            <tbody>{analytics.holdings.map((holding) => <tr key={holding.ticker}><td><strong>{holding.ticker}</strong><small> Synthetic instrument</small></td><td>{holding.shares.toLocaleString("en-TZ")}</td><td>{money(holding.latestPrice)}</td><td>{money(holding.marketValue)}</td><td><strong>{percent(holding.weight)}</strong></td><td>{holding.asOf}</td></tr>)}</tbody>
          </table>
        </section>

        <div className="spa-two-col">
          <section className="spa-panel">
            <div className="spa-panel-head"><div><span className="spa-overline">RISK OVERVIEW</span><h3>Portfolio risk profile</h3></div><Activity size={18} /></div>
            <div className="spa-risk-grid">
              <div><span>Sharpe ratio*</span><strong>{analytics.sharpe.toFixed(2)}</strong></div>
              <div><span>Average daily return</span><strong>{percent(analytics.averageDailyReturn)}</strong></div>
              <div><span>Effective holdings</span><strong>{analytics.effectiveHoldings.toFixed(1)}</strong></div>
              <div><span>Observations</span><strong>{analytics.portfolioReturns.length}</strong></div>
            </div>
            <div className="spa-risk-free-fields">
              <label>Annual risk-free rate (%)
                <input type="number" min="-100" max="100" step="0.01" value={riskFreeRatePercent} onChange={(event) => setRiskFreeRatePercent(event.target.value)} />
              </label>
              <label>Source / benchmark
                <input type="text" maxLength={180} value={riskFreeRateSource} onChange={(event) => setRiskFreeRateSource(event.target.value)} />
              </label>
              <label>As-of date
                <input type="date" value={riskFreeRateAsOf} onChange={(event) => setRiskFreeRateAsOf(event.target.value)} />
              </label>
            </div>
            <p className="spa-footnote">Sharpe uses the entered annual rate (currently {riskFreeRatePercent}%). Record the benchmark and date above. The default is illustrative, not an observed Bank of Tanzania yield; verify a matching-tenor BoT Treasury benchmark before using real-world results.</p>
          </section>
          <section className="spa-panel">
            <div className="spa-panel-head"><div><span className="spa-overline">CONCENTRATION</span><h3>Exposure concentration</h3></div><Layers3 size={18} /></div>
            <div className="spa-concentration"><div><span>Largest holding</span><strong>{percent(analytics.topOne)}</strong></div><div><span>Top three holdings</span><strong>{percent(analytics.topThree)}</strong></div><div><span>HHI (0–1)</span><strong>{analytics.hhi.toFixed(3)}</strong></div></div>
            <div className="spa-bars">{analytics.holdings.map((holding) => <div className="spa-bar-row" key={holding.ticker}><span>{holding.ticker}</span><div><i style={{ width: `${holding.weight * 100}%` }} /></div><strong>{percent(holding.weight)}</strong></div>)}</div>
          </section>
        </div>

        <div className="spa-section-title"><div><span>02</span><div><h2>Efficient frontier</h2><p>Candidate long-only allocations generated from the same return matrix.</p></div></div><Target size={18} /></div>
        <section className="spa-panel">
          <div className="spa-frontier-layout">
            <div className="spa-frontier-chart"><svg viewBox="0 0 570 260" role="img" aria-label="Efficient frontier candidate portfolios plotted by annualised volatility and annualised return"><path d="M28 20 V230 H548" fill="none" stroke="currentColor" opacity=".35" />{frontier.filter((point) => Number.isFinite(point.annualReturn) && Number.isFinite(point.volatility)).map((point, index) => <circle key={index} cx={frontierX(point.volatility)} cy={frontierY(point.annualReturn)} r="2.2" fill="#6b9b91" opacity=".48" />)}<polyline points={efficientPath} fill="none" stroke="#176d62" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" /><circle cx={frontierX(analytics.minimumVariance.volatility)} cy={frontierY(analytics.minimumVariance.annualReturn)} r="6" fill="#d39a42" stroke="white" strokeWidth="2" /><circle cx={frontierX(analytics.maximumSharpe.volatility)} cy={frontierY(analytics.maximumSharpe.annualReturn)} r="6" fill="#176d62" stroke="white" strokeWidth="2" /><text x="285" y="255" textAnchor="middle">Annualised volatility →</text><text x="8" y="12">Return ↑</text></svg><div className="spa-chart-legend"><span><i className="spa-dot-min" /> Minimum volatility</span><span><i className="spa-dot-sharpe" /> Highest Sharpe candidate</span></div></div>
            <div className="spa-frontier-stats"><article><span>MINIMUM-VOLATILITY CANDIDATE</span><strong>{percent(analytics.minimumVariance.volatility)}</strong><small>Return {percent(analytics.minimumVariance.annualReturn)}</small></article><article><span>HIGHEST-SHARPE CANDIDATE</span><strong>{analytics.maximumSharpe.sharpe.toFixed(2)}</strong><small>Return {percent(analytics.maximumSharpe.annualReturn)} · risk {percent(analytics.maximumSharpe.volatility)}</small></article><p>1,800 seeded long-only random allocations plus equal-weight and current portfolio points. Illustrative 5% risk-free assumption; no short selling, fees, taxes or constraints.</p></div>
          </div>
        </section>

        <div className="spa-section-title"><div><span>03</span><div><h2>Performance through the cycle</h2><p>Indexed portfolio value and drawdown across the generated trading history.</p></div></div><BarChart3 size={18} /></div>
        <section className="spa-panel">
          <div className="spa-performance-head"><div><span className="spa-overline">GROWTH OF TZS 100</span><strong>{analytics.indexedPerformance[analytics.indexedPerformance.length - 1].value.toFixed(2)}</strong></div><span>From {analytics.dates[0]} to {latestDate}</span></div>
          <svg className="spa-performance-chart" viewBox="0 0 900 240" role="img" aria-label="Portfolio cumulative performance indexed to 100"><path d="M10 220 H890" stroke="currentColor" opacity=".2" />{performanceSegments.map((segment, index) => <path d={segment} fill="none" key={index} stroke={financialChartColour(performanceValues[index + 1], performanceValues[index], "movement")} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />)}</svg>
          <div className="spa-cycle-meta"><span>Start index 100</span><span>Ending index {analytics.indexedPerformance[analytics.indexedPerformance.length - 1].value.toFixed(2)}</span><span>Worst drawdown {percent(analytics.maxDrawdown)}</span></div>
          <div className="spa-drawdown-label">UNDERWATER / DRAWDOWN PROFILE</div>
          <svg className="spa-drawdown-chart" viewBox="0 0 900 100" role="img" aria-label="Portfolio drawdown through the synthetic market cycle"><path d="M10 12 H890" stroke="currentColor" opacity=".25" /><path d={linePath(drawdownValues, 900, 100, 12)} fill="none" stroke={FINANCIAL_CHART_COLOURS.negative} strokeWidth="2" strokeLinejoin="round" /></svg>
        </section>

        <div className="spa-section-title"><div><span>04</span><div><h2>Correlation matrix</h2><p>Pearson correlations of aligned daily synthetic returns.</p></div></div><Activity size={18} /></div>
        <section className="spa-panel spa-matrix-wrap">
          <table className="spa-matrix"><thead><tr><th>ρ</th>{analytics.holdings.map((holding) => <th key={holding.ticker}>{holding.ticker}</th>)}</tr></thead><tbody>{analytics.holdings.map((holding, row) => <tr key={holding.ticker}><th>{holding.ticker}</th>{analytics.correlations[row].map((value, column) => <td key={analytics.holdings[column].ticker} style={{ backgroundColor: value >= 0 ? `rgba(23,109,98,${0.08 + Math.abs(value) * 0.48})` : `rgba(184,117,66,${0.08 + Math.abs(value) * 0.48})` }} title={`${holding.ticker} and ${analytics.holdings[column].ticker}: ${value.toFixed(3)}`}>{value.toFixed(2)}</td>)}</tr>)}</tbody></table>
          <p className="spa-footnote">Correlation measures linear co-movement, not causation. Diagonal values equal 1.00; the shared market factor in this synthetic generator intentionally creates correlated series.</p>
        </section>
        <footer className="spa-footer"><ShieldCheck size={16} /><span>TEI_SYNTHETIC_DEMO · generated test observations · last sample date {latestDate}. All results are simulation outputs, not official market data, forecasts or investment recommendations.</span></footer>
      </div>
    </main>
  );
}
