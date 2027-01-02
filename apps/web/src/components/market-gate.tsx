"use client";

import { useEffect, useState, type ReactNode } from "react";
import { loadMarket, marketLoaded, type MarketFeed } from "@/features/market-data/market-data";
import { useText } from "@/lib/i18n";

let request: Promise<void> | null = null;
/** Loads the market data once, however many parts of the page ask for it. */
export function fetchMarket(): Promise<void> {
  if (marketLoaded()) return Promise.resolve();
  request ??= fetch("/market-feed.json")
    .then(async (response) => {
      if (!response.ok) throw new Error(String(response.status));
      loadMarket(await response.json() as MarketFeed);
    })
    .catch((cause: unknown) => { request = null; throw cause; });
  return request;
}

/** Shows a page only once market data is loaded, so the page can read prices straight away. */
export function MarketGate({ children }: { children: ReactNode }) {
  const t = useText();
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    fetchMarket()
      .then(() => current && setState("ready"), () => current && setState("failed"));
    return () => { current = false; };
  }, [attempt]);

  if (state === "ready") return <>{children}</>;
  return <main className="market-gate">
    {state === "loading"
      ? <p role="status">{t("Loading market data…", "Inapakia data za soko…")}</p>
      : <><p role="alert">{t("Market data could not be loaded. Check your connection and try again.", "Data za soko hazikupakia. Angalia mtandao wako kisha ujaribu tena.")}</p>
        <button type="button" onClick={() => { setState("loading"); setAttempt((value) => value + 1); }}>{t("Try again", "Jaribu tena")}</button></>}
  </main>;
}
