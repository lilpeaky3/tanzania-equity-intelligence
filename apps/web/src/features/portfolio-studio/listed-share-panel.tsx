"use client";

import { FIRST_TRADE_DATE, LAST_TRADE_DATE, TICKERS, exactWeights, isListedShare, returnsCsv, shareLabel } from "@/features/market-data/market-data";
import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { postBuyHoldSellRecommendation, type BuyHoldSellRecommendationResult } from "@/lib/calculation-api";
import {
  buyAtClose,
  latestQuote,
  portfolioPrice,
  quoteOn,
  riskBasket,
  modelPortfolio,
  signalRequest,
} from "@/features/market-data/portfolio-prices";
import type { PortfolioPrice, PortfolioTransaction } from "./portfolio-studio-model";

type Signal = { result: BuyHoldSellRecommendationResult } | { error: string };

type Props = {
  portfolio: string;
  holdings: ReadonlyArray<{ assetId: string; weightPercent: number | null }>;
  marketTransactionCount: number;
  onAdd: (transactions: PortfolioTransaction[], prices: PortfolioPrice[]) => void;
  onRefreshPrices: () => void;
  onRemove: () => void;
  onNotify: (message: string, isError?: boolean) => void;
};

const money = (n: number) => new Intl.NumberFormat("en-TZ", { style: "currency", currency: "TZS", maximumFractionDigits: 0 }).format(n);

export function ListedSharePanel({ portfolio, holdings, marketTransactionCount, onAdd, onRefreshPrices, onRemove, onNotify }: Props) {
  const [ticker, setTicker] = useState(TICKERS[0]);
  const [date, setDate] = useState(LAST_TRADE_DATE);
  const [quantity, setQuantity] = useState("100");
  const [signals, setSignals] = useState<Record<string, Signal>>({});
  const [checking, setChecking] = useState(false);

  const quote = useMemo(() => quoteOn(ticker, date), [ticker, date]);
  const qty = Number(quantity);
  const held = useMemo(() => holdings.filter((h) => isListedShare(h.assetId)), [holdings]);

  function addBuy(event: FormEvent) {
    event.preventDefault();
    const built = buyAtClose({ portfolio, ticker, date, quantity: qty, id: crypto.randomUUID() });
    if ("error" in built) { onNotify(built.error, true); return; }
    const latest = latestQuote(ticker);
    onAdd([built.transaction], latest ? [portfolioPrice(portfolio, ticker, latest)] : []);
    onNotify(`Added BUY ${qty.toLocaleString("en-TZ")} ${ticker} at ${money(built.quote.close)} (close of ${built.quote.date}) to ${portfolio}, valued at the latest close.`);
  }

  function loadModel() {
    const model = modelPortfolio(portfolio, () => crypto.randomUUID());
    onAdd(model.transactions, model.prices);
    onNotify(`Added a model portfolio to ${portfolio}: ${model.transactions.length} transactions across ${model.prices.length} shares, with buys, part-sales and dividends.`);
  }

  async function checkSignals() {
    setChecking(true);
    const next: Record<string, Signal> = {};
    for (const holding of held) {
      const request = signalRequest(holding.assetId);
      if (!request) { next[holding.assetId] = { error: "Company figures for this share are not available yet." }; continue; }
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
    const basket = riskBasket(held);
    if (basket.length === 0) { onNotify("Hold at least one listed share with a price to export a risk file.", true); return; }
    const csv = returnsCsv(basket.map((b) => b.ticker), exactWeights(basket.map((b) => b.weight)));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url; link.download = `tei-market-portfolio-risk-${basket.length}-assets.csv`; link.click();
    URL.revokeObjectURL(url);
    onNotify(`Exported ${basket.length} listed shares, weighted as held, for Portfolio model → Import aligned portfolio return series.${held.length < holdings.length ? " Other holdings are left out because they have no market history." : ""}`);
  }

  return (
    <section className="ps-panel ps-listed" aria-label="Listed shares">
      <div className="ps-kicker">LISTED SHARES</div>
      <h2>Add a share at its market close</h2>
      <p className="ps-help">
        Pick any listed share and a date. TEI records the purchase at that day’s close and values it at the latest one. Weights, profit, exports and signals then work as they do for records you type.
      </p>

      <form className="ps-form ps-listed-form" onSubmit={addBuy}>
        <label>Instrument
          <select value={ticker} onChange={(event) => setTicker(event.target.value)}>
            {TICKERS.map((code) => <option key={code} value={code}>{shareLabel(code)}</option>)}
          </select>
        </label>
        <label>Trade date
          <input type="date" value={date} min={FIRST_TRADE_DATE} max={LAST_TRADE_DATE} onChange={(event) => setDate(event.target.value)} required />
        </label>
        <label>Quantity (shares)
          <input type="number" min="1" step="1" inputMode="numeric" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
        </label>
        <p className="ps-listed-preview" aria-live="polite">
          {quote && Number.isInteger(qty) && qty > 0
            ? <>Price {money(quote.close)} (close {quote.date}) · cost {money(quote.close * qty)}</>
            : quote ? <>Close {quote.date}: {money(quote.close)}</> : "Choose a date the market was open."}
        </p>
        <button type="submit">Add as BUY to {portfolio}</button>
      </form>

      <div className="ps-listed-actions">
        <button type="button" onClick={loadModel}>Load model portfolio</button>
        <button type="button" onClick={onRefreshPrices} disabled={held.length === 0}>Update prices to the latest close</button>
        <button type="button" onClick={downloadRiskCsv} disabled={held.length === 0}>Export for Portfolio model</button>
        <Link href="/portfolio-model">Open Portfolio model</Link>
        <button type="button" className="ps-danger" onClick={onRemove} disabled={marketTransactionCount === 0}>Remove these records ({marketTransactionCount})</button>
      </div>

      <div className="ps-listed-signals">
        <div className="ps-panel-head">
          <div><div className="ps-kicker">BUY · HOLD · SELL</div><h3>Signals for listed shares</h3></div>
          <button type="button" onClick={() => void checkSignals()} disabled={checking || held.length === 0}>{checking ? "Checking…" : "Check signals"}</button>
        </div>
        <p className="ps-help">Uses the same recommendation engine and thresholds as the Recommendation Center (BUY ≥ 75, HOLD 45–74.99, SELL below 45). Not investment advice.</p>
        {held.length === 0 ? <p className="ps-empty">Add a listed share to see its signal.</p> : (
          <div className="ps-table-scroll">
            <table>
              <thead><tr><th>Instrument</th><th>Weight</th><th>Signal</th><th>Score</th><th>Confidence</th><th>Why</th></tr></thead>
              <tbody>
                {held.map((holding) => {
                  const signal = signals[holding.assetId];
                  return (
                    <tr key={holding.assetId}>
                      <td><strong>{holding.assetId}</strong></td>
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
