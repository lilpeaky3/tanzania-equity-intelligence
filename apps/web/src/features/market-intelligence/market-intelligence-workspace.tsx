"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  marketApi,
  type IngestionRun,
  type MarketBar,
  type MarketCoverage,
  type MarketImportResult,
  type MarketOverview,
  type MarketQuote,
  type MarketSeriesType,
  type MarketSource,
  type MarketUser,
} from "./market-intelligence-api";
import { TEILineChart } from "@/components/tei-line-chart";
import { TEICandlestickChart } from "@/components/tei-candlestick-chart";
import { toOhlcv } from "@/lib/tei-chart-model";
import {
  marketTrendRecommendationHandoff,
  saveRecommendationHandoff,
} from "@/features/recommendations/recommendation-handoff";
import { FIRST_TRADE_DATE, LAST_TRADE_DATE, MARKET_SOURCE, TICKERS, market, seriesFor, shareLabel, sourceName } from "@/features/market-data/market-data";

function display(value: unknown) {
  if (value === null || value === undefined || value === "") return "—";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export function MarketIntelligenceWorkspace() {
  const [user, setUser] = useState<MarketUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [sources, setSources] = useState<MarketSource[]>([]);
  const [coverage, setCoverage] = useState<MarketCoverage[]>([]);
  const [overview, setOverview] = useState<MarketOverview | null>(null);
  const [quotes, setQuotes] = useState<MarketQuote[]>([]);
  const [ingestionRuns, setIngestionRuns] = useState<IngestionRun[]>([]);
  const [bars, setBars] = useState<MarketBar[]>([]);
  const [importResult, setImportResult] = useState<MarketImportResult | null>(null);
  const [sourceCode, setSourceCode] = useState("DSE_OFFICIAL");
  const [seriesType, setSeriesType] = useState<MarketSeriesType>("equity_daily_bar");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [instrument, setInstrument] = useState(TICKERS[0]);
  const [start, setStart] = useState(FIRST_TRADE_DATE);
  const [end, setEnd] = useState(LAST_TRADE_DATE);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const recommendationHandoff = marketTrendRecommendationHandoff(instrument, bars);

  function useInRecommendation(event: React.MouseEvent<HTMLAnchorElement>) {
    if (!recommendationHandoff) return;
    try {
      saveRecommendationHandoff(recommendationHandoff);
    } catch {
      event.preventDefault();
      setError("Could not pass the sourced market observations to this browser session. Check browser storage permissions and try again.");
    }
  }

  const refresh = useCallback(async () => {
    const [sourceResult, coverageResult, overviewResult, quotesResult, ingestionResult] = await Promise.all([
      marketApi.sources(),
      marketApi.coverage(),
      marketApi.overview(),
      marketApi.quotes(),
      marketApi.ingestionStatus(),
    ]);
    setSources(sourceResult.sources);
    setCoverage(coverageResult.coverage);
    setOverview(overviewResult);
    setQuotes(quotesResult.quotes);
    setIngestionRuns(ingestionResult.runs);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/research-auth/session", { cache: "no-store" })
      .then(async response => {
        if (!response.ok) return null;
        const payload = await response.json() as { user?: MarketUser | null };
        return payload.user ?? null;
      })
      .then(nextUser => {
        if (active) {
          setUser(nextUser);
          if (nextUser) void refresh().catch(cause => setError(cause instanceof Error ? cause.message : "Could not load market data."));
        }
      })
      .catch(cause => { if (active) setError(cause instanceof Error ? cause.message : "Could not verify your session."); })
      .finally(() => { if (active) setAuthLoading(false); });
    return () => { active = false; };
  }, [refresh]);

  async function loadBars(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    setBusy(true); setError(""); setNotice(""); setBars([]);
    try {
      const result = await marketApi.bars(instrument.trim().toUpperCase(), start, end);
      setBars(result.records);
      setNotice(`${result.count} rights-filtered observations returned. ${result.rights_filter}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load observations.");
    } finally { setBusy(false); }
  }

  async function importCsv(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !csvFile) return;
    setBusy(true); setError(""); setNotice(""); setImportResult(null);
    try {
      const result = await marketApi.importCsv(sourceCode.trim().toUpperCase(), seriesType, csvFile);
      setImportResult(result);
      setNotice(`Import ${result.batch.status}: ${result.batch.accepted_count} accepted, ${result.batch.quarantined_count} quarantined, ${result.batch.duplicate_count} duplicate rows.`);
      setCsvFile(null);
      setFileInputKey(key => key + 1);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not import this CSV.");
    } finally { setBusy(false); }
  }

  async function signOut() {
    try {
      const response = await fetch("/api/research-auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Could not sign out. Try again.");
      setUser(null);
      setSources([]);
      setCoverage([]);
      setBars([]);
      setOverview(null);
      setQuotes([]);
      setIngestionRuns([]);
      window.dispatchEvent(new CustomEvent("tei-auth-change", { detail: null }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign out.");
    }
  }

  return (
    <main className="market-shell">
      <header className="market-header">
        <Link href="/" aria-label="TEI home">TEI</Link>
        <span>TANZANIA EQUITY INTELLIGENCE</span>
        <span className="market-header-status">{user ? "AUTHENTICATED SESSION" : "RESTRICTED DATA WORKSPACE"}</span>
      </header>
      <div className="market-content">
        <div className="market-title-row">
          <div><div className="market-kicker">DSE · MARKET INTELLIGENCE</div><h1>Market Intelligence Centre</h1>
            <p>Explore registered sources, data coverage and permitted historical equity observations.</p>
            <p><Link className="market-signin-link" href="/market-data">Open market data for every share, fund and bond</Link></p></div>
          <Link className="market-back" href="/">← Workspace overview</Link>
        </div>
        <MarketTicker />
        <section className="market-integrity">
          <strong>Evidence and rights controls are enforced</strong>
          <span>Analytics requests are served only from sources explicitly permitted for analytics. When a series has no coverage it is shown as missing.</span>
        </section>
        {error ? <p className="market-error" role="alert">{error}</p> : null}
        {notice ? <p className="market-notice" role="status">{notice}</p> : null}
        {authLoading ? <p className="market-empty" role="status">Checking your TEI sign-in session…</p> : !user ? (
          <>
            <MarketToday />
            <section className="market-card market-signin">
              <div className="market-kicker">VERIFIED DATA ACCESS</div><h2>Need official-source workflows?</h2>
              <p>Sign in with an assigned market-data role to inspect registered sources, rights-cleared observations and controlled CSV intake. <Link href="/data-sources" style={{ textDecoration: "underline" }}>See how DSE prices go live</Link>.</p>
              <Link className="market-signin-link" href="/login">Continue to TEI sign in</Link>
            </section>
          </>
        ) : (
          <>
            <section className="market-metrics">
              <article><span>REGISTERED SOURCES</span><strong>{sources.length}</strong></article>
              <article><span>COVERAGE SERIES</span><strong>{coverage.length}</strong></article>
              <article><span>LIVE / LATEST QUOTES</span><strong>{quotes.length}</strong></article>
              <article><span>OBSERVATIONS LOADED</span><strong>{bars.length}</strong></article>
            </section>
            <section className="market-card">
              <div className="market-kicker">MARKET OVERVIEW</div>
              <h2>Rights-cleared live and latest-available observations</h2>
              {quotes.length ? (
                <div className="market-table-wrap">
                  <table>
                    <thead><tr><th>Instrument</th><th>Kind</th><th>Close / last</th><th>Change</th><th>Volume</th><th>Turnover</th><th>Trade date</th><th>Source</th></tr></thead>
                    <tbody>
                      {quotes.map((quote, index) => (
                        <tr key={`${quote.instrument_code}-${index}`}>
                          <td><strong>{quote.instrument_code}</strong></td>
                          <td>{quote.data_kind ?? "latest_available"}</td>
                          <td>{display(quote.last_price ?? quote.close_price)}</td>
                          <td>{display(quote.percentage_change)}</td>
                          <td>{display(quote.volume)}</td>
                          <td>{display(quote.turnover)}</td>
                          <td>{display(quote.trade_date)}</td>
                          <td><strong>{display(quote.source_code)}</strong><small>{display(quote.captured_at)}</small></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="market-empty">No rights-cleared live or latest-available quotes are currently available. Missing quotes are not shown as zero.</p>
              )}
              {overview?.indices.length ? (
                <div className="market-table-wrap">
                  <table><thead><tr><th>Index</th><th>Level</th><th>Date</th><th>Source</th></tr></thead><tbody>
                    {overview.indices.map((index, row) => (
                      <tr key={`${display(index.index_code)}-${row}`}>
                        <td>{display(index.index_code)}</td>
                        <td><strong>{display(index.close_level)}</strong></td>
                        <td>{display(index.trade_date)}</td>
                        <td>{display(index.source_code)}<small>{display(index.captured_at)}</small></td>
                      </tr>
                    ))}
                  </tbody></table>
                </div>
              ) : null}
            </section>
            <section className="market-card">
              <div className="market-section-title"><div><div className="market-kicker">SOURCE REGISTER</div><h2>Data providers and permissions</h2></div>
                <button className="market-quiet" onClick={() => { setBusy(true); refresh().then(() => setNotice("Source register refreshed.")).catch(cause => setError(cause instanceof Error ? cause.message : "Refresh failed.")).finally(() => setBusy(false)); }} disabled={busy}>Refresh</button></div>
              {sources.length ? <div className="market-table-wrap"><table><thead><tr><th>Source</th><th>Rights status</th><th>Permitted uses</th></tr></thead><tbody>
                {sources.map((source, index) => <tr key={`${source.source_code}-${index}`}><td><strong>{source.source_code}</strong><small>{display(source.display_name)}</small></td><td>{display(source.rights_status ?? "unassessed")}</td><td>{Array.isArray(source.permitted_uses) ? source.permitted_uses.join(", ") : "Not specified"}</td></tr>)}
              </tbody></table></div> : <p className="market-empty">No registered sources were returned for this account.</p>}
            </section>
            <section className="market-card">
              <div className="market-kicker">DATA COVERAGE</div><h2>Available series</h2>
              {coverage.length ? <div className="market-table-wrap"><table><thead><tr><th>Series</th><th>Code</th><th>First date</th><th>Latest date</th><th>Records</th></tr></thead><tbody>
                {coverage.map((item, index) => <tr key={`${display(item.source_code)}-${display(item.series_type)}-${index}`}><td>{display(item.series_type)}</td><td>{display(item.series_code)}</td><td>{display(item.first_trade_date)}</td><td>{display(item.last_trade_date)}</td><td>{display(item.observation_count)}</td></tr>)}
              </tbody></table></div> : <p className="market-empty">No imported coverage is available yet. This is a data-availability status, not a market value of zero.</p>}
            </section>
            <section className="market-card">
              <div className="market-kicker">INGESTION STATUS</div><h2>Scheduled and manual runs</h2>
              {ingestionRuns.length ? (
                <div className="market-table-wrap">
                  <table><thead><tr><th>Started</th><th>Mode</th><th>Status</th><th>Instrument</th><th>Accepted</th><th>Duplicates</th><th>Conflicts</th><th>Failure</th></tr></thead><tbody>
                    {ingestionRuns.map(run => (
                      <tr key={run.id}>
                        <td>{display(run.started_at)}</td><td>{display(run.mode)}</td><td><strong>{display(run.status)}</strong></td>
                        <td>{display(run.instrument_code)}</td><td>{display(run.accepted_count)}</td><td>{display(run.duplicate_count)}</td>
                        <td>{display(run.conflict_count)}</td><td>{display(run.failure_reason)}</td>
                      </tr>
                    ))}
                  </tbody></table>
                </div>
              ) : <p className="market-empty">No live ingestion runs have been recorded.</p>}
            </section>
            <section className="market-card">
              <div className="market-kicker">CONTROLLED DATA INTAKE</div><h2>Import a source-registered CSV</h2>
              <p className="market-import-note">Imports require the global data-admin role. A successful capture does not grant analytics or publication rights; DSE_OFFICIAL remains unassessed unless rights are reviewed separately.</p>
              <form className="market-import-form" onSubmit={importCsv}>
                <label>Registered source code<input value={sourceCode} onChange={event => setSourceCode(event.target.value)} required maxLength={40} pattern="[A-Za-z][A-Za-z0-9_.-]{1,39}" /></label>
                <label>CSV series<select value={seriesType} onChange={event => setSeriesType(event.target.value as MarketSeriesType)}>
                  <option value="equity_daily_bar">Equity daily bars</option>
                  <option value="index_daily_level">Index daily levels</option>
                  <option value="equity_market_cap">Equity market capitalization</option>
                  <option value="market_daily_summary">Market daily summary</option>
                  <option value="bond_daily_trade">Bond daily trades</option>
                </select></label>
                <label className="market-file-label">CSV file<input key={fileInputKey} type="file" accept=".csv,text/csv" onChange={event => setCsvFile(event.target.files?.[0] ?? null)} required /></label>
                <button disabled={busy || !csvFile}>{busy ? "Importing…" : "Validate and import"}</button>
              </form>
              {importResult ? <div className="market-import-result" role="status">
                <strong>Import recorded · {importResult.batch.filename}</strong>
                <span>SHA-256 {importResult.batch.content_sha256} · {importResult.batch.accepted_count} accepted · {importResult.batch.quarantined_count} quarantined · {importResult.duplicates} duplicate rows</span>
                {importResult.quarantined.length ? <div className="market-table-wrap"><table><thead><tr><th>CSV row</th><th>Validation errors</th><th>Raw record</th></tr></thead><tbody>
                  {importResult.quarantined.map(row => <tr key={row.row_number}><td>{row.row_number}</td><td>{row.errors.join("; ")}</td><td><code>{JSON.stringify(row.raw_record)}</code></td></tr>)}
                </tbody></table></div> : <p className="market-empty">No rows were quarantined.</p>}
              </div> : null}
            </section>
            <section className="market-card">
              <div className="market-kicker">CONNECTED MARKET-DATA WORKFLOW</div><h2>Daily price history</h2><p>Enter a share code and two dates. Results are read from the stored market data.</p>
              <form className="market-query" onSubmit={loadBars}>
                <label>Instrument code<input value={instrument} onChange={event => setInstrument(event.target.value)} required maxLength={32} /></label>
                <label>From<input type="date" value={start} onChange={event => setStart(event.target.value)} required /></label>
                <label>To<input type="date" value={end} onChange={event => setEnd(event.target.value)} required /></label>
                <button disabled={busy || !instrument.trim() || !start || !end || end < start}>{busy ? "Loading…" : "Load observations"}</button>
              </form>
              {bars.length ? <>
                <DailyPriceChart instrument={instrument.trim().toUpperCase()} bars={bars} />
                <div className="market-table-wrap"><table><thead><tr><th>Date</th><th>Open</th><th>High</th><th>Low</th><th>Close</th><th>Volume</th><th>Turnover</th><th>Currency</th><th>Source record</th></tr></thead><tbody>
                  {bars.map((bar, index) => <tr key={`${bar.trade_date}-${index}`}><td>{bar.trade_date}</td><td>{display(bar.open_price)}</td><td>{display(bar.high_price)}</td><td>{display(bar.low_price)}</td><td><strong>{display(bar.close_price)}</strong></td><td>{display(bar.volume)}</td><td>{display(bar.turnover)}</td><td>{display(bar.currency_code)}</td><td><strong>{display(bar.source_code)}</strong><small>{display(bar.source_record_reference)}</small></td></tr>)}
                </tbody></table></div>
                {recommendationHandoff ? (
                  <div className="market-import-result">
                    <strong>90-day return: {Number(recommendationHandoff.priceTrendPct).toFixed(2)}%</strong>
                    <span>Derived from the rights-filtered close on {recommendationHandoff.trendSource?.split("; ")[2]}. The latest sourced close and trend can be carried into the Recommendation Center.</span>
                    <Link className="market-signin-link" href="/recommendations" onClick={useInRecommendation}>Use market data in recommendation</Link>
                  </div>
                ) : (
                  <p className="market-empty">Recommendation handoff needs a valid latest close, currency, and at least one observation at or before the 90-day comparison date.</p>
                )}
              </> : <p className="market-empty">Select an instrument and date range to query the permitted analytics series.</p>}
            </section>
            <div className="market-session-footer"><span>Signed in as {user.email ?? user.id}</span><button className="market-quiet" onClick={() => void signOut()}>Sign out</button></div>
          </>
        )}
      </div>
    </main>
  );
}


const tickerFormat = new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 2 });
const tickerPercent = new Intl.NumberFormat("en-TZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The latest close of every share, scrolling. */
function MarketTicker() {
  const tape = useMemo(() => TICKERS.flatMap((ticker) => {
    const [previous, current] = seriesFor(ticker).slice(-2);
    return current ? [{ ticker, price: current.close, change: (current.close / previous.close - 1) * 100 }] : [];
  }), []);
  const items = [...tape, ...tape];
  return (
    <section className="market-ticker" aria-label="Latest closing prices">
      <div className="market-ticker-heading">
        <strong>MARKET WATCH</strong>
        <span><i /> CLOSE OF {LAST_TRADE_DATE}</span>
      </div>
      <div className="market-ticker-window">
        <div className="market-ticker-track">
          {items.map((item, index) => {
            const direction = item.change > 0.0001 ? "up" : item.change < -0.0001 ? "down" : "flat";
            return (
              <div className={`market-ticker-item is-${direction}`} key={`${item.ticker}-${index}`} aria-hidden={index >= tape.length}>
                <strong title={shareLabel(item.ticker)}>{item.ticker}</strong>
                <b>{tickerFormat.format(item.price)} <small>TZS</small></b>
                <span>{direction === "up" ? "▲" : direction === "down" ? "▼" : "—"} {direction === "flat" ? "0.00" : tickerPercent.format(Math.abs(item.change))}%</span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="market-ticker-foot">Source: {sourceName(MARKET_SOURCE)}</div>
    </section>
  );
}

const priceNumberFormat = new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 2 });
const formatPrice = (value: number) => priceNumberFormat.format(value);

function DailyPriceChart({ instrument, bars }: { instrument: string; bars: MarketBar[] }) {
  const points = useMemo(
    () =>
      bars.flatMap((bar) => {
        const close = Number(bar.close_price);
        return Number.isFinite(close) ? [{ time: bar.trade_date, value: close }] : [];
      }),
    [bars],
  );
  const ohlc = useMemo(() => toOhlcv(bars), [bars]);
  const [view, setView] = useState<"line" | "candles">("line");
  if (!points.length) return null;
  const dates = points.map((point) => point.time).sort();
  return (
    <figure className="market-chart">
      <figcaption>
        {instrument} reported close history <span>Rights-filtered source observations only</span>
        {ohlc.length ? (
          <span className="tei-chart-segment tei-chart-view-toggle" role="group" aria-label="Chart type">
            <button aria-pressed={view === "line"} onClick={() => setView("line")} type="button">Line</button>
            <button aria-pressed={view === "candles"} onClick={() => setView("candles")} type="button">Candles</button>
          </span>
        ) : null}
      </figcaption>
      {view === "candles" && ohlc.length ? (
        <TEICandlestickChart
          ariaLabel={`${instrument} daily candlestick and volume chart from ${dates[0]} through ${dates[dates.length - 1]}`}
          data={ohlc}
          height={260}
          valueFormatter={formatPrice}
        />
      ) : (
        <TEILineChart
          ariaLabel={`${instrument} close-price history from ${dates[0]} through ${dates[dates.length - 1]}`}
          data={points}
          height={260}
          unavailableMessage="No valid close prices were returned for this range."
          valueFormatter={formatPrice}
        />
      )}
    </figure>
  );
}

function MarketToday() {
  const feed = market();
  const totals = feed.market.at(-1);
  const rows = TICKERS.map((ticker) => {
    const [previous, latest] = seriesFor(ticker).slice(-2);
    return { ...latest, changePct: (latest.close / previous.close - 1) * 100 };
  }).sort((a, b) => b.turnover - a.turnover);
  const whole = (value: number) => value.toLocaleString("en-TZ");
  return (
    <section className="market-card" aria-label="Latest session">
      <div className="market-kicker">LATEST SESSION · {LAST_TRADE_DATE}</div>
      <h2>Market overview</h2>
      {totals ? <div className="market-metrics">
        <article><span>MARKET VALUE · TZS BN</span><strong>{whole(Math.round(totals[0] / 1e9))}</strong></article>
        <article><span>TURNOVER · TZS M</span><strong>{whole(Math.round(totals[2] / 1e6))}</strong></article>
        <article><span>SHARES TRADED</span><strong>{whole(totals[3])}</strong></article>
        <article><span>DEALS</span><strong>{whole(totals[4])}</strong></article>
      </div> : null}
      <div className="market-table-wrap"><table><thead><tr><th>Share</th><th>Close (TZS)</th><th>Daily change</th><th>Volume</th><th>Turnover (TZS)</th><th>Deals</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.ticker}><td><strong>{shareLabel(row.ticker)}</strong></td><td>{whole(row.close)}</td><td>{row.changePct > 0 ? "+" : ""}{row.changePct.toFixed(2)}%</td><td>{whole(row.volume)}</td><td>{whole(row.turnover)}</td><td>{whole(row.dealCount)}</td></tr>)}</tbody>
      </table></div>
      <p className="market-empty">Source: {sourceName(MARKET_SOURCE)}. Bonds, funds and indices are on <Link href="/market-data" style={{ textDecoration: "underline" }}>Market data</Link>.</p>
    </section>
  );
}
