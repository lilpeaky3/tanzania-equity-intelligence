import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { navigationGroups, placeOf, places } from "./navigation";

const WEB = fileURLToPath(new URL("../..", import.meta.url));
const APP = join(WEB, "src/app");
/** Pages reached from the account button or from a link in an email. */
const ACCOUNT = ["account", "forgot-password", "login", "register", "reset-password"];
/** An old address that leads to Valuation Studio. */
const MOVED = ["equity-valuation"];

describe("the menu", () => {
  it("lists every page once, and only pages that exist", () => {
    const listed = places.map(({ page }) => page.href);
    expect(new Set(listed).size).toBe(listed.length);
    const built = readdirSync(APP).filter((name) => existsSync(join(APP, name, "page.tsx")) && ![...ACCOUNT, ...MOVED].includes(name)).map((name) => `/${name}`);
    expect(places.filter(({ page }) => !page.view).map(({ page }) => page.href).sort()).toEqual(built.sort());
  });

  it("lists every section of the home dashboard once", () => {
    const html = readFileSync(join(WEB, "public/dashboard-v65-5.html"), "utf8");
    const sections = [...html.matchAll(/id="view-([a-z-]+)"/g)].map((match) => match[1]);
    expect(places.flatMap(({ page }) => page.view ?? []).sort()).toEqual(sections.sort());
  });

  it("stays short, and never repeats a name inside a group", () => {
    const entries = navigationGroups.flatMap((group) => group.entries);
    expect(entries.length).toBeLessThanOrEqual(16);
    expect(new Set(entries.map((entry) => entry.label)).size).toBe(entries.length);
    expect(new Set(places.map(({ page }) => page.label)).size).toBe(places.length);
  });

  it("finds the part of the menu an address belongs to", () => {
    expect(placeOf("/fixed-income")).toMatchObject({ group: { label: "Calculators", market: false }, entry: { label: "Bonds and Treasury" } });
    expect(placeOf("/market-data")?.group.market).toBe(true);
    expect(placeOf("/login")).toBeUndefined();
  });
});
