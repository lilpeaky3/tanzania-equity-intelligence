"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { DrawdownChart, PerformanceChart, observationDrawdownSummary, observationSeries, type Range } from "./performance-charts";
import { PortfolioRiskValidationWorkbench } from "./portfolio-risk-validation-workbench";
import type { PortfolioRiskDataset } from "./types";

/** Portfolio risk from returns the person types or imports. No market data is read here. */
export function PortfolioModel() {
  const [dataset, setDataset] = useState<PortfolioRiskDataset | null>(null);
  const [range, setRange] = useState<Range>("ALL");
  const series = useMemo(() => dataset ? observationSeries(dataset) : null, [dataset]);
  const summary = useMemo(() => series ? observationDrawdownSummary(series) : null, [series]);
  return (
    <main><div className="content risk-content">
      <section className="risk-page-heading"><div>
        <h1>Portfolio model</h1>
        <p className="welcome-copy">Enter weights and returns to get portfolio risk and an efficient frontier. To use market prices instead, open <Link href="/portfolio-risk">Portfolio risk</Link>.</p>
      </div></section>
      <PortfolioRiskValidationWorkbench onPortfolioCalculated={setDataset} />
      {series && summary ? (
        <section className="risk-section" aria-label="Performance of your portfolio">
          <div className="risk-performance-grid">
            <article className="risk-panel risk-performance-panel">
              <div className="risk-panel-heading"><div><h3>Performance</h3><p>Your weighted returns, compounded from 100</p></div></div>
              <PerformanceChart perMonth={1} series={series} range={range} onRangeChange={setRange} />
            </article>
            <article className="risk-panel risk-drawdown-panel">
              <div className="risk-panel-heading"><div><h3>Drawdown</h3><p>{series.some((point) => point.drawdown < 0) ? `Largest fall ${summary.maximumDrawdown}, from ${summary.peak.toLowerCase()} to ${summary.trough.toLowerCase()}` : "These returns never fall below an earlier peak."}</p></div></div>
              <DrawdownChart perMonth={1} series={series} range={range} />
            </article>
          </div>
        </section>
      ) : null}
    </div></main>
  );
}
