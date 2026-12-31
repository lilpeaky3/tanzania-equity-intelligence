"use client";

import { sampleLabel } from "@/features/market-data-sandbox/synthetic-market-names";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { TEILineChart } from "@/components/tei-line-chart";

import "./market-data-sandbox.css";
import { prepareSyntheticRecommendation } from "./synthetic-recommendation";
import {
  SANDBOX_FIRST_DATE,
  SANDBOX_LAST_DATE,
  SANDBOX_ROWS,
  SANDBOX_SOURCE_CODE,
  SANDBOX_TICKERS,
  SANDBOX_TRADING_DAYS,
  marketCsv,
  returnsCsv,
  seriesFor,
  summarise,
} from "./synthetic-market-data";

const number = new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 2 });
const money = (value: number) => `TZS ${number.format(value)}`;
const formatPrice = (value: number) => number.format(value);
const percent = (value: number) => `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;
const pendingPortfolioPriceKey = "tei.portfolio-studio.pending-market-price.v1";
const BASKET_SIZES = [2, 5, 10, 20, 40] as const;

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  // Revoking immediately can cancel the download in some browsers.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function MarketDataSandboxPage() {
  const router = useRouter();
  // The chart and the explorer table are independent: the table can list all
  // instruments while the chart always shows exactly one.
  const [chartTicker, setChartTicker] = useState(SANDBOX_TICKERS[0]);
  const [ticker, setTicker] = useState(SANDBOX_TICKERS[0]);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [recommendationStatus, setRecommendationStatus] = useState<"idle" | "busy" | "error">("idle");
  const [recommendationError, setRecommendationError] = useState("");
  const [basketSize, setBasketSize] = useState<(typeof BASKET_SIZES)[number]>(10);
  const pageSize = 50;

  const filtered = useMemo(() => SANDBOX_ROWS.filter(row =>
    (ticker === "ALL" || row.ticker === ticker) &&
    (!query || row.tradeDate.includes(query) || row.ticker.toLowerCase().includes(query.toLowerCase()))
  ), [ticker, query]);
  const pageRows = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));

  const chartSeries = useMemo(() => seriesFor(chartTicker), [chartTicker]);
  const chartData = useMemo(
    () => chartSeries.map(row => ({ time: row.tradeDate, value: row.close })),
    [chartSeries],
  );
  const summary = useMemo(() => summarise(chartSeries.map(row => row.close)), [chartSeries]);
  // Always the instrument's true latest observation, whatever the table filters are.
  const latestSample = chartSeries.at(-1) ?? null;

  function applyToPortfolio() {
    if (!latestSample) return;
    sessionStorage.setItem(pendingPortfolioPriceKey, JSON.stringify({ assetId: latestSample.ticker, price: latestSample.close, asOf: latestSample.tradeDate, sourceCode: SANDBOX_SOURCE_CODE }));
    router.push("/portfolio-studio?source=synthetic");
  }

  async function sendToRecommendationCenter() {
    setRecommendationStatus("busy");
    setRecommendationError("");
    try {
      await prepareSyntheticRecommendation(chartTicker);
      router.push("/recommendations");
    } catch (cause) {
      setRecommendationStatus("error");
      setRecommendationError(cause instanceof Error ? cause.message : "Could not prepare the simulation package.");
    }
  }

  function downloadMarketCsv() {
    downloadText("tei-synthetic-demo-market-data.csv", marketCsv(filtered));
  }

  function downloadReturnsCsv() {
    const basket = SANDBOX_TICKERS.slice(0, basketSize);
    downloadText(`tei-synthetic-demo-returns-${basketSize}-assets.csv`, returnsCsv(basket));
  }

  return (
    <main className="tei-sandbox">
      <div className="tei-sandbox-heading">
        <div>
          <p className="tei-sandbox-kicker">TEI · TESTING WORKSPACE</p>
          <h1>DSE Data Sandbox</h1>
          <p>Explore a 10,000-row synthetic market dataset before connecting a licensed DSE feed.</p>
        </div>
        <div className="tei-sandbox-heading-actions"><Link href={`/recommendations?demo=synthetic&instrument=${encodeURIComponent(chartTicker)}`} className="tei-sandbox-back">Run synthetic recommendation</Link><Link href="/portfolio-analytics" className="tei-sandbox-back">Portfolio analytics</Link><Link href="/market-intelligence" className="tei-sandbox-back">Back to Market Intelligence</Link></div>
      </div>

      <section className="tei-sandbox-warning">
        <div><span>SYNTHETIC SIMULATION</span><strong>Simulated market prices · Not official DSE quotes</strong></div>
        <p>TEI treats these generated observations as active sample market inputs inside this simulation, so you can explore charts, filters, exports and portfolio valuations without special market-data permissions. They remain synthetic, are not exchange-reported and must not be used as evidence of actual market activity or investment performance.</p>
        <p className="tei-sandbox-method">How it is built: {SANDBOX_TRADING_DAYS} weekday trading days from {SANDBOX_FIRST_DATE} to {SANDBOX_LAST_DATE} (public holidays are not modelled), one shared calendar so every instrument is aligned, a common market factor with per-instrument sensitivity and volatility clustering, opens that continue from the previous close, and a ±10% daily move cap. Generated deterministically, so the same data appears every time.</p>
      </section>

      <section className="tei-sandbox-metrics">
        <article><span>OBSERVATIONS</span><strong>{number.format(SANDBOX_ROWS.length)}</strong></article>
        <article><span>TEST INSTRUMENTS</span><strong>{number.format(SANDBOX_TICKERS.length)}</strong></article>
        <article><span>OBSERVATIONS PER INSTRUMENT</span><strong>{SANDBOX_TRADING_DAYS}</strong></article>
        <article><span>DATA CLASSIFICATION</span><strong>Synthetic</strong></article>
      </section>

      <section className="tei-sandbox-card">
        <div className="tei-sandbox-section-heading">
          <div><h2>Price history</h2><p>Full {SANDBOX_TRADING_DAYS}-day history for one test instrument. Use the range buttons for months, or switch to monthly closes.</p></div>
          <label>Chart instrument
            <select value={chartTicker} onChange={event => setChartTicker(event.target.value)}>
              {SANDBOX_TICKERS.map(code => <option key={code} value={code}>{sampleLabel(code)}</option>)}
            </select>
          </label>
        </div>
        <div className="tei-sandbox-chart">
          <TEILineChart
            ariaLabel={`Synthetic closing price chart for ${chartTicker}`}
            data={chartData}
            height={300}
            valueFormatter={formatPrice}
          />
        </div>
        <div className="tei-sandbox-chart-meta">
          <span>Latest simulated close: <strong>{latestSample ? `${money(latestSample.close)} (${latestSample.tradeDate})` : "—"}</strong></span>
          {summary ? <>
            <span>Period return: <strong>{percent(summary.totalReturn)}</strong></span>
            <span>Annualised volatility: <strong>{(summary.annualisedVolatility * 100).toFixed(1)}%</strong></span>
            <span>Maximum drawdown: <strong>{(summary.maxDrawdown * 100).toFixed(1)}%</strong></span>
          </> : null}
        </div>
        <div className="tei-sandbox-actions">
          <div><strong>Use this simulation in a portfolio</strong><span>Applies {chartTicker}’s latest sample close and date to your local portfolio valuation. No trade is created.</span></div>
          <button type="button" onClick={applyToPortfolio} disabled={!latestSample}>Apply sample price to portfolio <span aria-hidden="true">→</span></button>
        </div>
        <div className="tei-sandbox-actions">
          <div>
            <strong>Use this simulation in the Recommendation center</strong>
            <span>Sends a complete, internally consistent package for {chartTicker}: current price and 90-day trend from its history, liquidity from the TEI liquidity calculation on its sessions, and simulated fair value, ROE, debt-to-equity and dividend yield. Everything is labelled as simulation and is never mixed with real evidence.</span>
            {recommendationStatus === "error" ? <span role="alert" className="tei-sandbox-inline-error">{recommendationError}</span> : null}
          </div>
          <button type="button" onClick={sendToRecommendationCenter} disabled={recommendationStatus === "busy"}>{recommendationStatus === "busy" ? "Preparing…" : "Open in Recommendation center"} <span aria-hidden="true">→</span></button>
        </div>
        <div className="tei-sandbox-actions">
          <div><strong>Use this simulation in risk analysis</strong><span>Exports aligned daily returns for the first {basketSize} instruments, equally weighted, in the format of the Portfolio risk validation import (asset_id, weight, return_1 …). Open <Link href="/portfolio-risk">Portfolio risk</Link> and choose “Import aligned portfolio return series”, or inspect all instruments in <Link href="/portfolio-analytics">Portfolio analytics</Link>.</span></div>
          <div className="tei-sandbox-basket">
            <label>Instruments
              <select value={basketSize} onChange={event => setBasketSize(Number(event.target.value) as (typeof BASKET_SIZES)[number])}>
                {BASKET_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
            <button type="button" onClick={downloadReturnsCsv}>Export returns CSV</button>
          </div>
        </div>
      </section>

      <section className="tei-sandbox-card">
        <div className="tei-sandbox-section-heading">
          <div><h2>Observation explorer</h2><p>{number.format(filtered.length)} rows match the current filters.</p></div>
          <div className="tei-sandbox-explorer-controls">
            <label>Test instrument
              <select value={ticker} onChange={event => { setTicker(event.target.value); setPage(0); }}>
                <option value="ALL">All instruments</option>
                {SANDBOX_TICKERS.map(code => <option key={code} value={code}>{sampleLabel(code)}</option>)}
              </select>
            </label>
            <button type="button" className="tei-sandbox-export" onClick={downloadMarketCsv}>Export filtered CSV</button>
          </div>
        </div>
        <label className="tei-sandbox-search">Search instrument or date
          <input value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} placeholder="e.g. NMB-SIM or 2026-01" />
        </label>
        <div className="tei-sandbox-table-wrap">
          <table>
            <thead><tr>{["Trade date", "Instrument", "Open (TZS)", "High (TZS)", "Low (TZS)", "Close (TZS)", "Volume", "Turnover (TZS)"].map(label => <th key={label}>{label}</th>)}</tr></thead>
            <tbody>{pageRows.map(row => <tr key={`${row.ticker}-${row.tradeDate}`}>
              <td>{row.tradeDate}</td><td><strong>{row.ticker}</strong></td>
              <td>{number.format(row.open)}</td><td>{number.format(row.high)}</td>
              <td>{number.format(row.low)}</td><td><strong>{number.format(row.close)}</strong></td>
              <td>{number.format(row.volume)}</td><td>{number.format(row.turnover)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="tei-sandbox-pagination">
          <span>Showing {filtered.length ? page * pageSize + 1 : 0}–{Math.min((page + 1) * pageSize, filtered.length)} of {number.format(filtered.length)} observations</span>
          <div>
            <button type="button" disabled={page === 0} onClick={() => setPage(value => Math.max(0, value - 1))}>Previous</button>
            <span>Page {page + 1} of {totalPages}</span>
            <button type="button" disabled={page + 1 >= totalPages} onClick={() => setPage(value => Math.min(totalPages - 1, value + 1))}>Next</button>
          </div>
        </div>
      </section>
      <p className="tei-sandbox-footnote">Test-only route. The values on this page are deterministic UI fixtures and do not represent actual DSE historical prices, issuer performance, liquidity, or trading activity.</p>
    </main>
  );
}
