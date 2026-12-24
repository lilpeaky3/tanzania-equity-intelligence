"use client";

import { useMemo, useState } from "react";

import { TEILineChart } from "@/components/tei-line-chart";
import { SANDBOX_TICKERS, seriesFor } from "@/features/market-data-sandbox/synthetic-market-data";
import type { TEILineChartPoint } from "@/components/tei-line-chart";

interface Props {
  marketData: readonly TEILineChartPoint[];
  firstDate: string;
  lastDate: string;
  dateLabel: (value: string) => string;
  priceFormatter: (value: number) => string;
}

export function DashboardMarketTrend({
  marketData,
  firstDate,
  lastDate,
  dateLabel,
  priceFormatter,
}: Props) {
  const [instrument, setInstrument] = useState("MARKET");
  const selectedSeries = useMemo(
    () => instrument === "MARKET"
      ? null
      : seriesFor(instrument).map((row) => ({ time: row.tradeDate, value: row.close })),
    [instrument],
  );
  const chartData = selectedSeries ?? marketData;
  const selectedTicker = instrument !== "MARKET";
  const firstValue = chartData[0]?.value;
  const current = chartData.at(-1)?.value;
  const previous = chartData.at(-2)?.value;
  const change = current !== undefined && previous ? current / previous - 1 : 0;
  const trendColor = firstValue !== undefined && current !== undefined && current >= firstValue
    ? "#177c71"
    : "#d65a5a";
  const start = selectedTicker ? String(chartData[0]?.time ?? firstDate) : firstDate;
  const end = selectedTicker ? String(chartData.at(-1)?.time ?? lastDate) : lastDate;

  return (
    <article className="tei-dashboard-panel tei-dashboard-chart-panel">
      <div className="tei-dashboard-panel-heading tei-dashboard-trend-heading">
        <div>
          <span className="tei-dashboard-section-kicker">MARKET PERFORMANCE</span>
          <h2>Market Trend</h2>
          <p>
            {selectedTicker
              ? `${instrument} · simulated daily closing price in TZS`
              : "Equal-weighted synthetic market index, rebased to 100 at the start of the sample period."}
          </p>
        </div>
        <div className="tei-dashboard-trend-controls">
          <label htmlFor="tei-dashboard-data-source">Data source</label>
          <select id="tei-dashboard-data-source" value="synthetic" disabled aria-label="Data source">
            <option value="synthetic">Synthetic</option>
            <option value="real" disabled>Real DSE · not connected</option>
          </select>
          <label htmlFor="tei-dashboard-instrument">Instrument</label>
          <select
            id="tei-dashboard-instrument"
            value={instrument}
            onChange={(event) => setInstrument(event.target.value)}
          >
            <option value="MARKET">Market overview</option>
            {SANDBOX_TICKERS.map((ticker) => (
              <option value={ticker} key={ticker}>{ticker}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="tei-dashboard-chart">
        <TEILineChart
          ariaLabel={selectedTicker
            ? `${instrument} synthetic daily closing price`
            : "Equal-weighted synthetic market index over 250 trading days"}
          data={chartData}
          height={270}
          lineColor={trendColor}
          valueFormatter={priceFormatter}
        />
      </div>
      <div className="tei-dashboard-chart-foot">
        <span>{selectedTicker ? "Latest session change" : "Sample start"} <strong>{selectedTicker ? `${change >= 0 ? "+" : ""}${(change * 100).toFixed(2)}%` : dateLabel(start ?? firstDate)}</strong></span>
        <span>Latest observation <strong>{dateLabel(end ?? lastDate)}</strong></span>
      </div>
      <p className="tei-dashboard-trend-source">SYNTHETIC SERIES · NOT OFFICIAL DSE MARKET DATA</p>
    </article>
  );
}
