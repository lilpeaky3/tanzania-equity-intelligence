"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { LAST_TRADE_DATE, MARKET_SOURCE, TICKERS, market, seriesFor, shareLabel, sourceName } from "@/features/market-data/market-data";
import { useText } from "@/lib/i18n";
import { fetchMarket } from "./market-gate";
import "./price-belt.css";

/** Seconds each price takes to pass, so the belt moves at a reading pace however many there are. */
const SECONDS_EACH = 7;

const price = new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("en-TZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function prices() {
  const levels = market().indices.find((index) => index.code === "DSEI")?.levels.filter((level) => level !== null) ?? [];
  const rows = [
    { code: "DSEI", name: "DSE All Share Index", now: levels.at(-1), before: levels.at(-2) },
    ...TICKERS.map((code) => { const [before, now] = seriesFor(code).slice(-2); return { code, name: shareLabel(code), now: now?.close, before: before?.close }; }),
  ];
  return rows.flatMap(({ code, name, now, before }) => now && before ? [{ code, name, now, change: (now / before - 1) * 100 }] : []);
}

/** Latest closing prices, moving slowly across every page that uses market data. */
export function PriceBelt() {
  const t = useText();
  const [ready, setReady] = useState(false);
  const [still, setStill] = useState(false);
  useEffect(() => {
    let current = true;
    // Without prices there is simply no belt. The page itself says what went wrong.
    fetchMarket().then(() => current && setReady(true), () => undefined);
    return () => { current = false; };
  }, []);
  if (!ready) return <div className="price-belt" aria-hidden="true" />;
  const items = prices();
  return (
    <section className="price-belt" aria-label={t("Latest closing prices", "Bei za mwisho za kufunga")} title={`${t("Source", "Chanzo")}: ${sourceName(MARKET_SOURCE)}`}>
      <span className="price-belt-date">{t("Close", "Bei ya")} {LAST_TRADE_DATE}</span>
      <div className="price-belt-window">
        <div className="price-belt-track" data-still={still} style={{ animationDuration: `${items.length * SECONDS_EACH}s` }}>
          {[false, true].map((copy) => (
            <ul key={String(copy)} aria-hidden={copy}>
              {items.map(({ code, name, now, change }) => (
                <li key={code} title={name}><strong>{code}</strong> {price.format(now)} <span data-move={change > 0.0001 ? "up" : change < -0.0001 ? "down" : "flat"}>{change > 0.0001 ? "▲" : change < -0.0001 ? "▼" : ""} {percent.format(Math.abs(change))}%</span></li>
              ))}
            </ul>
          ))}
        </div>
      </div>
      <button type="button" onClick={() => setStill((value) => !value)} aria-label={still ? t("Move the prices", "Endesha bei") : t("Stop the prices", "Simamisha bei")}>{still ? <Play size={15} /> : <Pause size={15} />}</button>
    </section>
  );
}
