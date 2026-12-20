"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import "./market-data-sandbox.css";

type Row = {
  tradeDate: string;
  ticker: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  turnover: number;
};

const tickers = Array.from({ length: 40 }, (_, index) => `SYNTH${String(index + 1).padStart(2, "0")}`);
const firstDate = new Date("2025-01-01T00:00:00Z");
const rows: Row[] = tickers.flatMap((ticker, issuerIndex) =>
  Array.from({ length: 250 }, (_, dayIndex) => {
    const day = new Date(firstDate);
    day.setUTCDate(day.getUTCDate() + dayIndex);
    const close = 100 + issuerIndex * 25 + ((dayIndex * 17 + issuerIndex * 11) % 83);
    const open = close - ((dayIndex + issuerIndex) % 5);
    const high = close + 2 + ((dayIndex + issuerIndex) % 4);
    const low = Math.max(1, open - 2 - ((dayIndex * 3 + issuerIndex) % 3));
    const volume = 1000 + dayIndex * 137 + issuerIndex * 53;
    return {
      tradeDate: day.toISOString().slice(0, 10),
      ticker,
      open,
      high,
      low,
      close,
      volume,
      turnover: close * volume,
    };
  }),
).sort((a, b) => b.tradeDate.localeCompare(a.tradeDate) || a.ticker.localeCompare(b.ticker));

const number = new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 2 });
const money = (value: number) => `TZS ${number.format(value)}`;
const pendingPortfolioPriceKey = "tei.portfolio-studio.pending-market-price.v1";

export default function MarketDataSandboxPage() {
  const [ticker, setTicker] = useState("SYNTH01");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = 50;
  const filtered = useMemo(() => rows.filter(row =>
    (ticker === "ALL" || row.ticker === ticker) &&
    (!query || row.tradeDate.includes(query) || row.ticker.toLowerCase().includes(query.toLowerCase()))
  ), [ticker, query]);
  const pageRows = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const chartRows = filtered.filter(row => row.ticker === (ticker === "ALL" ? "SYNTH01" : ticker)).slice().reverse().slice(-60);
  const min = Math.min(...chartRows.map(row => row.close));
  const max = Math.max(...chartRows.map(row => row.close));
  const points = chartRows.map((row, index) => {
    const x = chartRows.length < 2 ? 0 : index / (chartRows.length - 1) * 760;
    const y = 150 - ((row.close - min) / Math.max(1, max - min)) * 120;
    return `${x},${y}`;
  }).join(" ");
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const latestSample = chartRows.at(-1) ?? null;

  function applyToPortfolio() {
    if (!latestSample) return;
    sessionStorage.setItem(pendingPortfolioPriceKey, JSON.stringify({ assetId: latestSample.ticker, price: latestSample.close, asOf: latestSample.tradeDate, sourceCode: "TEI_SYNTHETIC_DEMO" }));
    window.location.assign("/portfolio-studio?source=synthetic");
  }

  function downloadCsv() {
    const header = "instrument_code,trade_date,open_price,high_price,low_price,close_price,volume,turnover,deal_count,currency_code,source_record_reference";
    const lines = filtered.map(row => [
      row.ticker, row.tradeDate, row.open, row.high, row.low, row.close,
      row.volume, row.turnover, Math.max(1, Math.round(row.volume / 100)), "TZS", `TEI-SYNTHETIC-DEMO:${row.ticker}:${row.tradeDate}`,
    ].join(","));
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "tei-synthetic-demo-market-data.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="tei-sandbox">
      <div className="tei-sandbox-heading">
        <div>
          <p className="tei-sandbox-kicker">TEI · TESTING WORKSPACE</p>
          <h1>DSE Data Sandbox</h1>
          <p>Explore a 10,000-row synthetic market dataset before connecting a licensed DSE feed.</p>
        </div>
        <Link href="/market-intelligence" className="tei-sandbox-back">Back to Market Intelligence</Link>
      </div>

      <section className="tei-sandbox-warning">
        <div><span>SYNTHETIC SIMULATION</span><strong>Simulated market prices · Not official DSE quotes</strong></div>
        <p>TEI treats these generated observations as active sample market inputs inside this simulation, so you can explore charts, filters, exports and portfolio valuations without special market-data permissions. They remain synthetic, are not exchange-reported and must not be used as evidence of actual market activity or investment performance.</p>
      </section>

      <section className="tei-sandbox-metrics">
        <article><span>OBSERVATIONS</span><strong>{number.format(rows.length)}</strong></article>
        <article><span>TEST INSTRUMENTS</span><strong>{number.format(tickers.length)}</strong></article>
        <article><span>OBSERVATIONS PER INSTRUMENT</span><strong>250</strong></article>
        <article><span>DATA CLASSIFICATION</span><strong>Synthetic</strong></article>
      </section>

      <section className="tei-sandbox-card">
        <div className="tei-sandbox-section-heading">
          <div><h2>Historical price preview</h2><p>Last 60 generated observations for the selected test instrument.</p></div>
          <label>Test instrument
            <select value={ticker} onChange={event => { setTicker(event.target.value); setPage(0); }}>
              <option value="ALL">All instruments</option>
              {tickers.map(code => <option key={code} value={code}>{code}</option>)}
            </select>
          </label>
        </div>
        <div className="tei-sandbox-chart">
          <svg viewBox="0 0 760 180" role="img" aria-label={`Synthetic closing price chart for ${ticker === "ALL" ? "SYNTH01" : ticker}`}>
            {[30, 90, 150].map(y => <line key={y} x1="0" x2="760" y1={y} y2={y} />)}
            <polyline points={points} />
          </svg>
          <div><span>Earlier</span><span>Latest sample</span></div>
        </div>
        <div className="tei-sandbox-chart-meta">
          <span>Latest simulated close: <strong>{latestSample ? money(latestSample.close) : "—"}</strong></span>
          <span>Sample range: <strong>{chartRows.length ? `${money(min)} – ${money(max)}` : "—"}</strong></span>
        </div>
        <div className="tei-sandbox-actions">
          <div><strong>Use this simulation in a portfolio</strong><span>Applies the selected instrument’s latest sample close and date to your local portfolio valuation. No trade is created.</span></div>
          <button type="button" onClick={applyToPortfolio} disabled={!latestSample}>Apply sample price to portfolio <span aria-hidden="true">→</span></button>
        </div>
      </section>

      <section className="tei-sandbox-card">
        <div className="tei-sandbox-section-heading">
          <div><h2>Observation explorer</h2><p>{number.format(filtered.length)} rows match the current filters.</p></div>
          <button type="button" className="tei-sandbox-export" onClick={downloadCsv}>Export filtered CSV</button>
        </div>
        <label className="tei-sandbox-search">Search instrument or date
          <input value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} placeholder="e.g. SYNTH01 or 2025-01" />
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


test("sandbox applies a selected synthetic close to the local portfolio without creating a trade", async ({ page }) => {
  await page.goto("/market-data-sandbox");
  await page.getByLabel("Test instrument").selectOption("SYNTH02");
  await page.getByRole("button", { name: "Apply sample price to portfolio" }).click();
  await expect(page).toHaveURL(/\\/portfolio-studio\\?source=synthetic/);
  await expect(page.getByRole("status")).toContainText("Applied SYNTH02 synthetic sample close");
  await expect(page.getByLabel("Asset ID").nth(1)).toHaveValue("SYNTH02");
  await expect(page.getByLabel("Price date")).toHaveValue("2025-09-07");
  await expect(page.getByText("No transactions yet. Record a purchase, sale or dividend to create holdings.")).toBeVisible();
});
