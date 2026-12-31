import { describe, expect, it } from "vitest";
import shared from "./dse-file-cases.json";
import { checkFile, COLUMNS, type FileKind } from "./dse-file";

describe("DSE file check", () => {
  it.each(shared.cases)("handles $name", ({ kind, csv, good, problems, repeated }) => {
    const result = checkFile(kind as FileKind, csv);
    expect([result.good, result.problems.length, result.repeated]).toEqual([good, problems, repeated]);
    expect(result.missing).toEqual([]);
  });

  it("names the columns a file lacks and the ones it adds", () => {
    const result = checkFile("equity_daily_bar", "Symbol,trade_date\nAAA,2027-01-04\n");
    expect(result.missing).toEqual(COLUMNS.equity_daily_bar.filter((name) => name !== "trade_date"));
    expect(result.extra).toEqual(["Symbol"]);
    expect(result.good).toBe(0);
  });

  it("reads a file saved by Excel and reports its span", () => {
    const head = COLUMNS.index_daily_level.join(",");
    const result = checkFile("index_daily_level", `\uFEFF${head}\r\nDSEI,2027-01-05,2151,TZS,r\r\nDSEI,2027-01-04,2150,TZS,r\r\n`);
    expect(result).toMatchObject({ rows: 2, good: 2, codes: 1, from: "2027-01-04", to: "2027-01-05" });
  });

  it("does not fail on an empty file", () => {
    expect(checkFile("equity_daily_bar", "").rows).toBe(0);
  });
});
