import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SAMPLE_PAGES } from "./sample-data";

const SRC = fileURLToPath(new URL("..", import.meta.url));
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : /(?<!\.test)\.tsx?$/.test(name) ? [path] : [];
});

/** Folders that belong to pages which leave completely when samples are off. */
const SAMPLE_ONLY = ["features/market-data-sandbox/", "features/investor-tools/", "features/portfolio-risk/", "features/synthetic-portfolio-analytics/", "features/user-test/"];
/** Helpers that only run for a sample, and are switched by the page that uses them. */
const HELPERS = ["features/portfolio-studio/sandbox-holdings-panel.tsx", "features/recommendations/synthetic-subject.ts"];

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

describe("the sample data switch", () => {
  it("is respected by every file that uses sample data", () => {
    const skipping = files(SRC).filter((path) => {
      const name = relative(SRC, path).replaceAll("\\", "/"), text = readFileSync(path, "utf8");
      if (SAMPLE_ONLY.some((folder) => name.startsWith(folder)) || HELPERS.includes(name)) return false;
      const uses = /from "[^"]*(market-data-sandbox|synthetic-|demo-data)[^"]*"/.test(text) && !name.startsWith("app/market-data-sandbox") && !name.startsWith("app/portfolio-analytics");
      return uses && !text.includes("@/config/sample-data");
    });
    expect(skipping.map((path) => relative(SRC, path))).toEqual([]);
  });

  it("only lists pages that exist", () => {
    for (const page of SAMPLE_PAGES) expect(statSync(join(SRC, "app", page, "page.tsx")).isFile()).toBe(true);
  });

  it("keeps the menu, rows and pages as they are when it is on", async () => {
    const { pageIsOn, withoutSamples } = await import("./sample-data");
    expect(pageIsOn("/investor-tools")).toBe(true);
    expect(withoutSamples([{ source_code: "TEI_SYNTHETIC_DEMO" }])).toHaveLength(1);
  });

  it("removes sample pages and rows, and nothing else, when it is off", async () => {
    vi.stubEnv("NEXT_PUBLIC_TEI_SAMPLE_DATA", "off"); vi.resetModules();
    const { pageIsOn, withoutSamples } = await import("./sample-data");
    const { navigation } = await import("@/components/navigation");
    expect(SAMPLE_PAGES.every((page) => !pageIsOn(page))).toBe(true);
    expect(pageIsOn("/valuation-studio?method=dcf")).toBe(true);
    expect(withoutSamples([{ source_code: "TEI_SYNTHETIC_DEMO" }, { source_code: "DSE_OFFICIAL" }])).toEqual([{ source_code: "DSE_OFFICIAL" }]);
    const links = navigation.map((item) => item.href);
    expect(links.filter((href) => SAMPLE_PAGES.includes(href))).toEqual([]);
    expect(links).toEqual(expect.arrayContaining(["/", "/data-sources", "/treasury-calculator", "/portfolio-studio", "/market-intelligence"]));
  });
});
