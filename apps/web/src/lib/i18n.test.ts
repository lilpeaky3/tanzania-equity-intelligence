import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe("language choice", () => {
  it("starts in English and remembers Kiswahili", async () => {
    const saved = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => { saved.set(key, value); } });
    const { readLanguage, setLanguage } = await import("./i18n");
    expect(readLanguage()).toBe("en");
    setLanguage("sw");
    expect(readLanguage()).toBe("sw");
    expect(saved.get("tei-lang")).toBe("sw");
  });

  it("still switches when the browser blocks storage", async () => {
    const blocked = () => { throw new Error("blocked"); };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    const { readLanguage, setLanguage } = await import("./i18n");
    expect(readLanguage()).toBe("en");
    setLanguage("sw");
    expect(readLanguage()).toBe("sw");
  });
});
