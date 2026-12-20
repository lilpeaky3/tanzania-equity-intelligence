"use client";

import { useMemo, useState } from "react";
import Link from "next/link";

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
const start = new Date("2025-01-01T00:00:00Z");
const rows: Row[] = tickers.flatMap((ticker, issuerIndex) =>
  Array.from({ length: 250 }, (_, dayIndex) => {
    const day = new Date(start);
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

  function downloadCsv() {
    const header = "ticker,trade_date,open_tzs,high_tzs,low_tzs,close_tzs,volume,traded_value_tzs,currency,data_classification,is_live_market_data";
    const lines = filtered.map(row => [
      row.ticker, row.tradeDate, row.open, row.high, row.low, row.close,
      row.volume, row.turnover, "TZS", "SYNTHETIC_TEST_DATA", "false",
    ].join(","));
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "tei-synthetic-market-data.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="mx-auto grid w-full max-w-7xl gap-6 p-4 pb-12 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[.18em] text-emerald-700">TEI · Testing workspace</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">DSE Data Sandbox</h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">Explore a 10,000-row synthetic market dataset before connecting a licensed DSE feed.</p>
        </div>
        <Link href="/market-intelligence" className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Back to Market Intelligence</Link>
      </div>

      <section className="rounded-xl border border-amber-300 bg-amber-50 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-amber-200 px-3 py-1 text-xs font-bold text-amber-900">SYNTHETIC TEST DATA</span>
          <strong className="text-sm text-amber-950">Not official DSE data · Not live prices</strong>
        </div>
        <p className="mt-2 text-sm leading-6 text-amber-900">These deterministic sample observations are generated for UI and interaction testing. They are isolated in this browser view and are not written to production market tables, used for recommendations, or represented as real exchange activity.</p>
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Observations", number.format(rows.length)],
          ["Test instruments", number.format(tickers.length)],
          ["Observations per instrument", "250"],
          ["Data classification", "Synthetic"],
        ].map(([label, value]) => (
          <article key={label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
          </article>
        ))}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Historical price preview</h2>
            <p className="mt-1 text-xs text-slate-500">Last 60 generated observations for the selected test instrument.</p>
          </div>
          <label className="grid gap-1 text-xs font-semibold text-slate-600">Test instrument
            <select value={ticker} onChange={event => { setTicker(event.target.value); setPage(0); }} className="min-w-44 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900">
              <option value="ALL">All instruments</option>
              {tickers.map(code => <option key={code} value={code}>{code}</option>)}
            </select>
          </label>
        </div>
        <div className="mt-5 overflow-hidden rounded-lg bg-slate-50 p-3">
          <svg viewBox="0 0 760 180" role="img" aria-label={`Synthetic closing price chart for ${ticker === "ALL" ? "SYNTH01" : ticker}`} className="h-auto w-full">
            {[30, 90, 150].map(y => <line key={y} x1="0" x2="760" y1={y} y2={y} stroke="#dbe5e1" strokeDasharray="4 5" />)}
            <polyline points={points} fill="none" stroke="#16836d" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div className="flex justify-between text-xs text-slate-500"><span>Earlier</span><span>Latest sample</span></div>
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600">
          <span>Latest sample close: <strong className="text-slate-900">{chartRows.length ? money(chartRows[chartRows.length - 1].close) : "—"}</strong></span>
          <span>Sample range: <strong className="text-slate-900">{chartRows.length ? `${money(min)} – ${money(max)}` : "—"}</strong></span>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h2 className="text-lg font-semibold text-slate-900">Observation explorer</h2><p className="mt-1 text-xs text-slate-500">{number.format(filtered.length)} rows match the current filters.</p></div>
          <button type="button" onClick={downloadCsv} className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-900">Export filtered CSV</button>
        </div>
        <div className="mt-4 max-w-sm">
          <label className="grid gap-1 text-xs font-semibold text-slate-600">Search instrument or date
            <input value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} placeholder="e.g. SYNTH01 or 2025-01" className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900" />
          </label>
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[850px] border-collapse text-left text-xs">
            <thead><tr className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500">
              {["Trade date", "Instrument", "Open (TZS)", "High (TZS)", "Low (TZS)", "Close (TZS)", "Volume", "Turnover (TZS)"].map(label => <th key={label} className="border-b border-slate-200 px-3 py-3 font-bold">{label}</th>)}
            </tr></thead>
            <tbody>{pageRows.map((row, index) => <tr key={`${row.ticker}-${row.tradeDate}-${index}`} className="odd:bg-white even:bg-slate-50/70">
              <td className="border-b border-slate-100 px-3 py-3 tabular-nums">{row.tradeDate}</td>
              <td className="border-b border-slate-100 px-3 py-3 font-semibold text-slate-800">{row.ticker}</td>
              <td className="border-b border-slate-100 px-3 py-3 tabular-nums">{number.format(row.open)}</td>
              <td className="border-b border-slate-100 px-3 py-3 tabular-nums">{number.format(row.high)}</td>
              <td className="border-b border-slate-100 px-3 py-3 tabular-nums">{number.format(row.low)}</td>
              <td className="border-b border-slate-100 px-3 py-3 font-semibold tabular-nums">{number.format(row.close)}</td>
              <td className="border-b border-slate-100 px-3 py-3 tabular-nums">{number.format(row.volume)}</td>
              <td className="border-b border-slate-100 px-3 py-3 tabular-nums">{number.format(row.turnover)}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <span>Showing {filtered.length ? page * pageSize + 1 : 0}–{Math.min((page + 1) * pageSize, filtered.length)} of {number.format(filtered.length)} observations</span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={page === 0} onClick={() => setPage(value => Math.max(0, value - 1))} className="rounded-md border border-slate-300 px-3 py-2 font-semibold disabled:opacity-40">Previous</button>
            <span>Page {page + 1} of {totalPages}</span>
            <button type="button" disabled={page + 1 >= totalPages} onClick={() => setPage(value => Math.min(totalPages - 1, value + 1))} className="rounded-md border border-slate-300 px-3 py-2 font-semibold disabled:opacity-40">Next</button>
          </div>
        </div>
      </section>
      <p className="text-xs leading-5 text-slate-500">Test-only route. The values on this page are deterministic UI fixtures and do not represent actual DSE historical prices, issuer performance, liquidity, or trading activity.</p>
    </main>
  );
}
