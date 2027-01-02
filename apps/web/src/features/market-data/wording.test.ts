import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const WEB = fileURLToPath(new URL("../../..", import.meta.url));
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : /(?<!\.test)\.(tsx?|css|html|js)$/.test(name) ? [path] : [];
});
/** Codes saved in browsers by earlier versions, which TEI must still recognise. */
const RECOGNISED = [/TEI_SYNTHETIC_DEMO/, /SYNTHETIC\[ _-\]DEMO/, /tei\.thesis-ledger\.demo\.v1/, /thesis-demo-tbl/, /query\.has\("demo"\)/, /\?demo=synthetic/, /worked example, not any\|illustrative/, /=== "SIMULATED"/, /-SIM(\$\/|" and "SYNTH01)/, /'synthetic'/];

describe("wording", () => {
  it("has no trace of the old demonstration data", () => {
    const found = [...files(join(WEB, "src")), ...files(join(WEB, "public"))].flatMap((path) =>
      readFileSync(path, "utf8").split("\n").flatMap((line, index) =>
        /synthetic|sandbox|\bdemo\b|demonstration|-SIM\b|sample (data|price|share|portfolio|compan)|data za (mfano|majaribio)|bei za mfano/i.test(line) && !RECOGNISED.some((known) => known.test(line))
          ? [`${relative(WEB, path)}:${index + 1}: ${line.trim().slice(0, 120)}`] : []));
    expect(found).toEqual([]);
  });
});
