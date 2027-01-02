"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { TEILineChart } from "@/components/tei-line-chart";

import "./market-data.css";
import {
  FIRST_TRADE_DATE,
  LAST_TRADE_DATE,
  MARKET_SOURCE,
  TICKERS,
  TRADE_DATES,
  canonicalTickerFor,
  isListedShare,
  market,
  marketCsv,
  marketRows,
  returnsCsv,
  seriesFor,
  shareLabel,
  sourceName,
  summarise,
  type FeedInstrument,
} from "./market-data";
import { sendShareEvidence } from "./share-evidence";

const number = new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 2 });
const whole = new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 0 });
const fixed = (value: number, digits = 2) => value.toLocaleString("en-TZ", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const billions = (value: number) => `${fixed(value / 1e9)} bn`;
const percent = (value: number, digits = 1) => `${value > 0 ? "+" : ""}${(value * 100).toFixed(digits)}%`;
const tone = (change: number | null) => change === null || change === 0 ? "" : change > 0 ? "up" : "down";
const pendingPortfolioPriceKey = "tei.portfolio-studio.pending-market-price.v1";
const BASKET_SIZES = [2, 5, 10, 20] as const;
const PAGE_SIZE = 50;
const TABS = [["shares", "Shares"], ["funds", "Funds"], ["bonds", "Bonds"], ["indices", "Indices"]] as const;
type Tab = (typeof TABS)[number][0];
const BOND_KINDS: Record<string, string> = { treasury: "Treasury", corporate: "Corporate", green: "Green", sukuk: "Sukuk", infrastructure: "Infrastructure", subnational: "Subnational" };

function downloadText(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  // Revoking immediately can cancel the download in some browsers.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One line of the daily list: the session's bar and the change from the close before it. */
function dayRow(item: FeedInstrument, step: number) {
  const bar = item.bars[step - item.from];
  if (!bar) return null;
  const before = item.bars[step - item.from - 1]?.[3];
  return { code: item.code, name: item.name, bar, change: before ? bar[3] / before - 1 : null };
}

function Change({ value }: { value: number | null }) {
  return <td className={`num ${tone(value)}`}>{value === null ? "—" : percent(value, 2)}</td>;
}

function DailyList({ tab, step }: { tab: Tab; step: number }) {
  const feed = market();
  if (tab === "indices") return <table>
    <thead><tr><th>Index</th><th className="num">Level</th><th className="num">Change</th><th className="num">Since {FIRST_TRADE_DATE}</th></tr></thead>
    <tbody>{feed.indices.map((index) => {
      const level = index.levels[step], before = index.levels[step - 1], first = index.levels.find((value) => value !== null);
      return <tr key={index.code}><td><strong>{index.name}</strong><small>{index.code}</small></td><td className="num"><strong>{level ? fixed(level) : "—"}</strong></td>
        <Change value={level && before ? level / before - 1 : null} /><Change value={level && first ? level / first - 1 : null} /></tr>;
    })}</tbody>
  </table>;

  if (tab === "bonds") return <table>
    <thead><tr><th>Bond</th><th>Type</th><th className="num">Coupon</th><th>Matures</th><th>Last trade</th><th className="num">Clean price</th><th className="num">Yield</th><th className="num">Face value</th><th className="num">Turnover</th></tr></thead>
    <tbody>{feed.bonds.map((bond) => {
      const last = bond.trades.findLast((trade) => trade[0] <= step);
      return <tr key={bond.code}><td><strong>{bond.name}</strong><small>{bond.code}</small></td><td>{BOND_KINDS[bond.kind] ?? bond.kind}</td><td className="num">{fixed(bond.coupon)}%</td><td>{bond.matures}</td>
        {last ? <><td>{feed.dates[last[0]]}</td><td className="num"><strong>{fixed(last[1], 4)}</strong></td><td className="num">{fixed(last[2])}%</td><td className="num">{bond.currency} {whole.format(last[3])}</td><td className="num">{bond.currency} {whole.format(last[4])}</td></>
          : <td colSpan={5}>No trade yet</td>}</tr>;
    })}</tbody>
  </table>;

  const shares = new Map(feed.shares.map((share) => [share.code, share]));
  const rows = (tab === "funds" ? feed.funds : feed.shares).flatMap((item) => dayRow(item, step) ?? [])
    .sort((a, b) => b.bar[5] - a.bar[5] || a.code.localeCompare(b.code));
  return <table>
    <thead><tr><th>{tab === "funds" ? "Fund" : "Company"}</th><th className="num">Open</th><th className="num">High</th><th className="num">Low</th><th className="num">Close</th><th className="num">Change</th><th className="num">Volume</th><th className="num">Turnover</th><th className="num">Deals</th>{tab === "shares" ? <th className="num">Market value</th> : null}</tr></thead>
    <tbody>{rows.map(({ code, name, bar, change }) => <tr key={code}>
      <td><strong>{code}</strong><small>{name}</small></td>
      <td className="num">{number.format(bar[0])}</td><td className="num">{number.format(bar[1])}</td><td className="num">{number.format(bar[2])}</td><td className="num"><strong>{number.format(bar[3])}</strong></td>
      <Change value={change} />
      <td className="num">{whole.format(bar[4])}</td><td className="num">{whole.format(bar[5])}</td><td className="num">{whole.format(bar[6])}</td>
      {tab === "shares" ? <td className="num">{billions(bar[3] * (shares.get(code)?.sharesInIssue ?? 0))}</td> : null}
    </tr>)}</tbody>
  </table>;
}

export default function MarketDataPage() {
  const router = useRouter();
  const feed = market();
  const [tab, setTab] = useState<Tab>("shares");
  const [step, setStep] = useState(TRADE_DATES.length - 1);
  // The chart and the history table are independent: the table can list every share while the
  // chart always shows exactly one.
  const [chartTicker, setChartTicker] = useState(() => {
    const asked = new URLSearchParams(window.location.search).get("instrument") ?? "";
    return isListedShare(asked) ? canonicalTickerFor(asked) : TICKERS[0];
  });
  const [ticker, setTicker] = useState("ALL");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [recommendationStatus, setRecommendationStatus] = useState<"idle" | "busy" | "error">("idle");
  const [recommendationError, setRecommendationError] = useState("");
  const [basketSize, setBasketSize] = useState<(typeof BASKET_SIZES)[number]>(10);

  const allRows = useMemo(() => marketRows(), []);
  const filtered = useMemo(() => allRows.filter((row) =>
    (ticker === "ALL" || row.ticker === ticker) &&
    (!query || row.tradeDate.includes(query) || shareLabel(row.ticker).toLowerCase().includes(query.toLowerCase()))
  ), [allRows, ticker, query]);
  const pageRows = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));

  const isFund = feed.funds.some((fund) => fund.code === chartTicker);
  const chartSeries = useMemo(() => seriesFor(chartTicker), [chartTicker]);
  const chartData = useMemo(() => chartSeries.map((row) => ({ time: row.tradeDate, value: row.close })), [chartSeries]);
  const summary = useMemo(() => summarise(chartSeries.map((row) => row.close)), [chartSeries]);
  // Always the true latest close, whatever the table filters are.
  const latest = chartSeries.at(-1) ?? null;
  const day = feed.market[step];
  const allShare = feed.indices.find((index) => index.code === "DSEI")?.levels;
  const level = allShare?.[step], levelBefore = allShare?.[step - 1];
  const indexChange = level && levelBefore ? level / levelBefore - 1 : null;

  function applyToPortfolio() {
    if (!latest) return;
    sessionStorage.setItem(pendingPortfolioPriceKey, JSON.stringify({ assetId: latest.ticker, price: latest.close, asOf: latest.tradeDate, sourceCode: MARKET_SOURCE }));
    router.push("/portfolio-studio?source=market");
  }

  async function sendToRecommendationCenter() {
    setRecommendationStatus("busy");
    setRecommendationError("");
    try {
      await sendShareEvidence(chartTicker);
      router.push("/recommendations");
    } catch (cause) {
      setRecommendationStatus("error");
      setRecommendationError(cause instanceof Error ? cause.message : "The figures could not be prepared. Try again.");
    }
  }

  return (
    <main className="tei-market">
      <div className="tei-market-heading">
        <div>
          <h1>Market data</h1>
          <p>Every share, fund and bond, session by session. Source: {sourceName(MARKET_SOURCE)}.</p>
        </div>
        <div className="tei-market-heading-actions"><Link href="/portfolio-analytics" className="tei-market-back">Portfolio analytics</Link><Link href="/market-intelligence" className="tei-market-back">Market intelligence</Link></div>
      </div>

      <section className="tei-market-card">
        <div className="tei-market-section-heading">
          <div><h2>Session of {TRADE_DATES[step]}</h2><p>{day ? `${whole.format(day[4])} deals across the market.` : "No market summary for this session."}</p></div>
          <div className="tei-market-session">
            <button type="button" aria-label="Previous session" disabled={step === 0} onClick={() => setStep((value) => value - 1)}>‹</button>
            <label>Session
              <select value={step} onChange={(event) => setStep(Number(event.target.value))}>
                {TRADE_DATES.map((date, index) => <option key={date} value={index}>{date}</option>).reverse()}
              </select>
            </label>
            <button type="button" aria-label="Next session" disabled={step === TRADE_DATES.length - 1} onClick={() => setStep((value) => value + 1)}>›</button>
          </div>
        </div>
        <dl className="tei-market-metrics">
          <div><dt>All Share Index</dt><dd>{level ? fixed(level) : "—"} <small className={tone(indexChange)}>{indexChange === null ? "" : percent(indexChange, 2)}</small></dd></div>
          <div><dt>Market value (TZS)</dt><dd>{day ? billions(day[0]) : "—"}</dd></div>
          <div><dt>Share turnover (TZS)</dt><dd>{day ? billions(day[2]) : "—"}</dd></div>
          <div><dt>Shares traded</dt><dd>{day ? whole.format(day[3]) : "—"}</dd></div>
        </dl>
        <div className="tei-market-tabs" role="group" aria-label="Instruments">
          {TABS.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>{label} <small>{{ shares: feed.shares, funds: feed.funds, bonds: feed.bonds, indices: feed.indices }[id].length}</small></button>)}
        </div>
        <div className="tei-market-table-wrap" tabIndex={0} role="region" aria-label={`${TABS.find(([id]) => id === tab)![1]} for ${TRADE_DATES[step]}`}><DailyList tab={tab} step={step} /></div>
        <p className="tei-market-footnote">{tab === "bonds" ? "Each line shows the latest trade on or before this session. Prices are clean, per 100 of face value." : tab === "indices" ? "Index levels at the close." : "Prices are in TZS. The close is the volume-weighted average price, and it stays the same on a day without enough trading."}</p>
      </section>

      <section className="tei-market-card">
        <div className="tei-market-section-heading">
          <div><h2>Price history</h2><p>{TRADE_DATES.length} sessions, from {FIRST_TRADE_DATE} to {LAST_TRADE_DATE}.</p></div>
          <label>Share or fund
            <select value={chartTicker} onChange={(event) => setChartTicker(event.target.value)}>
              <optgroup label="Shares">{TICKERS.map((code) => <option key={code} value={code}>{shareLabel(code)}</option>)}</optgroup>
              <optgroup label="Funds">{feed.funds.map((fund) => <option key={fund.code} value={fund.code}>{fund.name} ({fund.code})</option>)}</optgroup>
            </select>
          </label>
        </div>
        <div className="tei-market-chart">
          <TEILineChart ariaLabel={`Closing prices of ${chartTicker}`} data={chartData} height={300} valueFormatter={(value) => number.format(value)} />
        </div>
        <div className="tei-market-chart-meta">
          <span>Latest close: <strong>{latest ? `TZS ${number.format(latest.close)} (${latest.tradeDate})` : "—"}</strong></span>
          {summary ? <>
            <span>Period return: <strong>{percent(summary.totalReturn)}</strong></span>
            <span>Annualised volatility: <strong>{(summary.annualisedVolatility * 100).toFixed(1)}%</strong></span>
            <span>Maximum drawdown: <strong>{(summary.maxDrawdown * 100).toFixed(1)}%</strong></span>
          </> : null}
        </div>
        {isFund ? null : <>
          <div className="tei-market-actions">
            <div><strong>Value your portfolio with this price</strong><span>Uses the latest close of {chartTicker} in Portfolio Management. No trade is created.</span></div>
            <button type="button" onClick={applyToPortfolio} disabled={!latest}>Use this price</button>
          </div>
          <div className="tei-market-actions">
            <div>
              <strong>Test {chartTicker} in the Recommendation center</strong>
              <span>Sends its price, 90-day trend, liquidity and company figures as one package.</span>
              {recommendationStatus === "error" ? <span role="alert" className="tei-market-inline-error">{recommendationError}</span> : null}
            </div>
            <button type="button" onClick={sendToRecommendationCenter} disabled={recommendationStatus === "busy"}>{recommendationStatus === "busy" ? "Preparing…" : "Open in Recommendation center"}</button>
          </div>
        </>}
      </section>

      <section className="tei-market-card">
        <div className="tei-market-section-heading">
          <div><h2>Full history</h2><p>{number.format(filtered.length)} rows match.</p></div>
          <div className="tei-market-explorer-controls">
            <label>Share
              <select value={ticker} onChange={(event) => { setTicker(event.target.value); setPage(0); }}>
                <option value="ALL">All shares</option>
                {TICKERS.map((code) => <option key={code} value={code}>{shareLabel(code)}</option>)}
              </select>
            </label>
            <button type="button" className="tei-market-export" onClick={() => downloadText("tei-market-data.csv", marketCsv(filtered))}>Export CSV</button>
          </div>
        </div>
        <label className="tei-market-search">Search company or date
          <input value={query} onChange={(event) => { setQuery(event.target.value); setPage(0); }} placeholder="For example NMB or 2026-01" />
        </label>
        <div className="tei-market-table-wrap" tabIndex={0} role="region" aria-label="Full price history">
          <table>
            <thead><tr><th>Date</th><th>Share</th>{["Open", "High", "Low", "Close", "Volume", "Turnover", "Deals"].map((label) => <th className="num" key={label}>{label}</th>)}</tr></thead>
            <tbody>{pageRows.map((row) => <tr key={`${row.ticker}-${row.tradeDate}`}>
              <td>{row.tradeDate}</td><td><strong>{row.ticker}</strong></td>
              {[row.open, row.high, row.low].map((value, index) => <td className="num" key={index}>{number.format(value)}</td>)}
              <td className="num"><strong>{number.format(row.close)}</strong></td>
              {[row.volume, row.turnover, row.dealCount].map((value, index) => <td className="num" key={index}>{whole.format(value)}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
        <div className="tei-market-pagination">
          <span>Showing {filtered.length ? page * PAGE_SIZE + 1 : 0}–{Math.min((page + 1) * PAGE_SIZE, filtered.length)} of {number.format(filtered.length)}</span>
          <div>
            <button type="button" disabled={page === 0} onClick={() => setPage((value) => Math.max(0, value - 1))}>Previous</button>
            <span>Page {page + 1} of {totalPages}</span>
            <button type="button" disabled={page + 1 >= totalPages} onClick={() => setPage((value) => Math.min(totalPages - 1, value + 1))}>Next</button>
          </div>
        </div>
        <div className="tei-market-actions">
          <div><strong>Daily returns for risk analysis</strong><span>Equal weights across the first {basketSize} shares, in the layout that <Link href="/portfolio-model">Portfolio model</Link> imports.</span></div>
          <div className="tei-market-basket">
            <label>Shares
              <select value={basketSize} onChange={(event) => setBasketSize(Number(event.target.value) as (typeof BASKET_SIZES)[number])}>
                {BASKET_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}
              </select>
            </label>
            <button type="button" onClick={() => downloadText(`tei-returns-${basketSize}-shares.csv`, returnsCsv(TICKERS.slice(0, basketSize)))}>Export returns CSV</button>
          </div>
        </div>
      </section>
    </main>
  );
}
