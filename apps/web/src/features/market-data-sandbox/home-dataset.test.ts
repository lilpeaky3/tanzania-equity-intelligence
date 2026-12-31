import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { homeDataset, homeDatasetScript } from "./home-dataset";
import { SANDBOX_TICKERS, seriesFor } from "./synthetic-market-data";
import { SAMPLE_PROFILES } from "./synthetic-market-names";

const file = fileURLToPath(new URL("../../../public/tei-demo-data.js", import.meta.url));

describe("home dashboard dataset", () => {
  it("is the published file, so every page shows the same figures", () => {
    // After changing the generator, refresh it with: UPDATE_DEMO_DATA=1 npm run test
    if (process.env.UPDATE_DEMO_DATA) writeFileSync(file, homeDatasetScript());
    expect(readFileSync(file, "utf8")).toBe(homeDatasetScript());
  });

  it("agrees with the workspace series", () => {
    const data = homeDataset();
    for (const counter of data.counters) expect(counter.price).toBe(seriesFor(`${counter.ticker}-SIM`).at(-1)!.close);
    expect(data.breadth.adv + data.breadth.dec + data.breadth.unch).toBe(SANDBOX_TICKERS.length);
    expect(data.index.ranges["1Y"][0]).toBe(1000);
    for (const range of Object.values(data.index.ranges)) expect(range[8]).toBe(data.index.ranges["1M"][8]);
  });
});

describe("sample names", () => {
  it("names every instrument once and marks the invented companies", () => {
    expect(new Set(SAMPLE_PROFILES.map((profile) => profile.name)).size).toBe(SANDBOX_TICKERS.length);
    expect(new Set(SAMPLE_PROFILES.map((profile) => profile.short)).size).toBe(SANDBOX_TICKERS.length);
    expect(SAMPLE_PROFILES.filter((profile) => profile.invented)).toHaveLength(12);
  });
});
