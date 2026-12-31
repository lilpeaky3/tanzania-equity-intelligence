"use client";

import { sampleLabel } from "@/features/market-data-sandbox/synthetic-market-names";
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { postBuyHoldSellRecommendation, type BuyHoldSellRecommendationResult } from "@/lib/calculation-api";
import { SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE, SANDBOX_TICKERS } from "@/features/market-data-sandbox/synthetic-market-constants";
import { exactWeights, returnsCsv } from "@/features/market-data-sandbox/synthetic-market-data";
import {
  isSandboxAsset,
  sandboxBuy,
  sandboxLatestQuote,
  sandboxPrice,
  sandboxQuote,
  sandboxRiskBasket,
  sandboxSamplePortfolio,
  sandboxSignalRequest,
} from "@/features/market-data-sandbox/sandbox-portfolio";
import type { PortfolioPrice, PortfolioTransaction } from "./portfolio-studio-model";

type Signal = { result: BuyHoldSellRecommendationResult } | { error: string };

type Props = {
  portfolio: string;
  holdings: ReadonlyArray<{ assetId: string; weightPercent: number | null }>;
  sandboxTransactionCount: number;
  onAdd: (transactions: PortfolioTransaction[], prices: PortfolioPrice[]) => void;
  onRefreshPrices: () => void;
  onRemove: () => void;
  onNotify: (message: string, isError?: boolean) => void;
};

const money = (n: number) => new Intl.NumberFormat("en-TZ", { style: "currency", currency: "TZS", maximumFractionDigits: 0 }).format(n);

export function SandboxHoldingsPanel({ portfolio, holdings, sandboxTransactionCount, onAdd, onRefreshPrices, onRemove, onNotify }: Props) {
  const [ticker, setTicker] = useState(SANDBOX_TICKERS[0]);
  const [date, setDate] = useState("2026-03-02");
  const [quantity, setQuantity] = useState("100");
  const [signals, setSignals] = useState<Record<string, Signal>>({});
  const [checking, setChecking] = useState(false);

  const quote = useMemo(() => sandboxQuote(ticker, date), [ticker, date]);
  const qty = Number(quantity);
  const held = useMemo(() => holdings.filter((h) => isSandboxAsset(h.assetId)), [holdings]);

  function addBuy(event: FormEvent) {
    event.preventDefault();
    const built = sandboxBuy({ portfolio, ticker, date, quantity: qty, id: crypto.randomUUID() });
    if ("error" in built) { onNotify(built.error, true); return; }
    const latest = sandboxLatestQuote(ticker);
    onAdd([built.transaction], latest ? [sandboxPrice(portfolio, ticker, latest)] : []);
    onNotify(`Added BUY ${qty.toLocaleString("en-TZ")} ${ticker} at ${money(built.quote.close)} (sandbox close ${built.quote.date}) to ${portfolio}. Synthetic test data, valued at the latest sandbox close.`);
  }

  function loadSample() {
    const sample = sandboxSamplePortfolio(portfolio, () => crypto.randomUUID());
    onAdd(sample.transactions, sample.prices);
    onNotify(`Added a sandbox sample portfolio to ${portfolio}: ${sample.transactions.length} transactions across ${sample.prices.length} instruments, with buys, part-sales and dividends. Synthetic test data.`);
  }

  async function checkSignals() {
    setChecking(true);
    const next: Record<string, Signal> = {};
    for (const holding of held) {
      const request = sandboxSignalRequest(holding.assetId);
      if (!request) { next[holding.assetId] = { error: "No sandbox data for this instrument." }; continue; }
      try {
        const { result } = await postBuyHoldSellRecommendation(request);
        next[holding.assetId] = { result };
      } catch (cause) {
        next[holding.assetId] = { error: cause instanceof Error ? cause.message : "The recommendation service could not be reached." };
      }
    }
    setSignals(next);
    setChecking(false);
  }

  function downloadRiskCsv() {
    const basket = sandboxRiskBasket(held);
    if (basket.length === 0) { onNotify("Hold at least one sandbox instrument with a valuation price to export a risk file.", true); return; }
    const csv = returnsCsv(basket.map((b) => b.ticker), exactWeights(basket.map((b) => b.weight)));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = `tei-sandbox-portfolio-risk-${basket.length}-assets.csv`; link.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${basket.length} sandbox holdings, weighted as held, for Portfolio risk → Import aligned portfolio return series.${held.length < holdings.length ? " Non-sandbox holdings are not included because they have no sandbox return series." : ""}`);
  }

  return (
    <section className="ps-panel ps-sandbox" aria-label="Sandbox test data">
      <div className="ps-kicker">SANDBOX TEST DATA</div>
      <h2>Add sandbox holdings</h2>
      <p className="ps-help">
        Sandbox instruments ({SANDBOX_TICKERS[0]}–{SANDBOX_TICKERS[SANDBOX_TICKERS.length - 1]}) are synthetic, not DSE data. Once added they behave like any other holding in this workspace: valuation, weights, P/L, exports and signals. They are tagged <span className="ps-test-badge">TEST DATA</span> so they are never mistaken for real positions, and can be removed in one click.
      </p>

      <form className="ps-form ps-sandbox-form" onSubmit={addBuy}>
        <label>Instrument
          <select value={ticker} onChange={(event) => setTicker(event.target.value)}>
            {SANDBOX_TICKERS.map((code) => <option key={code} value={code}>{sampleLabel(code)}</option>)}
          </select>
        </label>
        <label>Trade date
          <input type="date" value={date} min={SANDBOX_FIRST_DATE} max={SANDBOX_LAST_DATE} onChange={(event) => setDate(event.target.value)} required />
        </label>
        <label>Quantity (shares)
          <input type="number" min="1" step="1" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
        </label>
        <p className="ps-sandbox-preview" aria-live="polite">
          {quote && Number.isInteger(qty) && qty > 0
            ? <>Price {money(quote.close)} (close {quote.date}) · cost {money(quote.close * qty)}</>
            : quote ? <>Close {quote.date}: {money(quote.close)}</> : "Choose a date within the sandbox window."}
        </p>
        <button type="submit">Add as BUY to {portfolio}</button>
      </form>

      <div className="ps-sandbox-actions">
        <button type="button" onClick={loadSample}>Load sample portfolio</button>
        <button type="button" onClick={onRefreshPrices} disabled={held.length === 0}>Refresh sandbox prices to latest</button>
        <button type="button" onClick={downloadRiskCsv} disabled={held.length === 0}>Export for Portfolio risk</button>
        <Link href="/portfolio-risk">Open Portfolio risk</Link>
        <button type="button" className="ps-danger" onClick={onRemove} disabled={sandboxTransactionCount === 0}>Remove sandbox data ({sandboxTransactionCount})</button>
      </div>

      <div className="ps-sandbox-signals">
        <div className="ps-panel-head">
          <div><div className="ps-kicker">BUY · HOLD · SELL</div><h3>Signals for sandbox holdings</h3></div>
          <button type="button" onClick={() => void checkSignals()} disabled={checking || held.length === 0}>{checking ? "Checking…" : "Check signals"}</button>
        </div>
        <p className="ps-help">Uses the same recommendation engine and thresholds as the Recommendation Center (BUY ≥ 75, HOLD 45–74.99, SELL below 45). Fundamentals for sandbox instruments are invented, deterministic test values; prices, trend and liquidity come from the sandbox series. Not investment advice.</p>
        {held.length === 0 ? <p className="ps-empty">Add a sandbox holding to test signals.</p> : (
          <div className="ps-table-scroll">
            <table>
              <thead><tr><th>Instrument</th><th>Weight</th><th>Signal</th><th>Score</th><th>Confidence</th><th>Why</th></tr></thead>
              <tbody>
                {held.map((holding) => {
                  const signal = signals[holding.assetId];
                  return (
                    <tr key={holding.assetId}>
                      <td><strong>{holding.assetId}</strong> <span className="ps-test-badge">TEST DATA</span></td>
                      <td>{holding.weightPercent === null ? "—" : `${holding.weightPercent.toFixed(1)}%`}</td>
                      {!signal ? <td colSpan={4}>Not checked</td>
                        : "error" in signal ? <td colSpan={4} className="ps-signal-error">{signal.error}</td>
                        : <>
                            <td><span className={`ps-signal ps-signal-${signal.result.action.split(" ")[0].toLowerCase()}`}>{signal.result.action}</span></td>
                            <td>{signal.result.score ?? "—"}</td>
                            <td>{signal.result.confidence_pct}%</td>
                            <td><details><summary>{signal.result.reasons.length} reasons</summary><ul>{signal.result.reasons.map((reason, i) => <li key={i}>{reason}</li>)}</ul></details></td>
                          </>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
