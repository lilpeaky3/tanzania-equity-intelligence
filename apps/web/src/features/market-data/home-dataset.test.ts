import { describe, expect, it } from "vitest";
import { homeDataset } from "./home-dataset";
import { TICKERS, market, seriesFor } from "./market-data";

describe("home dashboard data", () => {
  const data = homeDataset(market());

  it("covers every listed share with the prices the other pages show", () => {
    expect(data.counters.map((counter) => counter.ticker).sort()).toEqual([...TICKERS].sort());
    for (const counter of data.counters) expect(counter.price).toBe(seriesFor(counter.ticker).at(-1)!.close);
    expect(data.breadth.adv + data.breadth.dec + data.breadth.unch).toBe(TICKERS.length);
    expect(data.asOf).toBe(market().asOf);
  });

  it("ends every index range on the latest level", () => {
    const levels = market().indices.find((index) => index.code === "DSEI")!.levels;
    for (const range of Object.values(data.index.ranges)) expect(range[8]).toBe(levels.at(-1));
  });

  it("still works when the source has no company figures, as with exchange data", () => {
    const feed = { ...market(), source: "DSE_OFFICIAL", shares: market().shares.map((share) => ({ ...share, company: null })) };
    const exchange = homeDataset(feed);
    expect(exchange.source).toBe("DSE_OFFICIAL");
    expect(exchange.counters.every((counter) => counter.pe === null && counter.roe === null)).toBe(true);
  });
});
